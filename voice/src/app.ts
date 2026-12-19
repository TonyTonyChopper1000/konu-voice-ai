// The voice service: starts outgoing calls for n8n, answers incoming ones for the console, and runs each
// call's Session. HTTP and websockets are in server.ts; everything here can run without them (tests).
import { randomUUID } from 'node:crypto'
import { toWav } from './audio.ts'
import type { Brain } from './brain.ts'
import type { Config } from './config.ts'
import { Lines, Throttle } from './guard.ts'
import type { Konu } from './konu.ts'
import { log, mask } from './log.ts'
import { Session, type MediaLink, type Pickup } from './session.ts'
import { callToken } from './sign.ts'
import { fromRuntime, fromStart } from './spec.ts'
import type { Lang, Speech } from './speech.ts'
import { pickupFromCause, xml } from './telephony/plivo.ts'
import type { Telephony } from './telephony/types.ts'

export type Reply = { status: number; type: 'json' | 'xml' | 'wav'; body: string | Buffer }
const json = (status: number, body: unknown): Reply => ({ status, type: 'json', body: JSON.stringify(body) })
const xmlReply = (body: string): Reply => ({ status: 200, type: 'xml', body })

/** What a caller hears when the call cannot be taken. Telugu first, then English. */
const NOTICE: Record<'busy' | 'closed', { te: string; en: string }> = {
  busy: {
    te: 'నమస్కారం, KONU కి కాల్ చేసినందుకు ధన్యవాదాలు. ప్రస్తుతం అన్ని లైన్లు బిజీగా ఉన్నాయి. కొద్దిసేపట్లో మేమే మీకు కాల్ చేస్తాము.',
    en: 'Thank you for calling KONU. All our lines are busy right now. We will call you back shortly.',
  },
  closed: {
    te: 'నమస్కారం, KONU కి కాల్ చేసినందుకు ధన్యవాదాలు. మేమే మీకు త్వరలో కాల్ చేస్తాము.',
    en: 'Thank you for calling KONU. We will call you back soon.',
  },
}

export type AppDeps = { config: Config; konu: Konu; speech: Speech; brain: Brain; telephony: Telephony; now?: () => number; timeScale?: number }

export class App {
  readonly sessions = new Map<string, Session>()
  private byProvider = new Map<string, string>()
  readonly lines: Lines
  readonly throttle: Throttle
  private notices = new Map<string, Buffer>()
  private c: Config

  constructor(private d: AppDeps) {
    this.c = d.config
    this.lines = new Lines(this.c.maxLines)
    this.throttle = new Throttle(this.c.outboundPerMinute, 1000, d.now)
  }

  private token(sid: string) { return callToken(this.c.voiceKey || this.c.konuSecret, sid) }
  url(path: string, sid: string) { return `${this.c.publicUrl}${path}?s=${sid}&k=${this.token(sid)}` }
  wss(sid: string) { return `${this.c.publicUrl.replace(/^http/, 'ws')}/media?s=${sid}&k=${this.token(sid)}` }
  /** The session a provider webhook or websocket names, if its token is right. */
  session(sid: string | null, k: string | null): Session | null {
    if (!sid || !k || k !== this.token(sid)) return null
    return this.sessions.get(sid) ?? null
  }
  sessionByProvider(id: string | null) { const s = id ? this.byProvider.get(id) : null; return s ? this.sessions.get(s) ?? null : null }

  private make(spec: Session['spec']): Session {
    const sid = randomUUID()
    const s: Session = new Session(sid, spec, {
      speech: this.d.speech, brain: this.d.brain, konu: this.d.konu, recording: this.c.recordCalls, now: this.d.now, timeScale: this.d.timeScale,
      hangup: async () => { if (s.providerCallId) await this.d.telephony.hangup(s.providerCallId) },
      transfer: async () => { if (!s.providerCallId) throw new Error('no call id yet'); await this.d.telephony.redirect(s.providerCallId, this.url('/plivo/transfer', sid)) },
      onFinish: () => {
        this.lines.free(spec.konuCallId)
        setTimeout(() => { this.sessions.delete(sid); if (s.providerCallId) this.byProvider.delete(s.providerCallId) }, 60_000)
      },
    })
    this.sessions.set(sid, s)
    return s
  }

  private link(s: Session, id: string) { s.providerCallId = id; this.byProvider.set(id, s.id) }

  // ---------------------------------------------------------------- outgoing (n8n → POST /calls/start)

  async start(body: unknown): Promise<Reply> {
    const parsed = fromStart(body)
    if ('errors' in parsed) return json(400, { error: `missing or wrong: ${parsed.errors.join(', ')}` })
    const spec = parsed.spec
    if (!this.lines.take(spec.konuCallId)) return json(429, { error: 'all lines busy' })
    this.lines.note()
    let wait = this.throttle.take()
    if (wait > 0) {
      if (wait > 8000) { this.lines.free(spec.konuCallId); return json(429, { error: 'too many calls started this minute' }) }
      await new Promise((r) => setTimeout(r, wait))
      wait = this.throttle.take()
      if (wait > 0) { this.lines.free(spec.konuCallId); return json(429, { error: 'too many calls started this minute' }) }
    }
    const s = this.make(spec)
    try {
      const { providerCallId } = await this.d.telephony.dial({
        to: spec.phone, ringTimeoutS: this.c.plivo.ringTimeoutS, timeLimitS: spec.limits.max_call_s + 60,
        urls: { answer: this.url('/plivo/answer', s.id), hangup: this.url('/plivo/hangup', s.id), ring: this.url('/plivo/ring', s.id) },
      })
      this.link(s, providerCallId)
      log('info', 'call started', { call: spec.konuCallId, to: mask(spec.phone), test: spec.test })
      return json(200, { call_id: providerCallId })
    } catch (e) {
      this.lines.free(spec.konuCallId)
      this.sessions.delete(s.id)
      log('error', 'dial failed', { call: spec.konuCallId, error: String(e) })
      return json(502, { error: `could not place the call: ${String(e).slice(0, 160)}` })
    }
  }

  // ---------------------------------------------------------------- provider webhooks

  async ring(s: Session): Promise<Reply> {
    s.ringing()
    void this.d.konu.event({ event: 'call.ringing', call_id: s.spec.konuCallId })
    return json(200, { ok: true })
  }

  /** The call was picked up (outgoing) or the provider asks what to do (incoming, see inbound()). */
  async answer(s: Session, providerCallId: string | null): Promise<Reply> {
    if (providerCallId && providerCallId !== s.providerCallId) this.link(s, providerCallId)
    s.answered()
    void this.d.konu.event({ event: 'call.answered', call_id: s.spec.konuCallId })
    return xmlReply(xml.stream(this.wss(s.id), { recordAction: this.c.recordCalls ? this.url('/plivo/recording', s.id) : null }))
  }

  async hangup(s: Session, params: { cause?: string | null; duration?: string | null }): Promise<Reply> {
    const pickup: Pickup = s.answeredAt ? 'answered' : pickupFromCause(params.cause)
    const d = Number(params.duration)
    await s.finish(pickup, { durationS: Number.isFinite(d) && d >= 0 ? d : undefined, cause: params.cause ?? undefined })
    log('info', 'call ended', { call: s.spec.konuCallId, pickup, cause: params.cause })
    return json(200, { ok: true })
  }

  /** A new incoming call to a KONU number. The console decides whether it is taken and by which agent. */
  async inbound(p: { callId: string; from: string; to: string }): Promise<Reply> {
    const existing = this.sessionByProvider(p.callId)
    if (existing) return this.answer(existing, p.callId)
    const answer = await this.d.konu.inbound(p.callId, p.from, p.to)
    if (!answer.accept) {
      log('info', 'incoming call refused', { from: mask(p.from), reason: answer.reason })
      return xmlReply(xml.notice({ audioUrl: await this.noticeUrl(answer.reason === 'no_free_line' ? 'busy' : 'closed'), fallback: NOTICE.busy.en }))
    }
    const konuCallId = answer.call_id
    // the console said yes; if this server is full anyway, free the console's line and say so
    if (!this.lines.take(konuCallId)) {
      await this.d.konu.event({ event: 'call.ended', call_id: konuCallId, status: 'busy', end_reason: 'voice_service_full' })
      return xmlReply(xml.notice({ audioUrl: await this.noticeUrl('busy'), fallback: NOTICE.busy.en }))
    }
    this.lines.note()
    try {
      const rt = await this.d.konu.runtime(answer.runtime_url)
      const spec = fromRuntime(rt, { konuCallId, from: p.from, memory: answer.memory, n8nUrl: this.c.n8nUrl })
      const s = this.make(spec)
      this.link(s, p.callId)
      log('info', 'incoming call taken', { call: konuCallId, from: mask(p.from) })
      return this.answer(s, p.callId)
    } catch (e) {
      this.lines.free(konuCallId)
      log('error', 'incoming call could not start', { call: konuCallId, error: String(e) })
      await this.d.konu.event({ event: 'call.ended', call_id: konuCallId, status: 'failed', end_reason: 'agent_unavailable' })
      return xmlReply(xml.notice({ audioUrl: await this.noticeUrl('closed'), fallback: NOTICE.closed.en }))
    }
  }

  /** The hangup of an incoming call, which the provider reports to one fixed address. */
  async inboundHangup(p: { callId: string; cause?: string | null; duration?: string | null }): Promise<Reply> {
    const s = this.sessionByProvider(p.callId)
    if (!s) return json(200, { ok: true, unknown: true })
    return this.hangup(s, p)
  }

  // ---------------------------------------------------------------- handover to a person

  transferXml(s: Session): Reply {
    const h = s.handover
    if (!h) return xmlReply(xml.stream(this.wss(s.id)))
    return xmlReply(xml.dial({
      to: h.to, callerId: this.c.plivo.from || s.spec.phone, timeoutS: this.c.transferTimeoutS,
      action: this.url('/plivo/dial-done', s.id), whisper: this.url('/plivo/whisper', s.id), events: this.url('/plivo/dial-event', s.id),
    }))
  }

  whisperXml(s: Session): Reply { return xmlReply(xml.whisper(s.whisper())) }

  /** The person picked up (DialAction=answer). */
  dialEvent(s: Session, action: string | null, bStatus: string | null): Reply {
    if (action === 'answer' || bStatus === 'answer' || bStatus === 'in-progress') s.handoverConnected()
    return json(200, { ok: true })
  }

  /** The handover is over: after a real conversation the call ends; if nobody took it, the agent comes back. */
  dialDone(s: Session, status: string | null): Reply {
    if (s.status === 'handed_over' || status === 'completed' && s.handover?.ok) return xmlReply(xml.hangup())
    return xmlReply(xml.stream(this.wss(s.id))) // attach() sees 'transferring' and runs handoverFailed()
  }

  recording(s: Session, url: string | null): Reply { if (url) s.recordingUrl = url; return json(200, { ok: true }) }

  // ---------------------------------------------------------------- audio

  /** The audio stream for a call opened. Returns the handler for each incoming 20 ms frame. */
  media(s: Session, link: MediaLink) { s.attach(link); return (pcm: Int16Array) => s.frame(pcm) }

  private async noticeUrl(kind: 'busy' | 'closed'): Promise<string | null> {
    const key = `notice-${kind}`
    if (!this.notices.has(key)) {
      try {
        const te = await this.d.speech.say(NOTICE[kind].te, 'te' as Lang, {})
        const en = await this.d.speech.say(NOTICE[kind].en, 'en' as Lang, {})
        const both = new Int16Array(te.length + 4000 + en.length)
        both.set(te, 0); both.set(en, te.length + 4000)
        this.notices.set(key, toWav(both, 8000))
      } catch (e) { log('warn', 'notice audio failed', { error: String(e) }); return null }
    }
    return `${this.c.publicUrl}/audio/${key}.wav`
  }

  audio(key: string): Reply | null { const b = this.notices.get(key); return b ? { status: 200, type: 'wav', body: b } : null }

  health(detailed: boolean) {
    const base = { ok: true, service: 'konu-voice', telephony: this.d.telephony.name }
    if (!detailed) return base
    return { ...base, lines: { busy: this.lines.count, max: this.lines.max, peak: this.lines.peak }, calls: [...this.sessions.values()].filter((s) => s.status !== 'ended').length, recording: this.c.recordCalls }
  }
}
