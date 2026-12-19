import { describe, expect, it } from 'vitest'
import { verifyPayload } from '../../dashboard/supabase/functions/_shared/signature.ts'
import { decodeMulaw, encodeMulaw, fromWav, linearToMulaw, mulawToLinear, resample, toWav } from '../src/audio.ts'
import { modelTools, parseReply, speakable, systemPrompt } from '../src/brain.ts'
import { loadConfig, missing } from '../src/config.ts'
import { Lines, Throttle } from '../src/guard.ts'
import { mask } from '../src/log.ts'
import { callToken, sameSecret, sign } from '../src/sign.ts'
import { chunkText, toLang } from '../src/speech.ts'
import { fromRuntime, fromStart } from '../src/spec.ts'
import { Plivo, pickupFromCause, xml } from '../src/telephony/plivo.ts'
import { bargeInMs, Vad } from '../src/vad.ts'
import { runtimePayload, startBody } from './fixtures.ts'

describe('signing', () => {
  it('signs exactly the way the console checks', async () => {
    const body = JSON.stringify({ event: 'call.answered', call_id: 'x' })
    const header = sign('s3cret', body)
    expect(await verifyPayload('s3cret', header, body)).toMatchObject({ ok: true })
    expect(await verifyPayload('other', header, body)).toMatchObject({ ok: false, reason: 'bad_signature' })
  })
  it('compares secrets in constant time and per-call tokens differ', () => {
    expect(sameSecret('abc', 'abc')).toBe(true)
    expect(sameSecret('abd', 'abc')).toBe(false)
    expect(sameSecret(undefined, 'abc')).toBe(false)
    expect(sameSecret('', '')).toBe(false)
    expect(callToken('k', 'a')).not.toBe(callToken('k', 'b'))
  })
  it('masks phone numbers in logs', () => { expect(mask('+919811112345')).toBe('+••••••••2345') })
})

describe('audio', () => {
  it('μ-law round trip stays close', () => {
    for (const v of [0, 100, -100, 1000, -5000, 20000, -32000]) expect(Math.abs(mulawToLinear(linearToMulaw(v)) - v)).toBeLessThanOrEqual(Math.max(16, Math.abs(v) * 0.07))
    const pcm = Int16Array.from({ length: 160 }, (_, i) => Math.round(Math.sin(i / 5) * 8000))
    expect(decodeMulaw(encodeMulaw(pcm)).length).toBe(160)
  })
  it('WAV in and out, and resampling', () => {
    const pcm = Int16Array.from({ length: 800 }, (_, i) => i * 10)
    const back = fromWav(toWav(pcm, 8000))
    expect(back.rate).toBe(8000)
    expect(Array.from(back.pcm.subarray(0, 5))).toEqual([0, 10, 20, 30, 40])
    expect(resample(pcm, 8000, 16000).length).toBe(1600)
    expect(resample(pcm, 24000, 8000).length).toBe(267)
  })
})

const tone = (n = 160, amp = 6000) => Int16Array.from({ length: n }, (_, i) => Math.round(Math.sin(i / 3) * amp))
const quiet = (n = 160) => Int16Array.from({ length: n }, () => Math.round((Math.random() - 0.5) * 60))

describe('voice activity', () => {
  it('finds a turn: start, then end after the pause', () => {
    const v = new Vad()
    const events: string[] = []
    for (let i = 0; i < 20; i++) { const e = v.push(quiet()); if (e) events.push(e) }
    for (let i = 0; i < 30; i++) { const e = v.push(tone()); if (e) events.push(e) }
    for (let i = 0; i < 40; i++) { const e = v.push(quiet()); if (e) events.push(e) }
    expect(events).toEqual(['speech_start', 'speech_end'])
  })
  it('ignores a click', () => {
    const v = new Vad()
    const events: string[] = []
    for (const f of [quiet(), tone(), tone(), quiet(), ...Array.from({ length: 40 }, () => quiet())]) { const e = v.push(f); if (e) events.push(e) }
    expect(events).toEqual([])
  })
  it('barge-in sensitivity follows the interruption setting', () => {
    expect(bargeInMs(0)).toBe(Infinity)
    expect(bargeInMs(1)).toBe(120)
    expect(bargeInMs(0.5)).toBe(360)
  })
})

describe('the model protocol', () => {
  it('reads JSON, fenced JSON, thinking tags and plain text', () => {
    expect(parseReply('{"say":"Namaste","lang":"hi","actions":[{"tool":"save_fields","args":{"bhk":"2"}}],"end":false}'))
      .toEqual({ say: 'Namaste', lang: 'hi', actions: [{ tool: 'save_fields', args: { bhk: '2' } }], end: false })
    expect(parseReply('<think>hmm</think>```json\n{"say":"Bye","end":true}\n```')).toMatchObject({ say: 'Bye', end: true, lang: null })
    expect(parseReply('Sure, **two** BHK 🙂')).toEqual({ say: 'Sure, two BHK', lang: null, actions: [], end: false })
    expect(speakable('[laughs] ok')).toBe('ok')
  })
  it('splits calendar booking into slots then book, and drops webhooks', () => {
    const names = modelTools([{ name: 'save_fields' }, { name: 'book_site_visit' }, { name: 'webhook_1' }]).map((t) => t.name)
    expect(names).toEqual(['save_fields', 'get_visit_slots', 'book_site_visit'])
  })
  it('adds the call facts and rules to the agent prompt', () => {
    const p = systemPrompt('You are Preeti.', [{ name: 'save_fields', description: 'Save' }], { direction: 'outbound', now: new Date('2026-12-19T06:00:00Z'), name: 'Ravi', project: 'IRA Moonglade', memory: 'wants 3 BHK' })
    expect(p).toContain('You are Preeti.')
    expect(p).toContain('You called Ravi about IRA Moonglade')
    expect(p).toContain('Last time this caller said: wants 3 BHK')
    expect(p).toContain('- save_fields(): Save')
    expect(p).toMatch(/OTP/)
    expect(p).toMatch(/11:30/)
  })
  it('chunks long replies at sentence ends', () => {
    const parts = chunkText('One. Two! Three? ' + 'x'.repeat(30), 12)
    expect(parts.every((p) => p.length <= 12)).toBe(true)
    expect(toLang('te-IN')).toBe('te')
    expect(toLang('ta-IN')).toBe(null)
  })
})

describe('building a call', () => {
  it('takes n8n\'s start request', () => {
    const r = fromStart(startBody())
    if (!('spec' in r)) throw new Error(r.errors.join())
    expect(r.spec).toMatchObject({ direction: 'outbound', languageHint: 'te', languages: ['te', 'en', 'hi'], behaviour: { interruption: 0.6, silence_timeout_s: 8 } })
    expect(fromStart({ phone: '98' })).toEqual({ errors: expect.arrayContaining(['konu_call_id', 'phone (E.164)', 'system_prompt', 'ended_url']) })
  })
  it('builds an incoming call from agent-runtime, with what n8n needs to remember', () => {
    const s = fromRuntime(runtimePayload(), { konuCallId: '00000000-0000-4000-8000-000000000001', from: '+919811112345', memory: { summary: 'Asked about 3 BHK' }, n8nUrl: 'https://n8n.test' })
    expect(s.direction).toBe('inbound')
    expect(s.openingLine).toBe('Namaskaram, this is Preeti from KONU, about IRA Moonglade.')
    expect(s.toolUrls.book).toBe('https://n8n.test/webhook/konu/tool/book')
    expect(s.endedUrl).toBe('https://n8n.test/webhook/konu/voice/call-ended')
    expect(s.memory).toBe('Asked about 3 BHK')
    expect(s.context).toMatchObject({ outcomes: ['qualified', 'callback'], fields: ['budget_range'], transfer: '+914012345678', whatsapp: false, project: 'IRA Moonglade' })
  })
})

describe('guards', () => {
  it('never more than the line limit', () => {
    const l = new Lines(4)
    expect(['a', 'b', 'c', 'd', 'e'].map((x) => l.take(x))).toEqual([true, true, true, true, false])
    expect(l.take('a')).toBe(true)
    l.free('a')
    expect(l.take('e')).toBe(true)
  })
  it('spreads outbound starts', () => {
    let t = 0
    const th = new Throttle(3, 1000, () => t)
    expect(th.take()).toBe(0)
    expect(th.take()).toBe(1000)
    t = 1000; expect(th.take()).toBe(0)
    t = 2000; expect(th.take()).toBe(0)
    t = 3000; expect(th.take()).toBe(57000)
    t = 60001; expect(th.take()).toBe(0)
  })
  it('config: limits lines to 4 and lists what is missing', () => {
    expect(loadConfig({ MAX_LINES: '9' }).maxLines).toBe(4)
    expect(missing(loadConfig({}))).toEqual(expect.arrayContaining(['KONU_SECRET', 'SARVAM_API_KEY', 'PUBLIC_URL (https)']))
  })
})

describe('Plivo', () => {
  it('maps hangup causes to how the console counts them', () => {
    expect(pickupFromCause('USER_BUSY')).toBe('busy')
    expect(pickupFromCause('Busy Line')).toBe('busy')
    expect(pickupFromCause('NO_ANSWER')).toBe('no_answer')
    expect(pickupFromCause('SUBSCRIBER_ABSENT')).toBe('switched_off')
    expect(pickupFromCause('UNALLOCATED_NUMBER')).toBe('failed')
    expect(pickupFromCause(undefined)).toBe('no_answer')
  })
  it('XML escapes what it is given', () => {
    expect(xml.stream('wss://v/media?s=1&k=2')).toContain('wss://v/media?s=1&amp;k=2</Stream>')
    expect(xml.stream('wss://x', { recordAction: 'https://r' })).toContain('<Record action="https://r"')
    expect(xml.dial({ to: '+914012345678', callerId: '+918012345678', action: 'a', whisper: 'w', events: 'e', timeoutS: 25 })).toContain('<Number>914012345678</Number>')
    expect(xml.whisper('Ravi <3 & co')).toContain('Ravi &lt;3 &amp; co')
  })
  it('places a call with the right request', async () => {
    const seen: { url: string; init: RequestInit }[] = []
    const f = (async (url: string, init: RequestInit) => { seen.push({ url, init }); return new Response(JSON.stringify({ request_uuid: 'req-1' }), { status: 201 }) }) as typeof fetch
    const p = new Plivo('MA123', 'tok', '+918012345678', f)
    const r = await p.dial({ to: '+919811112345', urls: { answer: 'https://v/a', hangup: 'https://v/h', ring: 'https://v/r' }, ringTimeoutS: 30, timeLimitS: 660 })
    expect(r.providerCallId).toBe('req-1')
    expect(seen[0].url).toBe('https://api.plivo.com/v1/Account/MA123/Call/')
    expect(JSON.parse(String(seen[0].init.body))).toMatchObject({ from: '918012345678', to: '919811112345', answer_url: 'https://v/a', ring_timeout: 30 })
    expect((seen[0].init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('MA123:tok').toString('base64')}`)
  })
})
