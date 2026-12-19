// n8n-events: n8n tells the console what happened. Signed with N8N_SHARED_SECRET over the raw body.
//   POST /functions/v1/n8n-events  {event, call_id? | provider_call_id?, ...}   (see apply_call_event)
//   {event: 'tick'} dials whatever is due; n8n sends one every few minutes as a safety net.
// Answers 200 with what changed (for call.ringing on an inbound call: whether to answer, and which
// agent), 401 for a bad or repeated signature, 422 when the event could not be applied.
import { dialNext, type N8nDeps } from './n8n.ts'
import { runAds } from './ads.ts'
import { runSheetSyncs } from './sheets.ts'
import { verifyPayload } from './signature.ts'

export type EventsDeps = N8nDeps & {
  remember: (nonce: string) => Promise<boolean>
}

/** Events after which there may be a call to make: a new lead, a free line, a WhatsApp "call me". */
const KEEPS_QUEUE_MOVING = new Set(['lead.created', 'call.ended', 'error', 'whatsapp.in'])

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

export async function handleEvents(req: Request, deps: EventsDeps): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  if (!deps.secret) return json({ error: 'N8N_SHARED_SECRET is not set' }, 500)
  const raw = await req.text()
  if (raw.length > 1_000_000) return json({ error: 'too large' }, 413)
  const verdict = await verifyPayload(deps.secret, req.headers.get('x-konu-signature'), raw, deps.now?.())
  if (!verdict.ok) return json({ error: `signature ${verdict.reason}` }, 401)
  if (!(await deps.remember(verdict.nonce))) return json({ error: 'signature replayed' }, 401)

  let event: unknown
  try { event = JSON.parse(raw) } catch { return json({ error: 'body is not JSON' }, 400) }
  if (!event || typeof event !== 'object' || Array.isArray(event)) return json({ error: 'body must be one event object' }, 400)

  const name = (event as { event?: unknown }).event
  // tick: n8n's timer. Nothing to record: read new sheet rows (and write results back), dial whatever is due, then the ad work.
  if (name === 'tick') {
    const sheets = await runSheetSyncs(deps).catch((e) => [{ error: String(e) }])
    const queue = await dialNext(deps)
    // after the dialler: conversions back to the ad platforms, and spend (hourly)
    const ads = await runAds(deps)
    return json({ ok: true, ...(sheets.length ? { sheets } : {}), ads, ...queue })
  }

  const { data, error } = await deps.db.rpc('apply_call_event', { p: event })
  if (error) return json({ ok: false, error: error.message }, 500)
  if (!data?.ok) return json(data ?? { ok: false }, 422)
  // An inbound call that was accepted: n8n fetches the agent from here next.
  if (data.accept && data.agent_id) data.runtime_url = `${deps.supabaseUrl}/functions/v1/agent-runtime?agent_id=${data.agent_id}&version=${data.agent_version}`
  if (typeof name === 'string' && KEEPS_QUEUE_MOVING.has(name) && !data.duplicate) data.queue = await dialNext(deps)
  return json(data)
}
