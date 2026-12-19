// Talking to n8n: where it is, signed posts, and the dialler that sends it the next calls.
// Shared by dispatch (the console) and n8n-events (n8n itself), so both keep the queue moving.
import type { Db } from './compile.ts'
import { signPayload } from './signature.ts'

export type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>
export type N8nDeps = {
  db: Db & { rpc: Rpc }
  secret: string | undefined
  supabaseUrl: string
  fetch: typeof fetch
  now?: () => number
}

export type N8n = { base: string; path: string }

export async function n8nConfig(db: Db): Promise<N8n | null> {
  const { data } = await db.from('integrations').select('config, enabled').eq('kind', 'n8n').maybeSingle()
  const base = typeof data?.config?.base_url === 'string' ? data.config.base_url.replace(/\/+$/, '') : ''
  if (!data?.enabled || !base.startsWith('https://')) return null
  const path = typeof data.config.webhook_path === 'string' && data.config.webhook_path.startsWith('/') ? data.config.webhook_path.replace(/\/+$/, '') : '/webhook/konu'
  return { base, path }
}

/** Signs and posts one message to n8n. Never throws. */
export async function post(deps: N8nDeps, n8n: N8n, event: string, payload: Record<string, unknown>, callId: string | null) {
  const body = JSON.stringify({ event, ...payload, sent_at: new Date((deps.now?.() ?? Date.now() / 1000) * 1000).toISOString() })
  const started = Date.now()
  let ok = false
  let status = 0
  let reply: any = null
  let error: string | null = null
  try {
    const res = await deps.fetch(`${n8n.base}${n8n.path}/${event}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-konu-signature': await signPayload(deps.secret!, body, deps.now?.()) },
      body,
      signal: AbortSignal.timeout(15_000),
    })
    status = res.status
    const text = await res.text()
    try { reply = text ? JSON.parse(text) : null } catch { reply = text.slice(0, 300) }
    ok = res.ok
    if (!ok) error = `The calling engine answered ${res.status}${typeof reply === 'string' && reply ? `: ${reply}` : reply?.message ? `: ${reply.message}` : ''}`
  } catch (e) {
    error = `The calling engine could not be reached: ${(e as Error).message}`
  }
  await deps.db.rpc('log_outbound', { p_event: event, p_call: callId, p_payload: JSON.parse(body), p_ok: ok, p_error: error })
  return { ok, status, reply, error, ms: Date.now() - started }
}


/** What call.start carries, for a call already started in the database (start_call or pick_dials). */
export function callStart(deps: Pick<N8nDeps, 'supabaseUrl'>, started: Record<string, any>, extra: Record<string, unknown> = {}) {
  const test = Boolean(started.test)
  return {
    call_id: started.call_id, line_id: started.line_id, agent_id: started.agent_id, agent_version: started.agent_version,
    lead_id: started.lead_id ?? null, phone: started.phone, variables: started.variables ?? {}, test,
    campaign_id: started.campaign_id ?? null, queue_id: started.queue_id ?? null, reason: started.reason ?? null,
    runtime_url: `${deps.supabaseUrl}/functions/v1/agent-runtime?agent_id=${started.agent_id}${test ? '&draft=1' : `&version=${started.agent_version}`}`,
    events_url: `${deps.supabaseUrl}/functions/v1/n8n-events`,
    ...extra,
  }
}

/** Sends one started call to n8n. If n8n refuses, the call fails, its line is freed and its retry is planned. */
export async function sendCall(deps: N8nDeps, n8n: N8n, started: Record<string, any>, extra: Record<string, unknown> = {}) {
  const r = await post(deps, n8n, 'call.start', callStart(deps, started, extra), started.call_id)
  if (!r.ok) {
    await deps.db.rpc('fail_call', { p_call: started.call_id, p_reason: r.error ?? 'calling engine failed' })
    return { ok: false as const, error: r.error }
  }
  const pcid = r.reply && typeof r.reply === 'object' && typeof r.reply.provider_call_id === 'string' ? r.reply.provider_call_id : null
  if (pcid) await deps.db.from('calls').update({ provider_call_id: pcid }).eq('id', started.call_id)
  return { ok: true as const, provider_call_id: pcid }
}

/** Dials whatever is due (instant leads, callbacks, campaigns) while lines are free. Never throws. */
export async function dialNext(deps: N8nDeps, n8n?: N8n | null): Promise<{ dialled: number; failed: number; error?: string }> {
  const where = n8n ?? await n8nConfig(deps.db)
  if (!where || !deps.secret) return { dialled: 0, failed: 0, error: 'the calling engine is not set up' }
  const { data, error } = await deps.db.rpc('pick_dials', { p_limit: 4 })
  if (error) return { dialled: 0, failed: 0, error: error.message }
  let dialled = 0
  let failed = 0
  for (const started of (Array.isArray(data) ? data : [])) {
    const r = await sendCall(deps, where, started)
    if (r.ok) dialled++
    else failed++
  }
  return { dialled, failed }
}
