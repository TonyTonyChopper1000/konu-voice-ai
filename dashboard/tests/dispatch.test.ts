// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { handleDispatch } from '../supabase/functions/_shared/dispatch'
import { handleEvents } from '../supabase/functions/_shared/events'
import { signPayload, verifyPayload } from '../supabase/functions/_shared/signature'
import { fakeDb } from './fakedb'

const SECRET = 'n8n-shared-secret-for-tests'
const A = '11111111-1111-4111-8111-111111111111'
const C = '22222222-2222-4222-8222-222222222222'

function setup(opts: { n8nStatus?: number; start?: any; enabled?: boolean } = {}) {
  const calls: { fn: string; args: any }[] = []
  const sent: { url: string; body: any; sig: string | null }[] = []
  const tables = {
    integrations: [{ kind: 'n8n', enabled: opts.enabled ?? true, config: { base_url: 'https://konu.app.n8n.cloud/' } }],
    calls: [{ id: C, provider_call_id: null }],
  }
  const db = Object.assign(fakeDb(tables), {
    rpc: async (fn: string, args: any) => {
      calls.push({ fn, args })
      if (fn === 'start_call') return { data: opts.start ?? { ok: true, call_id: C, line_id: 2, agent_id: A, agent_version: 3, lead_id: null, phone: '+919811111111' }, error: null }
      return { data: null, error: null }
    },
  })
  const fakeFetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)), sig: new Headers(init.headers).get('x-konu-signature') })
    return new Response(JSON.stringify({ provider_call_id: 'pv-9' }), { status: opts.n8nStatus ?? 200 })
  }) as unknown as typeof fetch
  const deps = { db, isAdmin: async (t: string) => t === 'admin', secret: SECRET, supabaseUrl: 'https://x.supabase.co', fetch: fakeFetch }
  const go = (body: unknown, token = 'admin') => handleDispatch(new Request('https://x/functions/v1/dispatch', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), deps)
  return { go, calls, sent, tables }
}

describe('dispatch', () => {
  it('only answers the admin', async () => expect((await setup().go({ action: 'ping' }, 'someone')).status).toBe(401))
  it('needs the n8n address', async () => expect((await setup({ enabled: false }).go({ action: 'ping' })).status).toBe(409))
  it('places a test call and signs what it sends', async () => {
    const s = setup()
    const r = await s.go({ action: 'test_call', agent_id: A, phone: '9811111111' })
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ ok: true, call_id: C, provider_call_id: 'pv-9' })
    expect(s.calls[0]).toMatchObject({ fn: 'start_call', args: { p: { agent_id: A, test: true } } })
    expect(s.sent[0].url).toBe('https://konu.app.n8n.cloud/webhook/konu/call.start')
    expect(s.sent[0].body).toMatchObject({ event: 'call.start', call_id: C, test: true, runtime_url: `https://x.supabase.co/functions/v1/agent-runtime?agent_id=${A}&draft=1` })
    expect((await verifyPayload(SECRET, s.sent[0].sig, JSON.stringify(s.sent[0].body))).ok).toBe(true)
    expect(s.tables.calls[0].provider_call_id).toBe('pv-9')
    expect(s.calls.some((c) => c.fn === 'log_outbound' && c.args.p_ok === true)).toBe(true)
  })
  it('real calls fetch the published version', async () => {
    const s = setup()
    await s.go({ action: 'call', agent_id: A, phone: '9811111111' })
    expect(s.sent[0].body.runtime_url).toContain('&version=3')
  })
  it('explains a refusal', async () => {
    const r = await setup({ start: { ok: false, reason: 'no_free_line' } }).go({ action: 'call', agent_id: A, phone: '9811111111' })
    expect(r.status).toBe(409)
    expect((await r.json()).error).toContain('4 lines are busy')
  })
  it('fails the call and frees the line when n8n refuses', async () => {
    const s = setup({ n8nStatus: 500 })
    const r = await s.go({ action: 'test_call', agent_id: A, phone: '9811111111' })
    expect(r.status).toBe(502)
    expect(s.calls.find((c) => c.fn === 'fail_call')?.args).toMatchObject({ p_call: C })
  })
  it('tick dials what is due', async () => {
    const s = setup()
    expect(await (await s.go({ action: 'tick' })).json()).toMatchObject({ ok: true, dialled: 0 })
    expect(s.calls.some((c) => c.fn === 'pick_dials')).toBe(true)
  })
  it('ping records the result', async () => {
    const s = setup()
    expect(await (await s.go({ action: 'ping' })).json()).toMatchObject({ ok: true })
    expect((s.tables.integrations[0] as any).last_ok_at).toBeTruthy()
  })
})

describe('n8n-events', () => {
  const run = async (body: string, header?: string, data: any = { ok: true, call_id: C }, picks: any[] = []) => {
    const seen = new Set<string>()
    const got: { fn: string; args: any }[] = []
    const sent: any[] = []
    const db = Object.assign(fakeDb({ integrations: [{ kind: 'n8n', enabled: true, config: { base_url: 'https://konu.app.n8n.cloud' } }], calls: [] }), {
      rpc: async (fn: string, args: any) => { got.push({ fn, args }); return { data: fn === 'apply_call_event' ? data : fn === 'pick_dials' ? picks : null, error: null } },
    })
    const deps = {
      db, secret: SECRET, supabaseUrl: 'https://x.supabase.co',
      fetch: (async (_u: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{}', { status: 200 }) }) as unknown as typeof fetch,
      remember: async (n: string) => { if (seen.has(n)) return false; seen.add(n); return true },
    }
    const sig = header ?? await signPayload(SECRET, body)
    const res = await handleEvents(new Request('https://x/functions/v1/n8n-events', { method: 'POST', headers: { 'x-konu-signature': sig }, body }), deps)
    return { res, got, sent, again: () => handleEvents(new Request('https://x', { method: 'POST', headers: { 'x-konu-signature': sig }, body }), deps) }
  }
  it('applies a signed event', async () => {
    const r = await run('{"event":"call.answered","call_id":"x"}')
    expect(r.res.status).toBe(200)
    expect(r.got[0]).toEqual({ fn: 'apply_call_event', args: { p: { event: 'call.answered', call_id: 'x' } } })
    expect(r.got.some((g) => g.fn === 'pick_dials')).toBe(false)
  })
  it('refuses a bad signature', async () => expect((await run('{"event":"error"}', await signPayload(SECRET, '{}'))).res.status).toBe(401))
  it('refuses a replay', async () => expect((await (await run('{"event":"error"}')).again()).status).toBe(401))
  it('says 422 when the event did not apply', async () => expect((await run('{"event":"call.ended"}', undefined, { ok: false, error: 'no such call' })).res.status).toBe(422))
  it('hands an accepted inbound call its runtime address', async () => {
    const r = await run('{"event":"call.ringing","direction":"inbound"}', undefined, { ok: true, accept: true, agent_id: A, agent_version: 4 })
    expect((await r.res.json()).runtime_url).toBe(`https://x.supabase.co/functions/v1/agent-runtime?agent_id=${A}&version=4`)
  })
  it('a new lead is dialled at once', async () => {
    const pick = { ok: true, call_id: C, line_id: 1, agent_id: A, agent_version: 2, lead_id: 'L', phone: '+919811111111', queue_id: 'Q', variables: { name: 'Meera' } }
    const r = await run('{"event":"lead.created","phone":"9811111111","source":"meta"}', undefined, { ok: true, lead_id: 'L', queued: true }, [pick])
    expect((await r.res.json()).queue).toEqual({ dialled: 1, failed: 0 })
    expect(r.sent[0]).toMatchObject({ event: 'call.start', call_id: C, queue_id: 'Q', variables: { name: 'Meera' }, runtime_url: `https://x.supabase.co/functions/v1/agent-runtime?agent_id=${A}&version=2` })
  })
  it('a tick dials without recording an event', async () => {
    const r = await run('{"event":"tick"}', undefined, undefined, [])
    expect(await r.res.json()).toMatchObject({ ok: true, dialled: 0, failed: 0, ads: { conversions: { sent: 0 } } })
    const fns = r.got.map((g) => g.fn)
    expect(fns[0]).toBe('pick_dials')
    expect(fns).not.toContain('apply_call_event')
  })
  it('a repeated event does not dial again', async () => {
    const r = await run('{"event":"call.ended","call_id":"x"}', undefined, { ok: true, duplicate: true })
    expect(r.got.some((g) => g.fn === 'pick_dials')).toBe(false)
  })
})
