// One phone call: listens, thinks, speaks, runs the agent's tools, hands over to a person, and reports
// how it ended. The telephony side gives it 8 kHz audio frames and a way to play audio back (MediaLink).
import { encodeMulaw, ms } from './audio.ts'
import { parseReply, systemPrompt, type Brain, type Reply, type Tool, type Turn } from './brain.ts'
import type { Konu } from './konu.ts'
import { log } from './log.ts'
import type { Lang, Speech, VoiceSpec } from './speech.ts'
import { bargeInMs, Vad } from './vad.ts'

export type MediaLink = {
  /** Plays μ-law audio (8 kHz) after whatever is already playing. */
  play(mulaw: Uint8Array): void
  /** Stops playback at once (the caller started talking). */
  clear(): void
}

export type CallSpec = {
  konuCallId: string
  phone: string
  name?: string
  project?: string
  direction: 'inbound' | 'outbound'
  test?: boolean
  systemPrompt: string
  openingLine: string
  sayAndEnd?: string | null
  voice: VoiceSpec
  languageHint: Lang
  languages: Lang[]
  behaviour: { interruption: number; silence_timeout_s: number }
  limits: { max_call_s: number; wrap_up_line: string }
  compliance: { recording_notice: string | null; ai_disclosure: string | null }
  tools: Tool[]
  toolUrls: { save_answer: string; slots: string; book: string; transfer: string }
  endedUrl: string
  memory?: string | null
  /** Passed back to n8n with the tools and the end of the call (outcomes, fields, project…). */
  context: Record<string, unknown>
}

export type Pickup = 'answered' | 'no_answer' | 'busy' | 'switched_off' | 'failed'
export type Line = { role: 'agent' | 'client'; text: string; start_s: number; lang: Lang | null }

export type SessionDeps = {
  speech: Speech
  brain: Brain
  konu: Konu
  /** Hangs up the phone call. */
  hangup: () => Promise<void>
  /** Moves the call to a person (the provider dials them); resolves once the request is accepted. */
  transfer: (to: string, whisper: string) => Promise<void>
  recording: boolean
  now?: () => number
  /** Scales every timer (tests run calls faster than real time). */
  timeScale?: number
  onFinish?: (s: Session) => void
}

const LINES: Record<'still_there' | 'say_again' | 'callback' | 'hold', Record<Lang, string>> = {
  still_there: { te: 'హలో, మీరు లైన్‌లో ఉన్నారా?', hi: 'हेलो, क्या आप लाइन पर हैं?', en: 'Hello, are you still there?' },
  say_again: { te: 'క్షమించండి, ఇంకోసారి చెప్తారా?', hi: 'माफ़ कीजिए, क्या आप फिर से बोलेंगे?', en: 'Sorry, could you say that again?' },
  callback: { te: 'క్షమించండి, KONU నుండి ఒకరు మీకు త్వరలో కాల్ చేస్తారు. ధన్యవాదాలు.', hi: 'माफ़ कीजिए, KONU से कोई आपको जल्द ही कॉल करेगा। धन्यवाद।', en: 'Sorry about that. Someone from KONU will call you back shortly. Thank you.' },
  hold: { te: 'ఒక్క నిమిషం, కనెక్ట్ చేస్తున్నాను.', hi: 'एक मिनट, मैं कनेक्ट कर रही हूँ।', en: 'One moment, I am connecting you.' },
}

export class Session {
  readonly id: string
  status: 'dialling' | 'ringing' | 'live' | 'transferring' | 'handed_over' | 'ended' = 'dialling'
  providerCallId: string | null = null
  answeredAt: number | null = null
  endedAt: number | null = null
  recordingUrl: string | null = null
  readonly transcript: Line[] = []
  readonly turns: Turn[] = []
  lang: Lang
  outcome: string | null = null
  callbackAt: string | null = null
  optOut = false
  wantsPerson = false
  handover: { to: string; rep?: string | null; ok: boolean | null } | null = null
  endReason: string | null = null

  private link: MediaLink | null = null
  private vad = new Vad()
  private preroll: Int16Array[] = []
  private heardFrames: Int16Array[] = []
  private voicedMs = 0
  private speakingUntil = 0
  private current: { text: string; startedAt: number; durationMs: number; turn: number } | null = null
  private gen = 0
  private speakGen = 0
  private pendingUser: string[] = []
  private hearing: Promise<void> = Promise.resolve()
  private speaking: Promise<void> = Promise.resolve()
  private thinking = false
  private failures = 0
  private nudged = false
  private ending = false
  private timers: ReturnType<typeof setTimeout>[] = []
  private silenceTimer: ReturnType<typeof setTimeout> | null = null
  private readonly system: string
  private readonly barge: number

  constructor(id: string, readonly spec: CallSpec, private d: SessionDeps) {
    this.id = id
    this.lang = spec.languageHint
    this.barge = bargeInMs(spec.behaviour.interruption)
    this.system = systemPrompt(spec.systemPrompt, spec.tools, { memory: spec.memory, direction: spec.direction, now: new Date(this.now()), name: spec.name, project: spec.project })
  }

  private now() { return this.d.now ? this.d.now() : Date.now() }
  private wait(msReal: number) { return msReal * (this.d.timeScale ?? 1) }
  private at() { return this.answeredAt ? Math.max(0, (this.now() - this.answeredAt) / 1000) : 0 }
  get agentSpeaking() { return this.now() < this.speakingUntil }

  // ---------------------------------------------------------------- the call's life

  ringing() { if (this.status === 'dialling') this.status = 'ringing' }

  answered() {
    if (this.answeredAt) return
    this.answeredAt = this.now()
    this.status = 'live'
    const max = Math.max(30, this.spec.limits.max_call_s)
    this.timers.push(setTimeout(() => void this.wrapUp(), this.wait((max - 15) * 1000)))
    this.timers.push(setTimeout(() => void this.end('max_duration'), this.wait((max + 20) * 1000)))
  }

  /** The audio stream is up: the first time, the agent speaks first; after a failed handover, it picks the call back up. */
  attach(link: MediaLink) {
    const first = !this.link && this.status !== 'transferring'
    this.link = link
    this.vad.reset()
    if (!this.answeredAt) this.answered()
    if (this.status === 'transferring') { void this.handoverFailed('nobody_answered'); return }
    if (!first) return
    this.status = 'live'
    if (this.spec.sayAndEnd) { void this.speak(this.spec.sayAndEnd, this.lang).then(() => this.end('say_and_end')); return }
    const notice = this.d.recording ? this.spec.compliance.recording_notice : null
    const disclosure = this.spec.compliance.ai_disclosure
    const opening = [this.spec.openingLine, ...(this.mentionsAi(this.spec.openingLine) ? [] : [disclosure]), notice].filter(Boolean).join(' ')
    this.turns.push({ role: 'assistant', content: JSON.stringify({ say: opening, lang: this.lang, actions: [], end: false }) })
    void this.speak(opening, this.lang)
  }

  private mentionsAi(line: string) { return /\b(AI|assistant|ai assistant|virtual)\b|ఏఐ|एआई/i.test(line) }

  /** One 20 ms frame of the caller's audio (8 kHz PCM). */
  frame(pcm: Int16Array) {
    if (this.status !== 'live' || this.ending) return
    const was = this.vad.speaking
    const ev = this.vad.push(pcm)
    if (this.vad.speaking || ev === 'speech_end') {
      if (!was) { this.heardFrames = [...this.preroll]; this.voicedMs = 0 }
      this.heardFrames.push(pcm)
      this.voicedMs += 20
      this.clearSilence()
      // barge-in: the caller talks over the agent for long enough
      if (this.agentSpeaking && this.voicedMs >= this.barge) this.interrupt()
    } else {
      this.preroll.push(pcm)
      if (this.preroll.length > 10) this.preroll.shift()
    }
    if (ev === 'speech_end') {
      const frames = this.heardFrames
      this.heardFrames = []
      // what was said while the agent kept talking (barge-in off) is still heard
      const pcmAll = new Int16Array(frames.reduce((n, f) => n + f.length, 0))
      let o = 0
      for (const f of frames) { pcmAll.set(f, o); o += f.length }
      const startS = Math.max(0, this.at() - ms(pcmAll.length, 8000) / 1000)
      this.hearing = this.hearing.then(() => this.heard(pcmAll, startS))
    }
  }

  private interrupt() {
    this.link?.clear()
    const played = this.current ? Math.min(1, (this.now() - this.current.startedAt) / Math.max(1, this.current.durationMs)) : 1
    const t = this.current ? this.turns[this.current.turn] : null
    if (t?.role === 'assistant') {
      try {
        const r = JSON.parse(t.content) as Reply
        const words = r.say.split(' ')
        r.say = `${words.slice(0, Math.max(1, Math.round(words.length * played))).join(' ')}… (interrupted by the caller)`
        t.content = JSON.stringify(r)
      } catch { /* keep as is */ }
    }
    this.speakingUntil = this.now()
    this.current = null
    this.gen++ // drop any reply still being prepared for the old turn
    this.speakGen++ // and any line still waiting to play
    this.speaking = Promise.resolve()
  }

  private async heard(pcm: Int16Array, startS: number) {
    let text = ''
    try {
      const h = await this.d.speech.hear(pcm, this.lang)
      text = h.text
      if (h.lang && this.spec.languages.includes(h.lang)) this.lang = h.lang
    } catch (e) {
      log('warn', 'speech recognition failed', { call: this.id, error: String(e) })
      return this.trouble()
    }
    if (!text || this.ending) { this.armSilence(); return }
    this.nudged = false
    this.transcript.push({ role: 'client', text, start_s: Math.round(startS * 10) / 10, lang: this.lang })
    this.pendingUser.push(text)
    await this.think()
  }

  /** Asks the model what to do next. A newer caller turn makes an older answer stale. */
  private async think(depth = 0): Promise<void> {
    const my = ++this.gen
    this.thinking = true
    const userText = this.pendingUser.join(' ')
    const turns = userText ? [...this.turns, { role: 'user' as const, content: userText }] : [...this.turns]
    let reply: Reply
    try {
      reply = parseReply(await this.d.brain.next(this.system, turns))
    } catch (e) {
      this.thinking = false
      log('warn', 'model failed', { call: this.id, error: String(e) })
      return this.trouble()
    }
    if (my !== this.gen || this.ending) return
    this.thinking = false
    this.failures = 0
    if (userText) { this.turns.push({ role: 'user', content: userText }); this.pendingUser = [] }
    if (reply.lang && this.spec.languages.includes(reply.lang)) this.lang = reply.lang
    this.turns.push({ role: 'assistant', content: JSON.stringify(reply) })
    const turnIndex = this.turns.length - 1
    const said = reply.say ? this.speak(reply.say, this.lang, turnIndex) : Promise.resolve()
    const results: string[] = []
    let ending = reply.end
    for (const a of reply.actions) {
      const r = await this.run(a.tool, a.args, said)
      if (r === 'end') ending = true
      else if (r === 'transferring') return
      else if (r !== null) results.push(`TOOL_RESULT ${a.tool}: ${JSON.stringify(r)}`)
    }
    if (results.length && depth < 3 && !ending) {
      this.turns.push({ role: 'user', content: results.join('\n') })
      await said
      if (my === this.gen) return this.think(depth + 1)
      return
    }
    if (ending) { await said; return this.end('agent_ended') }
    void said.then(() => this.armSilence())
  }

  /** Runs one tool. Returns a result for the model, null when there is nothing to tell it, or a control word. */
  private async run(tool: string, args: Record<string, unknown>, said: Promise<void>): Promise<unknown | 'end' | 'transferring' | null> {
    const ref = { konu_call_id: this.spec.konuCallId, call_id: this.spec.konuCallId, context: this.spec.context }
    switch (tool) {
      case 'save_fields': {
        const fields = { ...args }
        if (typeof fields.callback_at === 'string') this.callbackAt = fields.callback_at
        void this.d.konu.tool(this.spec.toolUrls.save_answer, { ...ref, fields })
        return null
      }
      case 'set_outcome':
        this.outcome = typeof args.outcome === 'string' ? args.outcome : null
        return null
      case 'mark_dnc':
        this.optOut = true
        this.outcome ??= 'dnc_requested'
        void this.d.konu.tool(this.spec.toolUrls.save_answer, { ...ref, fields: { opt_out: true } })
        return 'end'
      case 'end_call':
        return 'end'
      case 'whatsapp_send':
        void this.d.konu.tool(this.spec.toolUrls.save_answer, { ...ref, fields: { brochure_ok: true, whatsapp_send: args.kind ?? 'brochure' } })
        return { queued: true, note: 'It is sent on WhatsApp after the call.' }
      case 'get_visit_slots':
        return this.d.konu.tool(this.spec.toolUrls.slots, ref)
      case 'book_site_visit':
        return this.d.konu.tool(this.spec.toolUrls.book, { ...ref, slot_id: args.slot_id })
      case 'transfer_to_human': {
        this.wantsPerson = true
        const t = await this.d.konu.tool(this.spec.toolUrls.transfer, { ...ref, reason: args.reason ?? null })
        const to = typeof t.number === 'string' && t.number ? t.number : null
        if (!to) {
          await this.reportHandover(false, null, 'no_one_available')
          return { connected: false, reason: 'No one from the team is free right now. Apologise, agree a call-back time with the caller, save it as callback_at, and end politely.' }
        }
        this.handover = { to, rep: (t.rep as string) ?? null, ok: null }
        await said
        if (this.ending) return 'end'
        this.status = 'transferring'
        try {
          await this.d.transfer(to, this.whisper())
          return 'transferring'
        } catch (e) {
          log('warn', 'transfer failed to start', { call: this.id, error: String(e) })
          this.status = 'live'
          await this.reportHandover(false, this.handover.rep ?? null, 'transfer_failed')
          return { connected: false, reason: 'The transfer did not go through. Apologise, agree a call-back time, save it as callback_at.' }
        }
      }
      default:
        return { error: `unknown tool ${tool}` }
    }
  }

  /** What the person taking over hears before they are connected. English, short. */
  whisper(): string {
    const caller = this.transcript.filter((l) => l.role === 'client').slice(-2).map((l) => l.text).join(' ')
    return `KONU call from ${this.spec.name || 'a caller'}${this.spec.project ? ` about ${this.spec.project}` : ''}. They said: ${caller.slice(0, 220) || 'nothing yet'}. Press 1 to take the call.`
  }

  /** The person did not pick up: back to the caller, sorry, and agree a call-back. */
  async handoverFailed(reason: string) {
    this.status = 'live'
    if (this.handover) this.handover.ok = false
    await this.reportHandover(false, this.handover?.rep ?? null, reason)
    this.pendingUser = []
    this.turns.push({ role: 'user', content: `TOOL_RESULT transfer_to_human: ${JSON.stringify({ connected: false, reason: 'Nobody from the team picked up. You are back with the caller. Apologise, agree a call-back time, save it as callback_at, then end politely.' })}` })
    await this.think()
  }

  handoverConnected() {
    if (this.handover) this.handover.ok = true
    this.status = 'handed_over'
    this.clearTimers()
    void this.reportHandover(true, this.handover?.rep ?? null, null)
  }

  private async reportHandover(ok: boolean, rep: string | null, reason: string | null) {
    await this.d.konu.event({ event: 'action.done', call_id: this.spec.konuCallId, action: ok ? 'handover' : 'handover_failed', ok, detail: { rep, reason, to: this.handover?.to ?? null } })
  }

  // ---------------------------------------------------------------- speaking

  /** Speaks a line. Lines queue one after another; an interruption drops the rest. */
  private speak(text: string, lang: Lang, turn = this.turns.length - 1): Promise<void> {
    const my = this.speakGen
    const startS = this.at()
    const audio = this.d.speech.say(text, lang, this.spec.voice)
    this.speaking = this.speaking.then(async () => {
      let pcm: Int16Array
      try { pcm = await audio } catch (e) { log('warn', 'speech synthesis failed', { call: this.id, error: String(e) }); return }
      if (my !== this.speakGen || !this.link) return
      const durationMs = ms(pcm.length, 8000) * (this.d.timeScale ?? 1)
      const start = Math.max(this.now(), this.speakingUntil)
      this.link.play(encodeMulaw(pcm))
      this.speakingUntil = start + durationMs
      this.current = { text, startedAt: start, durationMs, turn }
      this.transcript.push({ role: 'agent', text, start_s: Math.round(startS * 10) / 10, lang })
      await new Promise((r) => setTimeout(r, Math.max(0, this.speakingUntil - this.now())))
      if (this.current?.text === text) this.current = null
    })
    return this.speaking
  }

  /** Says a fixed line (no model), e.g. "are you still there?". */
  private say(key: keyof typeof LINES) { return this.speak(LINES[key][this.lang], this.lang) }

  private async trouble() {
    this.failures++
    if (this.failures >= 3) { await this.say('callback'); this.outcome ??= 'callback'; return this.end('technical_trouble') }
    await this.say('say_again')
    this.armSilence()
  }

  // ---------------------------------------------------------------- silence and time

  private armSilence() {
    this.clearSilence()
    if (this.ending || this.status !== 'live') return
    const s = Math.max(3, this.spec.behaviour.silence_timeout_s)
    this.silenceTimer = setTimeout(() => {
      if (this.vad.speaking || this.thinking || this.agentSpeaking) return this.armSilence()
      if (!this.nudged) { this.nudged = true; void this.say('still_there').then(() => this.armSilence()); return }
      void this.speak(this.spec.limits.wrap_up_line, this.lang).then(() => this.end('silence'))
    }, this.wait(s * 1000))
  }

  private clearSilence() { if (this.silenceTimer) { clearTimeout(this.silenceTimer); this.silenceTimer = null } }

  private async wrapUp() {
    if (this.ending || this.status !== 'live') return
    this.gen++
    await this.speak(this.spec.limits.wrap_up_line, this.lang)
    await this.end('max_duration')
  }

  private clearTimers() { this.clearSilence(); for (const t of this.timers) clearTimeout(t); this.timers = [] }

  /** Hangs up from our side once the agent has finished speaking. finish() follows from the provider's hangup. */
  async end(reason: string) {
    if (this.ending) return
    this.ending = true
    this.endReason ??= reason
    this.clearTimers()
    await this.speaking
    try { await this.d.hangup() } catch (e) { log('warn', 'hangup failed', { call: this.id, error: String(e) }) }
  }

  /** The call is over (from the provider). Reports to n8n once: pickup, duration, transcript and what was agreed. */
  async finish(pickup: Pickup, info: { durationS?: number; cause?: string } = {}) {
    if (this.status === 'ended') return
    this.status = 'ended'
    this.ending = true
    this.clearTimers()
    this.gen++
    this.endedAt = this.now()
    const answered = pickup === 'answered' || !!this.answeredAt
    const duration = info.durationS ?? (this.answeredAt ? Math.round((this.endedAt - this.answeredAt) / 1000) : 0)
    const body = {
      konu_call_id: this.spec.konuCallId,
      call_id: this.providerCallId ?? this.spec.konuCallId,
      pickup: answered ? 'answered' : pickup,
      duration_sec: duration,
      answered_at: this.answeredAt ? new Date(this.answeredAt).toISOString() : null,
      ended_at: new Date(this.endedAt).toISOString(),
      recording_url: this.recordingUrl,
      transcript: this.transcript.map((l) => ({ role: l.role, text: l.text, start_s: l.start_s, lang: l.lang })),
      wants_person: this.wantsPerson,
      angry: false,
      callback_at: this.callbackAt,
      outcome: this.outcome,
      opt_out: this.optOut,
      handover: this.handover,
      end_reason: this.endReason ?? info.cause ?? null,
      direction: this.spec.direction,
      phone: this.spec.phone, name: this.spec.name ?? '', project: this.spec.project ?? '',
      context: this.spec.context,
    }
    await this.d.konu.ended(this.spec.endedUrl, body)
    this.d.onFinish?.(this)
  }
}
