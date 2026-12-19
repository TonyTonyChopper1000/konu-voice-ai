// integrations: checks a connection with the keys stored in Vault. Only the signed-in admin can ask.
//   POST /functions/v1/integrations  {action: 'check', kind}
// The keys are read here (service role) and never sent back to the browser; only the result is.
import type { Db } from './compile.ts'
import { checkIntegration, integrationDef } from './integrations.ts'

export type ConnectDeps = {
  db: Db & { rpc: Rpc }
  isAdmin: (token: string) => Promise<boolean>
  fetch: typeof fetch
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } })

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>

/** An integration's saved settings and keys (from Vault) as one map; null when it was never saved. */
export async function loadIntegration(db: Db & { rpc: Rpc }, kind: string): Promise<Record<string, string> | null | Error> {
  const { data: row } = await db.from('integrations').select('kind, config, secret_id').eq('kind', kind).maybeSingle()
  if (!row) return null
  let secret: Record<string, string> = {}
  if (row.secret_id) {
    const { data, error } = await db.rpc('get_integration_secret', { p_kind: kind })
    if (error) return new Error('Could not read the stored keys.')
    try { secret = data ? JSON.parse(data) : {} } catch { secret = { value: String(data) } }
  }
  const values: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...row.config, ...secret })) if (v !== null && v !== undefined) values[k] = String(v)
  return values
}

export async function handleConnect(req: Request, deps: ConnectDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token || !(await deps.isAdmin(token))) return json({ error: 'Sign in as the KONU admin.' }, 401)
  const body = await req.json().catch(() => null) as { action?: string; kind?: string } | null
  if (body?.action !== 'check' || !body.kind || !integrationDef(body.kind)) return json({ error: 'Unknown integration' }, 400)

  const values = await loadIntegration(deps.db, body.kind)
  if (values === null) return json({ ok: false, detail: 'Save the keys first.' }, 404)
  if (values instanceof Error) return json({ ok: false, detail: values.message }, 500)

  const result = await checkIntegration(body.kind, values, deps.fetch)
  const now = new Date().toISOString()
  await deps.db.from('integrations').update(result.ok === false
    ? { last_error: result.detail, enabled: false }
    : { last_ok_at: result.ok ? now : null, last_error: null, enabled: true }).eq('kind', body.kind)
  return json(result)
}
