// agent-runtime: n8n asks for the agent it is about to run. Kept apart from Deno so it can be tested.
//   GET /functions/v1/agent-runtime?agent_id=<uuid>[&version=<n>][&draft=1]   (signed, see signature.ts)
// Without draft it serves the published version (or the one asked for) exactly as it was saved.
// With draft=1 it compiles the working copy now, for test calls and rehearsals.
import { compileAgent, loadCompileInput, type Db } from './compile.ts'
import { verifyPayload } from './signature.ts'

export type RuntimeDeps = {
  db: Db
  secret: string | undefined
  /** Records the nonce; false when it was seen before (a replay). */
  remember: (nonce: string) => Promise<boolean>
  now?: () => number
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function handleRuntime(req: Request, deps: RuntimeDeps): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'GET only' }, 405)
  if (!deps.secret) return json({ error: 'N8N_SHARED_SECRET is not set' }, 500)
  const url = new URL(req.url)
  const verdict = await verifyPayload(deps.secret, req.headers.get('x-konu-signature'), url.search.replace(/^\?/, ''), deps.now?.())
  if (!verdict.ok) return json({ error: `signature ${verdict.reason}` }, 401)
  if (!(await deps.remember(verdict.nonce))) return json({ error: 'signature replayed' }, 401)

  const agentId = url.searchParams.get('agent_id') ?? ''
  if (!UUID.test(agentId)) return json({ error: 'agent_id must be a uuid' }, 400)
  const draft = url.searchParams.get('draft') === '1'
  const asked = url.searchParams.get('version')

  if (draft) {
    try {
      const input = await loadCompileInput(deps.db, agentId)
      if (input.status === 'archived') return json({ error: 'agent is archived' }, 409)
      return json({ draft: true, payload: compileAgent({ ...input, version: input.current_version }) })
    } catch (e) {
      return json({ error: (e as Error).message }, (e as Error).message === 'No such agent' ? 404 : 500)
    }
  }

  const { data: agent, error } = await deps.db.from('agents').select('status, taking_calls, published_version').eq('id', agentId).maybeSingle()
  if (error) return json({ error: error.message }, 500)
  if (!agent) return json({ error: 'No such agent' }, 404)
  if (agent.status !== 'live' || !agent.taking_calls) return json({ error: `agent is ${agent.status}${agent.status === 'live' ? ' but not taking calls' : ''}` }, 409)
  const version = asked ? Number(asked) : agent.published_version
  if (!Number.isInteger(version)) return json({ error: 'agent has no published version' }, 409)
  const { data: row, error: e2 } = await deps.db.from('agent_versions').select('version, snapshot').eq('agent_id', agentId).eq('version', version).maybeSingle()
  if (e2) return json({ error: e2.message }, 500)
  if (!row?.snapshot?.compiled) return json({ error: `version ${version} not found` }, 404)
  return json({ draft: false, payload: row.snapshot.compiled })
}
