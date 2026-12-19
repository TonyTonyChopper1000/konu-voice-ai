// The service end to end: HTTP routes, the websocket audio, the console and n8n clients.
import { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import { verifyPayload } from '../../dashboard/supabase/functions/_shared/signature.ts'
import { App } from '../src/app.ts'
import { FakeBrain } from '../src/brain.ts'
import { loadConfig } from '../src/config.ts'
import { Konu } from '../src/konu.ts'
import { serve } from '../src/server.ts'
import { FakeSpeech } from '../src/speech.ts'
import { FakeTelephony } from '../src/telephony/fake.ts'
import { CALL_ID, runtimePayload, startBody } from './fixtures.ts'

process.env.LOG_SILENT = 'true'
const KEY = 'k'.repeat(32)
const SECRET = 'shared-secret'

type Seen = { url: string; method: string; headers: Record<string, string>; body: string }

/** A fetch that plays the console (n8n-events, agent-runtime) and n8n (tools, call-ended). */
function world(o: { inbound?: Record<string, unknown>; n8nDown?: boolean } = {}) {
  const seen: Seen[] = []
  const f = (async (url: string, init: RequestInit = {}) => {
    const s: Seen = { url, method: init.method ?? 'GET', headers: Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])), body: String(init.body ?? '') }
    seen.push(s)
    if (url.includes('/functions/v1/n8n-events')) {
      const ev = JSON.parse(s.body)
      if (ev.event === 'call.ringing' && ev.direction === 'inbound') return Response.json(o.inbound ?? { ok: true, accept: true, call_id: CALL_ID, line_id: 1, agent_id: 'a1', agent_version: 2, lead_id: 'l1', runtime_url: 'https://sb.test/functions/v1/agent-runtime?agent_id=a1&version=2', memory: { summary: 'asked about 3 BHK' } })
      return Response.json({ ok: true })
    }
    if (url.includes('/agent-runtime')) return Response.json({ draft: false, payload: runtimePayload() })
    if (url.includes('n8n.test')) return o.n8nDown ? new Response('down', { status: 503 }) : Response.json({ ok: true, saved: true })
    return new Response('?', { status: 404 })
  }) as typeof fetch
  return { seen, f }
}

function boot(o: Parameters<typeof world>[0] = {}, env: Record<string, string> = {}) {
  const w = world(o)
  const config = loadConfig({ VOICE_API_KEY: KEY, INBOUND_TOKEN: 'inbound-token-123456', KONU_SUPABASE_URL: 'https://sb.test', KONU_SECRET: SECRET, N8N_URL: 'https://n8n.test', PUBLIC_URL: 'https://voice.test', TELEPHONY: 'fake', BRAIN: 'fake', PORT: '0', OUTBOUND_PER_MINUTE: '100', ...env })
  const telephony = new FakeTelephony()
  const speech = new FakeSpeech(['hello'])
  const brain = new FakeBrain(() => ({ say: 'Thank you, bye.', lang: 'en', actions: [], end: true }))
  const app = new App({ config, konu: new Konu(config, w.f), speech, brain, telephony, timeScale: 0.01 })
  ;(app as unknown as { throttle: { take: () => number } }).throttle.take = () => 0 // starts are throttled in their own test
  const server = serve(app, config)
  const port = () => (server.address() as AddressInfo).port
  const post = (path: string, body: string, headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${port()}${path}`, { method: 'POST', body, headers })
  const local = (u: string) => u.replace('https://voice.test', `http://127.0.0.1:${port()}`)
  return { app, server, telephony, speech, brain, w, post, local, port, config }
}

let running: ReturnType<typeof boot>['server'] | null = null
afterEach(() => { running?.close(); running = null })
const form = (o: Record<string, string>) => new URLSearchParams(o).toString()
const FORM = { 'content-type': 'application/x-www-form-urlencoded' }

describe('POST /calls/start', () => {
  it('needs the header key and a valid request', async () => {
    const b = boot(); running = b.server
    await new Promise((r) => b.server.once('listening', r))
    expect((await b.post('/calls/start', JSON.stringify(startBody()))).status).toBe(401)
    expect((await b.post('/calls/start', '{}', { 'x-konu-voice-key': KEY })).status).toBe(400)
    const ok = await b.post('/calls/start', JSON.stringify(startBody()), { 'x-konu-voice-key': KEY })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ call_id: 'fake-1' })
    expect(b.telephony.dials[0]).toMatchObject({ to: '+919811112345' })
    expect(b.telephony.dials[0].urls.answer).toMatch(/^https:\/\/voice\.test\/plivo\/answer\?s=[0-9a-f-]{36}&k=/)
  })

  it('a 5th call while 4 are live is refused (n8n answers 502, the console frees the line and retries)', async () => {
    const b = boot(); running = b.server
    await new Promise((r) => b.server.once('listening', r))
    const ids = [1, 2, 3, 4, 5].map((i) => `2f0c0000-0000-4000-8000-00000000000${i}`)
    const codes = []
    for (const id of ids) codes.push((await b.post('/calls/start', JSON.stringify(startBody({ konu_call_id: id, call_id: id })), { 'x-konu-voice-key': KEY })).status)
    expect(codes).toEqual([200, 200, 200, 200, 429])
    expect(b.app.lines.peak).toBe(4)
  })

  it('health: public says up, with the key it shows the lines', async () => {
    const b = boot(); running = b.server
    await new Promise((r) => b.server.once('listening', r))
    const base = `http://127.0.0.1:${b.port()}/health`
    expect(await (await fetch(base)).json()).toEqual({ ok: true, service: 'konu-voice', telephony: 'fake' })
    expect(await (await fetch(base, { headers: { 'x-konu-voice-key': KEY } })).json()).toMatchObject({ lines: { busy: 0, max: 4 } })
  })
})

describe('an outgoing call through the provider webhooks and the audio socket', () => {
  it('rings, answers, streams, speaks, and reports to n8n at the end', async () => {
    const b = boot(); running = b.server
    await new Promise((r) => b.server.once('listening', r))
    await b.post('/calls/start', JSON.stringify(startBody()), { 'x-konu-voice-key': KEY })
    const urls = b.telephony.dials[0].urls
    expect((await b.post(b.local(urls.ring).replace(/^http:\/\/[^/]+/, ''), form({ CallUUID: 'cu-1' }), FORM)).status).toBe(200)
    // a wrong token is a stranger
    expect((await b.post(b.local(urls.answer).replace(/^http:\/\/[^/]+/, '').replace(/k=[^&]+/, 'k=nope'), form({ CallUUID: 'cu-1' }), FORM)).status).toBe(404)
    const ans = await b.post(b.local(urls.answer).replace(/^http:\/\/[^/]+/, ''), form({ CallUUID: 'cu-1' }), FORM)
    const xmlText = await ans.text()
    expect(ans.headers.get('content-type')).toBe('application/xml')
    expect(xmlText).toContain('<Stream bidirectional="true"')
    expect(xmlText).not.toContain('<Record') // recording is off until KONU approves it
    // the console heard ringing and answered, signed
    const events = b.w.seen.filter((s) => s.url.endsWith('/n8n-events'))
    expect(events.map((e) => JSON.parse(e.body).event)).toEqual(['call.ringing', 'call.answered'])
    expect(await verifyPayload(SECRET, events[0].headers['x-konu-signature'], events[0].body)).toMatchObject({ ok: true })
    // Plivo opens the stream
    const wssUrl = xmlText.match(/>(wss:[^<]+)</)![1].replace(/&amp;/g, '&').replace('wss://voice.test', `ws://127.0.0.1:${b.port()}`)
    const ws = new WebSocket(wssUrl)
    const got: string[] = []
    ws.on('message', (m) => got.push(JSON.parse(String(m)).event))
    await new Promise((r) => ws.once('open', r))
    ws.send(JSON.stringify({ event: 'start', start: { streamId: 'st-1', callId: 'cu-1' } }))
    await vi.waitFor(() => expect(got).toContain('playAudio'))
    expect(b.speech.spoken[0].text).toContain('Namaskaram Ravi garu')
    // the caller speaks (μ-law frames); the fake model says goodbye and ends the call
    const loud = Buffer.alloc(160, 0x10), silent = Buffer.alloc(160, 0xff)
    for (let i = 0; i < 25; i++) ws.send(JSON.stringify({ event: 'media', media: { payload: loud.toString('base64') } }))
    for (let i = 0; i < 45; i++) ws.send(JSON.stringify({ event: 'media', media: { payload: silent.toString('base64') } }))
    await vi.waitFor(() => expect(b.telephony.hangups).toEqual(['cu-1']))
    ws.close()
    await b.post(b.local(urls.hangup).replace(/^http:\/\/[^/]+/, ''), form({ CallUUID: 'cu-1', HangupCause: 'NORMAL_HANGUP', Duration: '37' }), FORM)
    const ended = b.w.seen.find((s) => s.url.endsWith('/voice/call-ended'))!
    expect(ended.headers['x-konu-voice-key']).toBe(KEY)
    expect(JSON.parse(ended.body)).toMatchObject({ konu_call_id: CALL_ID, call_id: 'cu-1', pickup: 'answered', duration_sec: 37, transcript: [{ role: 'agent' }, { role: 'client', text: 'hello' }, { role: 'agent', text: 'Thank you, bye.' }] })
    expect(b.app.lines.count).toBe(0)
  })

  it('a call nobody picks up: n8n hears no_answer or busy, from the hangup cause', async () => {
    const b = boot(); running = b.server
    await new Promise((r) => b.server.once('listening', r))
    await b.post('/calls/start', JSON.stringify(startBody()), { 'x-konu-voice-key': KEY })
    await b.post(b.local(b.telephony.dials[0].urls.hangup).replace(/^http:\/\/[^/]+/, ''), form({ RequestUUID: 'fake-1', HangupCause: 'USER_BUSY' }), FORM)
    expect(JSON.parse(b.w.seen.find((s) => s.url.endsWith('/voice/call-ended'))!.body)).toMatchObject({ pickup: 'busy', duration_sec: 0 })
  })

  it('records only when RECORD_CALLS is on', async () => {
    const b = boot({}, { RECORD_CALLS: 'true' }); running = b.server
    await new Promise((r) => b.server.once('listening', r))
    await b.post('/calls/start', JSON.stringify(startBody()), { 'x-konu-voice-key': KEY })
    const xmlText = await (await b.post(b.local(b.telephony.dials[0].urls.answer).replace(/^http:\/\/[^/]+/, ''), form({ CallUUID: 'cu-9' }), FORM)).text()
    expect(xmlText).toContain('<Record action="https://voice.test/plivo/recording?s=')
  })
})

describe('incoming calls', () => {
  it('the console takes it: the agent is fetched and the call streams', async () => {
    const b = boot(); running = b.server
    await new Promise((r) => b.server.once('listening', r))
    expect((await b.post('/plivo/inbound?k=wrong', form({ CallUUID: 'in-1' }), FORM)).status).toBe(401)
    const r = await b.post('/plivo/inbound?k=inbound-token-123456', form({ CallUUID: 'in-1', From: '+919811112345', To: '+914071234567' }), FORM)
    expect(await r.text()).toContain('<Stream')
    const ring = JSON.parse(b.w.seen.find((s) => s.url.endsWith('/n8n-events'))!.body)
    expect(ring).toEqual({ event: 'call.ringing', direction: 'inbound', provider_call_id: 'in-1', from: '+919811112345', to: '+914071234567' })
    const rt = b.w.seen.find((s) => s.url.includes('agent-runtime'))!
    expect(await verifyPayload(SECRET, rt.headers['x-konu-signature'], 'agent_id=a1&version=2')).toMatchObject({ ok: true })
    const s = b.app.sessionByProvider('in-1')!
    expect(s.spec).toMatchObject({ direction: 'inbound', memory: 'asked about 3 BHK', context: { transfer: '+914012345678' } })
    // the provider's hangup for incoming calls comes to one address
    await b.post('/plivo/inbound-hangup?k=inbound-token-123456', form({ CallUUID: 'in-1', HangupCause: 'NORMAL_HANGUP', Duration: '12' }), FORM)
    expect(JSON.parse(b.w.seen.find((x) => x.url.endsWith('/voice/call-ended'))!.body)).toMatchObject({ konu_call_id: CALL_ID, direction: 'inbound', context: { outcomes: ['qualified', 'callback'] } })
  })

  it('all lines busy: a short message and hang up (the console queues the call-back)', async () => {
    const b = boot({ inbound: { ok: true, accept: false, call_id: CALL_ID, reason: 'no_free_line' } }); running = b.server
    await new Promise((r) => b.server.once('listening', r))
    const text = await (await b.post('/plivo/inbound?k=inbound-token-123456', form({ CallUUID: 'in-2', From: '+919811112345', To: '+914071234567' }), FORM)).text()
    expect(text).toMatch(/<Play>https:\/\/voice\.test\/audio\/notice-busy\.wav<\/Play><Hangup\/>/)
    expect(b.speech.spoken.map((x) => x.lang)).toEqual(['te', 'en'])
    const wav = await fetch(`http://127.0.0.1:${b.port()}/audio/notice-busy.wav`)
    expect(wav.headers.get('content-type')).toBe('audio/wav')
  })
})

describe('the console client', () => {
  it('if n8n cannot be reached at the end of a call, the console is told directly so the line is freed', async () => {
    const w = world({ n8nDown: true })
    const config = loadConfig({ KONU_SUPABASE_URL: 'https://sb.test', KONU_SECRET: SECRET, VOICE_API_KEY: KEY })
    const k = new Konu(config, w.f)
    vi.useFakeTimers()
    const p = k.ended('https://n8n.test/webhook/konu/voice/call-ended', { konu_call_id: CALL_ID, pickup: 'answered', duration_sec: 30, ended_at: '2026-12-19T10:00:30Z', answered_at: '2026-12-19T10:00:00Z' })
    await vi.runAllTimersAsync()
    expect(await p).toBe(false)
    vi.useRealTimers()
    const evs = w.seen.filter((s) => s.url.endsWith('/n8n-events')).map((s) => JSON.parse(s.body))
    expect(evs).toEqual([
      { event: 'call.answered', call_id: CALL_ID, at: '2026-12-19T10:00:00Z' },
      { event: 'call.ended', call_id: CALL_ID, status: 'completed', duration_s: 30, at: '2026-12-19T10:00:30Z', end_reason: 'n8n_unreachable', recording_url: null },
    ])
  })
})
