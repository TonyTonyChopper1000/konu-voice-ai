// dispatch: the console asks n8n to do something. Only the signed-in admin can use it.
//   POST /functions/v1/dispatch  {action, ...}
//     test_call    {agent_id, phone, variables?}        rings the admin's own phone with the working copy
//     call         {agent_id, phone|lead_id, variables?, campaign_id?, queue_id?, attempt?}
//     agent_sync   {agent_id, version}                  tells n8n a new version is live
//     ping         {}                                   checks n8n answers and shares the secret
// Every request to n8n is signed (signature.ts) and logged in webhook_events.
import type { Db } from './compile.ts'
import { signPayload } from './signature.ts'

export type DispatchDeps = {
  db: Db & { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }> }
  /** True when the bearer token belongs to the signed-in admin. */
  isAdmin: (token: string) => Promise<boolean>
  secret: string | undefined
  supabaseUrl: string
  fetch: typeof fetch
  now?: () => number
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Why start_call said no, in words for the console. */
export const REASON: Record<string, string> = {
  bad_phone: 'That is not a valid phone number.',
  no_agent: 'No such agent.',
  agent_archived: 'This agent is archived.',
  agent_not_live: 'The agent is not live and taking calls. Publish it and turn on Taking calls.',
  dnc: 'This number is on the do-not-call list.',
  outside_window: 'It is outside the calling window (Settings). Real calls wait until it opens.',
  no_free_line: 'All 4 lines are busy. Try again in a moment.',
}

type N8n = { base: string; path: string }

async function n8nConfig(db: Db): Promise<N8n | null> {
  const { data } = await db.from('integrations').select('config, enabled').eq('kind', 'n8n').maybeSingle()
  const base = typeof data?.config?.base_url === 'string' ? data.config.base_url.replace(/\/+$/, '') : ''
  if (!data?.enabled || !base.startsWith('https://')) return null
  const path = typeof data.config.webhook_path === 'string' && data.config.webhook_path.startsWith('/') ? data.config.webhook_path.replace(/\/+$/, '') : '/webhook/konu'
  return { base, path }
}

/** Signs and posts one message to n8n. Never throws. */
async function post(deps: DispatchDeps, n8n: N8n, event: string, payload: Record<string, unknown>, callId: string | null) {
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
    if (!ok) error = `n8n answered ${res.status}${typeof reply === 'string' && reply ? `: ${reply}` : reply?.message ? `: ${reply.message}` : ''}`
  } catch (e) {
    error = `n8n could not be reached: ${(e as Error).message}`
  }
  await deps.db.rpc('log_outbound', { p_event: event, p_call: callId, p_payload: JSON.parse(body), p_ok: ok, p_error: error })
  return { ok, status, reply, error, ms: Date.now() - started }
}

export async function handleDispatch(req: Request, deps: DispatchDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token || !(await deps.isAdmin(token))) return json({ error: 'Sign in as the KONU admin.' }, 401)
  if (!deps.secret) return json({ error: 'N8N_SHARED_SECRET is not set on the edge functions.' }, 500)

  const body = await req.json().catch(() => null) as Record<string, any> | null
  const action = body?.action
  const n8n = await n8nConfig(deps.db)
  if (!n8n) return json({ error: 'Set the n8n address on the Numbers & lines page first.' }, 409)

  if (action === 'ping') {
    const r = await post(deps, n8n, 'ping', {}, null)
    await deps.db.from('integrations').update(r.ok ? { last_ok_at: new Date().toISOString(), last_error: null } : { last_error: r.error }).eq('kind', 'n8n')
    return json({ ok: r.ok, status: r.status, ms: r.ms, error: r.error, reply: r.reply })
  }

  if (action === 'agent_sync') {
    if (!UUID.test(body?.agent_id ?? '') || !Number.isInteger(body?.version)) return json({ error: 'agent_id and version are needed' }, 400)
    const r = await post(deps, n8n, 'agent.sync', { agent_id: body!.agent_id, version: body!.version, runtime_url: `${deps.supabaseUrl}/functions/v1/agent-runtime?agent_id=${body!.agent_id}&version=${body!.version}` }, null)
    return json({ ok: r.ok, error: r.error }, r.ok ? 200 : 502)
  }

  if (action === 'test_call' || action === 'call') {
    const test = action === 'test_call'
    if (!UUID.test(body?.agent_id ?? '')) return json({ error: 'agent_id is needed' }, 400)
    let phone: string | undefined = typeof body?.phone === 'string' ? body.phone : undefined
    if (!phone && UUID.test(body?.lead_id ?? '')) {
      const { data } = await deps.db.from('leads').select('phone').eq('id', body!.lead_id).maybeSingle()
      phone = data?.phone
    }
    const { data: started, error } = await deps.db.rpc('start_call', { p: {
      agent_id: body!.agent_id, phone, test, lead_id: body?.lead_id ?? null, campaign_id: body?.campaign_id ?? null,
      queue_id: body?.queue_id ?? null, attempt: body?.attempt ?? 1, source: body?.source ?? null,
    } })
    if (error) return json({ error: error.message }, 500)
    if (!started?.ok) return json({ ok: false, reason: started?.reason, error: REASON[started?.reason] ?? started?.reason }, 409)

    const variables = body?.variables && typeof body.variables === 'object' ? body.variables : {}
    const runtime = `${deps.supabaseUrl}/functions/v1/agent-runtime?agent_id=${started.agent_id}${test ? '&draft=1' : `&version=${started.agent_version}`}`
    const r = await post(deps, n8n, 'call.start', {
      call_id: started.call_id, line_id: started.line_id, agent_id: started.agent_id, agent_version: started.agent_version,
      lead_id: started.lead_id, phone: started.phone, variables, test, campaign_id: body?.campaign_id ?? null,
      runtime_url: runtime, events_url: `${deps.supabaseUrl}/functions/v1/n8n-events`,
    }, started.call_id)
    if (!r.ok) {
      await deps.db.rpc('fail_call', { p_call: started.call_id, p_reason: r.error ?? 'n8n failed' })
      return json({ ok: false, call_id: started.call_id, error: r.error }, 502)
    }
    const pcid = r.reply && typeof r.reply === 'object' && typeof r.reply.provider_call_id === 'string' ? r.reply.provider_call_id : null
    if (pcid) await deps.db.from('calls').update({ provider_call_id: pcid }).eq('id', started.call_id)
    return json({ ok: true, call_id: started.call_id, line_id: started.line_id, provider_call_id: pcid })
  }

  return json({ error: 'Unknown action' }, 400)
}
