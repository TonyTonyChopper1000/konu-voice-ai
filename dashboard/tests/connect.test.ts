// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { handleConnect } from '../supabase/functions/_shared/connect'
import { checkIntegration, INTEGRATIONS } from '../supabase/functions/_shared/integrations'
import { fakeDb } from './fakedb'

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

function setup(secret: Record<string, string> | null, respond: (url: string, init?: RequestInit) => Response) {
  const tables = { integrations: [{ kind: 'meta_ads', config: { ad_account_id: '123' }, secret_id: secret ? 's1' : null, enabled: false, last_ok_at: null as string | null, last_error: null as string | null }] }
  const calls: string[] = []
  const db = Object.assign(fakeDb(tables), { rpc: async (fn: string) => ({ data: fn === 'get_integration_secret' && secret ? JSON.stringify(secret) : null, error: null }) })
  const deps = { db, isAdmin: async (t: string) => t === 'admin', fetch: (async (u: string, init?: RequestInit) => { calls.push(u); return respond(u, init) }) as unknown as typeof fetch }
  const go = (body: unknown, token = 'admin') => handleConnect(new Request('https://x/functions/v1/integrations', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), deps)
  return { go, calls, row: tables.integrations[0] }
}

describe('integrations edge function', () => {
  it('only answers the admin', async () => expect((await setup(null, () => reply(200, {})).go({ action: 'check', kind: 'meta_ads' }, 'nope')).status).toBe(401))
  it('checks with config + Vault keys and records success', async () => {
    const s = setup({ access_token: 'tok' }, () => reply(200, { name: 'KONU Ads', account_status: 1 }))
    const r = await (await s.go({ action: 'check', kind: 'meta_ads' })).json()
    expect(r).toEqual({ ok: true, detail: 'Ad account "KONU Ads"' })
    expect(s.calls[0]).toContain('/act_123?fields=name,account_status&access_token=tok')
    expect(s.row.enabled).toBe(true)
    expect(s.row.last_ok_at).toBeTruthy()
  })
  it('records the provider\'s own error and switches it off', async () => {
    const s = setup({ access_token: 'bad' }, () => reply(400, { error: { message: 'Invalid OAuth access token.' } }))
    expect(await (await s.go({ action: 'check', kind: 'meta_ads' })).json()).toEqual({ ok: false, detail: 'Invalid OAuth access token.' })
    expect(s.row).toMatchObject({ enabled: false, last_error: 'Invalid OAuth access token.' })
  })
  it('says what is missing without calling anyone', async () => {
    const s = setup(null, () => reply(200, {}))
    expect((await (await s.go({ action: 'check', kind: 'meta_ads' })).json()).detail).toBe('Missing: System user access token')
    expect(s.calls).toHaveLength(0)
  })
  it('refuses unknown kinds', async () => expect((await setup(null, () => reply(200, {})).go({ action: 'check', kind: 'evil' })).status).toBe(400))
})

describe('provider checks', () => {
  const ok = (body: unknown) => (async () => reply(200, body)) as unknown as typeof fetch
  it('Google services swap the refresh token first', async () => {
    const seen: string[] = []
    const f = (async (u: string) => { seen.push(u); return u.includes('oauth2') ? reply(200, { access_token: 'at' }) : reply(200, { emailAddress: 'sales@konu.in' }) }) as unknown as typeof fetch
    expect(await checkIntegration('gmail', { client_id: 'c', client_secret: 's', refresh_token: 'r' }, f)).toEqual({ ok: true, detail: 'Mailbox sales@konu.in' })
    expect(seen).toEqual(['https://oauth2.googleapis.com/token', 'https://gmail.googleapis.com/gmail/v1/users/me/profile'])
  })
  it('Microsoft gets an app token for the tenant', async () => {
    const seen: string[] = []
    const f = (async (u: string) => { seen.push(u); return u.includes('login.microsoftonline') ? reply(200, { access_token: 'at' }) : reply(200, { value: [{ displayName: 'KONU' }] }) }) as unknown as typeof fetch
    expect((await checkIntegration('teams', { tenant_id: 't1', client_id: 'c', client_secret: 's' }, f)).detail).toBe('Organisation "KONU"')
    expect(seen[0]).toBe('https://login.microsoftonline.com/t1/oauth2/v2.0/token')
  })
  it('a key that cannot be checked is saved, not failed', async () => expect((await checkIntegration('sarvam', { api_key: 'k' }, ok({}))).ok).toBeNull())
  it('Slack refuses a URL that is not a Slack webhook', async () => expect((await checkIntegration('slack', { webhook_url: 'https://evil.example/x' }, ok({}))).ok).toBe(false))
  it('a network failure is a clear message, not a crash', async () => {
    const f = (async () => { throw new Error('getaddrinfo ENOTFOUND') }) as unknown as typeof fetch
    expect(await checkIntegration('anthropic', { api_key: 'k' }, f)).toEqual({ ok: false, detail: 'Could not reach the service: getaddrinfo ENOTFOUND' })
  })
  it('the voice service: up, with lines in use, and a wrong key or http address is said plainly', async () => {
    const seen: { url: string; key: string }[] = []
    const f = (async (u: string, init?: RequestInit) => { seen.push({ url: u, key: ((init?.headers ?? {}) as Record<string, string>)['x-konu-voice-key'] }); return reply(200, { ok: true, service: 'konu-voice', telephony: 'plivo', lines: { busy: 1, max: 4 } }) }) as unknown as typeof fetch
    expect(await checkIntegration('voice_service', { url: 'https://voice.konu.in/', api_key: 'k1' }, f)).toEqual({ ok: true, detail: 'Up · plivo · 1 of 4 lines in use' })
    expect(seen[0]).toEqual({ url: 'https://voice.konu.in/health', key: 'k1' })
    expect((await checkIntegration('voice_service', { url: 'https://v.x', api_key: 'bad' }, ok({ ok: true, service: 'konu-voice', telephony: 'plivo' }))).detail).toBe('The service answered, but did not accept the key.')
    expect((await checkIntegration('voice_service', { url: 'http://v.x', api_key: 'k' }, ok({}))).ok).toBe(false)
  })
  it('every integration has a name, category and fields', () => {
    for (const i of INTEGRATIONS) { expect(i.name && i.category && i.blurb).toBeTruthy(); expect(new Set(i.fields.map((f) => f.key)).size).toBe(i.fields.length) }
    expect(new Set(INTEGRATIONS.map((i) => i.kind)).size).toBe(INTEGRATIONS.length)
    for (const k of ['meta_ads', 'google_ads', 'instagram', 'youtube', 'facebook_page', 'linkedin', 'teams', 'google_calendar', 'outlook', 'gmail']) expect(INTEGRATIONS.some((i) => i.kind === k)).toBe(true)
  })
})
