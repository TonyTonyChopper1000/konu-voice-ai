// Plivo: REST to place, redirect and end calls; XML answers for its webhooks; audio over its bidirectional
// Stream (μ-law 8 kHz). Shapes follow Plivo's API (v1); confirm them with the first test call.
import type { Fetch } from '../konu.ts'
import type { Pickup, Telephony, Urls } from './types.ts'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const digits = (e164: string) => e164.replace(/[^\d]/g, '')

export class Plivo implements Telephony {
  readonly name = 'plivo'
  private base: string
  constructor(private authId: string, private authToken: string, private from: string, private f: Fetch = fetch) {
    this.base = `https://api.plivo.com/v1/Account/${authId}`
  }

  private async req(method: string, path: string, body?: Record<string, unknown>) {
    const r = await this.f(`${this.base}${path}`, {
      method, signal: AbortSignal.timeout(10_000),
      headers: { authorization: `Basic ${Buffer.from(`${this.authId}:${this.authToken}`).toString('base64')}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const text = await r.text()
    if (!r.ok) throw new Error(`plivo ${method} ${path.split('/')[1]} ${r.status}: ${text.slice(0, 200)}`)
    return text ? (JSON.parse(text) as Record<string, unknown>) : {}
  }

  async dial(o: { to: string; from?: string; urls: Urls; ringTimeoutS: number; timeLimitS: number }) {
    const j = await this.req('POST', '/Call/', {
      from: digits(o.from ?? this.from), to: digits(o.to),
      answer_url: o.urls.answer, answer_method: 'POST', hangup_url: o.urls.hangup, hangup_method: 'POST',
      ring_url: o.urls.ring, ring_method: 'POST', ring_timeout: o.ringTimeoutS, time_limit: o.timeLimitS,
    })
    const id = String(j.request_uuid ?? '')
    if (!id) throw new Error('plivo returned no request_uuid')
    return { providerCallId: id }
  }

  /** A call id from the answer webhook (CallUUID) ends the call; a request id (before answer) cancels it. */
  async hangup(id: string) {
    try { await this.req('DELETE', `/Call/${id}/`) } catch { await this.req('DELETE', `/Request/${id}/`) }
  }

  async redirect(callUuid: string, url: string) {
    await this.req('POST', `/Call/${callUuid}/`, { legs: 'aleg', aleg_url: url, aleg_method: 'POST' })
  }
}

// ---------------------------------------------------------------- XML answers

export const xml = {
  /** Two-way audio to our websocket. With recording on, the whole call is recorded too. */
  stream(wss: string, o: { recordAction?: string | null } = {}) {
    const rec = o.recordAction ? `<Record action="${esc(o.recordAction)}" recordSession="true" redirect="false" maxLength="3600" fileFormat="mp3"/>` : ''
    return `<?xml version="1.0" encoding="UTF-8"?><Response>${rec}<Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000">${esc(wss)}</Stream></Response>`
  },
  /** Hands the caller to a person: they hear a whisper first and press 1 to take the call. */
  dial(o: { to: string; callerId: string; action: string; whisper: string; events: string; timeoutS: number }) {
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial action="${esc(o.action)}" method="POST" timeout="${o.timeoutS}" callerId="${esc(digits(o.callerId))}" confirmSound="${esc(o.whisper)}" confirmKey="1" callbackUrl="${esc(o.events)}" callbackMethod="POST"><Number>${esc(digits(o.to))}</Number></Dial></Response>`
  },
  /** What the person taking over hears before they are connected. */
  whisper(text: string) {
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Speak language="en-IN" voice="WOMAN">${esc(text)}</Speak></Response>`
  },
  /** A short recorded message, then hang up (busy lines, no agent on the number). */
  notice(o: { audioUrl?: string | null; fallback: string }) {
    const say = o.audioUrl ? `<Play>${esc(o.audioUrl)}</Play>` : `<Speak language="en-IN" voice="WOMAN">${esc(o.fallback)}</Speak>`
    return `<?xml version="1.0" encoding="UTF-8"?><Response>${say}<Hangup/></Response>`
  },
  hangup() { return '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>' },
}

/** Plivo's hangup cause for an unanswered call, as the console counts it. */
export function pickupFromCause(cause: string | undefined | null): Pickup {
  const c = String(cause ?? '').toUpperCase().replace(/[\s-]+/g, '_')
  if (/BUSY|REJECTED|DECLINE/.test(c)) return 'busy'
  if (/ABSENT|UNREACHABLE|NO_USER_RESPONSE|RECOVERY_ON_TIMER|SWITCHED_OFF|OUT_OF_SERVICE/.test(c)) return 'switched_off'
  if (/UNALLOCATED|INVALID|FAILURE|FAILED|NETWORK|ERROR|UNKNOWN_DESTINATION/.test(c)) return 'failed'
  return 'no_answer'
}
