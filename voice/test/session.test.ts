// Whole calls against the fakes: what is said, what n8n and the console are told, and how the call ends.
import { describe, expect, it, vi } from 'vitest'
import { FakeBrain, type Reply, type Turn } from '../src/brain.ts'
import type { Konu } from '../src/konu.ts'
import { Session, type MediaLink } from '../src/session.ts'
import { FakeSpeech } from '../src/speech.ts'
import { fromStart } from '../src/spec.ts'
import { startBody } from './fixtures.ts'

process.env.LOG_SILENT = 'true'

export function fakeKonu() {
  const tools: { url: string; body: Record<string, unknown> }[] = []
  const events: Record<string, unknown>[] = []
  const endings: Record<string, unknown>[] = []
  let transferTo: string | null = '+914012345678'
  const k = {
    tools, events, endings,
    set transferNumber(v: string | null) { transferTo = v },
    async tool(url: string, body: Record<string, unknown>) {
      tools.push({ url, body })
      if (url.endsWith('/transfer')) return { number: transferTo, rep: transferTo ? 'Ramesh' : null }
      if (url.endsWith('/slots')) return { slots: [{ slot_id: 'Ramesh|1', starts_at: '2026-12-20T11:00:00+05:30' }] }
      if (url.endsWith('/book')) return { booked: true, starts_at: '2026-12-20T11:00:00+05:30' }
      return { saved: true }
    },
    async event(body: Record<string, unknown>) { events.push(body); return { ok: true } },
    async ended(_url: string, body: Record<string, unknown>) { endings.push(body); return true },
    async inbound() { return { accept: false, reason: 'no_free_line' } },
    async runtime() { return {} },
  }
  return k
}

export function fakeLink() {
  const l = { played: 0, cleared: 0, play() { l.played++ }, clear() { l.cleared++ } }
  return l as MediaLink & { played: number; cleared: number }
}

const tone = () => Int16Array.from({ length: 160 }, (_, i) => Math.round(Math.sin(i / 3) * 6000))
const hush = () => new Int16Array(160)
/** The caller says something: 400 ms of voice, then a pause that ends the turn. */
export function talk(s: Session, voiceMs = 400) {
  for (let i = 0; i < voiceMs / 20; i++) s.frame(tone())
  for (let i = 0; i < 40; i++) s.frame(hush())
}

function setup(answer: (turns: Turn[]) => Reply | string, heard: string[], over: Record<string, unknown> = {}, timeScale = 0.01) {
  const r = fromStart(startBody(over))
  if (!('spec' in r)) throw new Error('bad spec')
  const speech = new FakeSpeech([...heard])
  const brain = new FakeBrain(answer)
  const konu = fakeKonu()
  const hangup = vi.fn(async () => {})
  const transfer = vi.fn(async () => {})
  const s = new Session('s1', r.spec, { speech, brain, konu: konu as unknown as Konu, hangup, transfer, recording: false, timeScale })
  const link = fakeLink()
  return { s, speech, brain, konu, hangup, transfer, link }
}

const say = (say: string, extra: Partial<Reply> = {}): Reply => ({ say, lang: null, actions: [], end: false, ...extra })

describe('a call', () => {
  it('opens with the line and the AI disclosure, listens, saves answers, and reports the end', async () => {
    let n = 0
    const t = setup(() => (++n === 1
      ? say('2 BHK, chala bagundi. Budget entha?', { lang: 'te', actions: [{ tool: 'save_fields', args: { configuration: '2 BHK' } }] })
      : say('Thank you, goodbye.', { actions: [{ tool: 'set_outcome', args: { outcome: 'interested' } }], end: true })), ['2 BHK kavali', 'Sixty lakhs, bye'])
    t.s.answered()
    t.s.attach(t.link)
    expect(t.speech.spoken[0].text).toBe('Namaskaram Ravi garu, Preeti from KONU here, about IRA Moonglade. I am KONU\'s AI assistant.')
    talk(t.s)
    await vi.waitFor(() => expect(t.konu.tools.some((x) => x.url.endsWith('/save-answer'))).toBe(true))
    expect(t.konu.tools[0].body).toMatchObject({ konu_call_id: startBody().konu_call_id, fields: { configuration: '2 BHK' } })
    // the model saw the caller's words after the opening line
    expect(t.brain.calls[0].turns.at(-1)).toEqual({ role: 'user', content: '2 BHK kavali' })
    await vi.waitFor(() => expect(t.speech.spoken.length).toBe(2))
    talk(t.s)
    await vi.waitFor(() => expect(t.hangup).toHaveBeenCalled())
    await t.s.finish('answered', { durationS: 42 })
    const end = t.konu.endings[0]
    expect(end).toMatchObject({ pickup: 'answered', duration_sec: 42, outcome: 'interested', opt_out: false, wants_person: false, end_reason: 'agent_ended' })
    expect((end.transcript as { role: string }[]).map((l) => l.role)).toEqual(['agent', 'client', 'agent', 'client', 'agent'])
    await t.s.finish('answered') // once only
    expect(t.konu.endings.length).toBe(1)
  })

  it('does not add the disclosure when the opening already says it is an AI assistant', () => {
    const t = setup(() => say('ok'), [], { opening_line: 'Hello, I am KONU\'s AI assistant Preeti.' })
    t.s.attach(t.link)
    expect(t.speech.spoken[0].text).toBe('Hello, I am KONU\'s AI assistant Preeti.')
  })

  it('stops speaking when the caller talks over it (barge-in)', async () => {
    const t = setup(() => say('Okay.'), ['wait wait'], { opening_line: Array.from({ length: 40 }, () => 'word').join(' ') }, 1)
    t.s.attach(t.link)
    await vi.waitFor(() => expect(t.link.played).toBe(1))
    expect(t.s.agentSpeaking).toBe(true)
    for (let i = 0; i < 30; i++) t.s.frame(tone())
    expect(t.link.cleared).toBe(1)
    expect(t.s.agentSpeaking).toBe(false)
    expect(t.s.turns[0].content).toContain('interrupted by the caller')
  })

  it('never interrupts itself when interruption is off', async () => {
    const t = setup(() => say('Okay.'), ['hm'], { opening_line: Array.from({ length: 40 }, () => 'word').join(' '), behaviour: { interruption: 0, silence_timeout_s: 8 } }, 1)
    t.s.attach(t.link)
    await vi.waitFor(() => expect(t.link.played).toBe(1))
    for (let i = 0; i < 30; i++) t.s.frame(tone())
    expect(t.link.cleared).toBe(0)
  })

  it('a stop request: saves the opt-out and hangs up', async () => {
    const t = setup(() => say('Sorry for the trouble. We will not call again.', { actions: [{ tool: 'mark_dnc', args: {} }] }), ['please stop calling me'])
    t.s.attach(t.link)
    talk(t.s)
    await vi.waitFor(() => expect(t.hangup).toHaveBeenCalled())
    expect(t.konu.tools.find((x) => x.url.endsWith('/save-answer'))?.body.fields).toEqual({ opt_out: true })
    await t.s.finish('answered')
    expect(t.konu.endings[0]).toMatchObject({ opt_out: true, outcome: 'dnc_requested' })
  })

  it('books a visit: slots, then the chosen slot, with the results fed back to the model', async () => {
    let n = 0
    const t = setup((turns) => {
      n++
      if (n === 1) return say('Let me check the slots.', { actions: [{ tool: 'get_visit_slots', args: {} }] })
      if (n === 2) { expect(turns.at(-1)?.content).toMatch(/^TOOL_RESULT get_visit_slots: .*Ramesh\|1/); return say('Sunday 11 am works?', { actions: [] }) }
      if (n === 3) return say('Booking it.', { actions: [{ tool: 'book_site_visit', args: { slot_id: 'Ramesh|1' } }] })
      expect(turns.at(-1)?.content).toMatch(/TOOL_RESULT book_site_visit: .*"booked":true/)
      return say('Booked for Sunday 11 am. Bye!', { end: true })
    }, ['weekend visit', 'yes sunday'])
    t.s.attach(t.link)
    talk(t.s)
    await vi.waitFor(() => expect(n).toBe(2))
    talk(t.s)
    await vi.waitFor(() => expect(t.hangup).toHaveBeenCalled())
    expect(t.konu.tools.find((x) => x.url.endsWith('/book'))?.body).toMatchObject({ slot_id: 'Ramesh|1' })
  })

  it('hands over to a person; if nobody picks up it comes back, apologises and agrees a call-back', async () => {
    let n = 0
    const t = setup((turns) => {
      n++
      if (n === 1) return say('Connecting you to our team now.', { actions: [{ tool: 'transfer_to_human', args: { reason: 'asked for a person' } }] })
      expect(turns.at(-1)?.content).toMatch(/TOOL_RESULT transfer_to_human: .*"connected":false/)
      return say('Sorry, nobody is free. Shall we call you at 6:15 pm?', { actions: [{ tool: 'save_fields', args: { callback_at: '2026-12-19T18:15:00+05:30' } }] })
    }, ['can I speak to a person'])
    t.s.attach(t.link)
    talk(t.s)
    await vi.waitFor(() => expect(t.transfer).toHaveBeenCalled())
    expect(t.transfer.mock.calls[0][0]).toBe('+914012345678')
    expect(t.s.status).toBe('transferring')
    expect(t.s.whisper()).toContain('can I speak to a person')
    // the person did not take it: the provider gives the caller back to the agent
    t.s.attach(fakeLink())
    await vi.waitFor(() => expect(t.konu.events.some((e) => e.action === 'handover_failed')).toBe(true))
    expect(t.konu.events.find((e) => e.action === 'handover_failed')).toMatchObject({ event: 'action.done', ok: false, detail: { rep: 'Ramesh', reason: 'nobody_answered' } })
    await vi.waitFor(() => expect(t.s.callbackAt).toBe('2026-12-19T18:15:00+05:30'))
    await t.s.finish('answered')
    expect(t.konu.endings[0]).toMatchObject({ wants_person: true, callback_at: '2026-12-19T18:15:00+05:30', handover: { ok: false } })
  })

  it('no one to hand over to: tells the model straight away', async () => {
    let n = 0
    const t = setup((turns) => (++n === 1 ? say('One moment.', { actions: [{ tool: 'transfer_to_human', args: {} }] }) : (expect(turns.at(-1)?.content).toMatch(/No one from the team is free/), say('Can we call you back at 6?'))), ['a person please'])
    t.konu.transferNumber = null
    t.s.attach(t.link)
    talk(t.s)
    await vi.waitFor(() => expect(n).toBe(2))
    expect(t.transfer).not.toHaveBeenCalled()
    expect(t.konu.events[0]).toMatchObject({ action: 'handover_failed', detail: { reason: 'no_one_available' } })
  })

  it('a handover that connects ends the agent\'s part', () => {
    const t = setup(() => say('x'), [])
    t.s.attach(t.link)
    t.s.handover = { to: '+914012345678', rep: 'Ramesh', ok: null }
    t.s.handoverConnected()
    expect(t.s.status).toBe('handed_over')
    expect(t.konu.events[0]).toMatchObject({ action: 'handover', ok: true })
  })

  it('switches language with the caller', async () => {
    const t = setup(() => say('हाँ जी, बताइए।', { lang: 'hi' }), [{ text: 'Hindi mein baat karo', lang: 'hi' } as never])
    t.s.attach(t.link)
    talk(t.s)
    await vi.waitFor(() => expect(t.speech.spoken.length).toBe(2))
    expect(t.speech.spoken[1]).toEqual({ text: 'हाँ जी, बताइए।', lang: 'hi' })
    expect(t.s.lang).toBe('hi')
  })

  it('after three failures it promises a call-back and ends', async () => {
    const t = setup(() => { throw new Error('model down') }, ['a', 'b', 'c'])
    t.s.attach(t.link)
    for (let i = 0; i < 3; i++) { talk(t.s); await vi.waitFor(() => expect(t.speech.spoken.length).toBe(2 + i)) }
    await vi.waitFor(() => expect(t.hangup).toHaveBeenCalled())
    expect(t.speech.spoken.at(-1)?.text).toMatch(/KONU నుండి ఒకరు/)
    expect(t.s.outcome).toBe('callback')
  })

  it('say-and-end agents say one line and hang up', async () => {
    const t = setup(() => say('x'), [], { say_and_end: 'Our office is closed today. We will call you tomorrow.' })
    t.s.attach(t.link)
    await vi.waitFor(() => expect(t.hangup).toHaveBeenCalled())
    expect(t.speech.spoken.map((x) => x.text)).toEqual(['Our office is closed today. We will call you tomorrow.'])
  })

  it('an unanswered call reports how it ended, with no transcript', async () => {
    const t = setup(() => say('x'), [])
    await t.s.finish('busy')
    expect(t.konu.endings[0]).toMatchObject({ pickup: 'busy', duration_sec: 0, transcript: [] })
  })
})
