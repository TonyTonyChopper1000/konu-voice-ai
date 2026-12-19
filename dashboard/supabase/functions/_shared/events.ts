// n8n-events: n8n tells the console what happened. Signed with N8N_SHARED_SECRET over the raw body.
//   POST /functions/v1/n8n-events  {event, call_id? | provider_call_id?, ...}   (see apply_call_event)
// Answers 200 with what changed (for call.ringing on an inbound call: whether to answer, and which
// agent), 401 for a bad or repeated signature, 422 when the event could not be applied.
import { verifyPayload } from './signature.ts'

export type EventsDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>
  secret: string | undefined
  remember: (nonce: string) => Promise<boolean>
  supabaseUrl: string
  now?: () => number
}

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

  const { data, error } = await deps.rpc('apply_call_event', { p: event })
  if (error) return json({ ok: false, error: error.message }, 500)
  if (!data?.ok) return json(data ?? { ok: false }, 422)
  // An inbound call that was accepted: n8n fetches the agent from here next.
  if (data.accept && data.agent_id) data.runtime_url = `${deps.supabaseUrl}/functions/v1/agent-runtime?agent_id=${data.agent_id}&version=${data.agent_version}`
  return json(data)
}
