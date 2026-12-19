// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { handleRuntime } from '../supabase/functions/_shared/runtime'
import { signPayload, verifyPayload } from '../supabase/functions/_shared/signature'
import { fakeDb } from './fakedb'

const SECRET = 'n8n-shared-secret-for-tests'
const A = '11111111-1111-4111-8111-111111111111'

describe('signature', () => {
  it('round trips', async () => expect((await verifyPayload(SECRET, await signPayload(SECRET, 'body'), 'body')).ok).toBe(true))
  it('rejects a changed body', async () => expect(await verifyPayload(SECRET, await signPayload(SECRET, 'body'), 'b0dy')).toMatchObject({ ok: false, reason: 'bad_signature' }))
  it('rejects the wrong secret', async () => expect(await verifyPayload('other', await signPayload(SECRET, 'x'), 'x')).toMatchObject({ reason: 'bad_signature' }))
  it('rejects an old request', async () => expect(await verifyPayload(SECRET, await signPayload(SECRET, 'x', 1000), 'x', 2000)).toMatchObject({ reason: 'stale' }))
  it('rejects junk', async () => { expect(await verifyPayload(SECRET, null, 'x')).toMatchObject({ reason: 'missing' }); expect(await verifyPayload(SECRET, 't=1,v1=zz', 'x')).toMatchObject({ reason: 'malformed' }) })
})

const compiled = { schema: 'konu.agent/1', agent: { id: A, version: 2 } }
const tables = (status = 'live', taking = true) => ({
  agents: [{ id: A, status, taking_calls: taking, published_version: 2 }],
  agent_versions: [{ agent_id: A, version: 2, snapshot: { compiled } }],
})
async function call(query: string, opts: { status?: string; taking?: boolean; seen?: Set<string>; header?: string } = {}) {
  const seen = opts.seen ?? new Set<string>()
  const header = opts.header ?? await signPayload(SECRET, query)
  return handleRuntime(new Request(`https://x.supabase.co/functions/v1/agent-runtime?${query}`, { headers: { 'x-konu-signature': header } }), {
    db: fakeDb(tables(opts.status, opts.taking)), secret: SECRET,
    remember: async (n) => { if (seen.has(n)) return false; seen.add(n); return true },
  })
}

describe('agent-runtime', () => {
  it('serves the published version', async () => {
    const r = await call(`agent_id=${A}`)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ draft: false, payload: compiled })
  })
  it('refuses unsigned requests', async () => expect((await call(`agent_id=${A}`, { header: '' })).status).toBe(401))
  it('refuses a signature for a different agent', async () => expect((await call(`agent_id=${A}`, { header: await signPayload(SECRET, 'agent_id=other') })).status).toBe(401))
  it('refuses a replay', async () => {
    const seen = new Set<string>()
    const header = await signPayload(SECRET, `agent_id=${A}`)
    expect((await call(`agent_id=${A}`, { seen, header })).status).toBe(200)
    expect((await call(`agent_id=${A}`, { seen, header })).status).toBe(401)
  })
  it('refuses a draft agent', async () => expect((await call(`agent_id=${A}`, { status: 'draft', taking: false })).status).toBe(409))
  it('refuses a paused agent', async () => expect((await call(`agent_id=${A}`, { status: 'paused', taking: false })).status).toBe(409))
  it('404s a missing version', async () => expect((await call(`agent_id=${A}&version=9`)).status).toBe(404))
  it('rejects a bad id', async () => expect((await call('agent_id=nope')).status).toBe(400))
})
