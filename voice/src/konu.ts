// Talking to the KONU console (signed, straight to Supabase) and to n8n's voice webhooks (header key).
import type { Config } from './config.ts'
import { log } from './log.ts'
import { sign } from './sign.ts'

export type Fetch = typeof fetch

export type InboundAnswer =
  | { accept: true; call_id: string; line_id: number; agent_id: string; agent_version: number; lead_id: string | null; runtime_url: string; memory: { summary?: string; facts?: unknown } | null }
  | { accept: false; call_id?: string; reason: 'no_agent_for_number' | 'no_free_line' | string }

export class Konu {
  constructor(private c: Config, private f: Fetch = fetch) {}

  /** One event to the console's n8n-events function. Retries twice on a network error or 5xx. */
  async event(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const raw = JSON.stringify(body)
    let last = ''
    for (let i = 0; i < 3; i++) {
      try {
        const r = await this.f(`${this.c.konuSupabaseUrl}/functions/v1/n8n-events`, {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-konu-signature': sign(this.c.konuSecret, raw) }, body: raw, signal: AbortSignal.timeout(10_000),
        })
        const out = (await r.json().catch(() => ({}))) as Record<string, unknown>
        if (r.status < 500) {
          if (!r.ok) log('warn', 'console refused event', { event: body.event, status: r.status, error: out.error })
          return { status: r.status, ...out }
        }
        last = `HTTP ${r.status}`
      } catch (e) { last = String(e) }
      await new Promise((res) => setTimeout(res, 400 * (i + 1)))
    }
    log('error', 'console unreachable', { event: body.event, error: last })
    return { status: 0, ok: false, error: last }
  }

  /** An incoming call: the console creates it, picks the agent for the number dialled, and takes a line. */
  async inbound(providerCallId: string, from: string, to: string): Promise<InboundAnswer> {
    const r = await this.event({ event: 'call.ringing', direction: 'inbound', provider_call_id: providerCallId, from, to })
    if (r.accept === true && typeof r.runtime_url === 'string') return r as unknown as InboundAnswer
    return { accept: false, call_id: r.call_id as string | undefined, reason: String(r.reason ?? r.error ?? 'refused') }
  }

  /** The agent to run, from agent-runtime (signed GET over the query string). */
  async runtime(runtimeUrl: string): Promise<Record<string, unknown>> {
    const qs = new URL(runtimeUrl).search.replace(/^\?/, '')
    const r = await this.f(runtimeUrl, { headers: { 'x-konu-signature': sign(this.c.konuSecret, qs) }, signal: AbortSignal.timeout(10_000) })
    if (!r.ok) throw new Error(`agent-runtime ${r.status}`)
    const j = (await r.json()) as { payload?: Record<string, unknown> }
    if (!j.payload) throw new Error('agent-runtime returned no payload')
    return j.payload
  }

  /** A tool on n8n during the call (save-answer, slots, book, transfer), with the header key. */
  async tool(url: string, body: Record<string, unknown>, timeoutMs = 8000): Promise<Record<string, unknown>> {
    try {
      const r = await this.f(url, { method: 'POST', headers: { 'content-type': 'application/json', [this.c.voiceKeyHeader]: this.c.voiceKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
      const out = (await r.json().catch(() => ({}))) as Record<string, unknown>
      if (!r.ok) return { ok: false, error: `HTTP ${r.status}`, ...out }
      return out
    } catch (e) {
      log('warn', 'tool failed', { url: url.replace(/^https?:\/\/[^/]+/, ''), error: String(e) })
      return { ok: false, error: 'unreachable' }
    }
  }

  /** The end of a call to n8n (summary, WhatsApp, rep alerts). If n8n cannot be reached, the console is told directly so the line is freed. */
  async ended(url: string, body: Record<string, unknown>): Promise<boolean> {
    for (let i = 0; i < 3; i++) {
      const r = await this.tool(url, body, 15_000)
      if (r.ok !== false) return true
      await new Promise((res) => setTimeout(res, 1000 * (i + 1)))
    }
    const id = String(body.konu_call_id ?? '')
    const ref = /^[0-9a-f-]{36}$/i.test(id) ? { call_id: id } : { provider_call_id: String(body.call_id ?? id) }
    const status = ({ answered: 'completed', no_answer: 'no_answer', busy: 'busy', switched_off: 'no_answer', failed: 'failed' } as Record<string, string>)[String(body.pickup)] ?? 'failed'
    if (body.pickup === 'answered') await this.event({ event: 'call.answered', ...ref, at: body.answered_at })
    await this.event({ event: 'call.ended', ...ref, status, duration_s: body.duration_sec, at: body.ended_at, end_reason: 'n8n_unreachable', recording_url: body.recording_url ?? null })
    return false
  }
}
