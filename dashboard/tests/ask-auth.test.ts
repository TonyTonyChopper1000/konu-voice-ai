// @vitest-environment node
import { SignJWT } from 'jose'
import { beforeAll, describe, expect, it } from 'vitest'

const SECRET = 'test-secret-that-is-long-enough-for-hs256'
const URL_ = 'https://example.supabase.co'
let POST: (r: Request) => Promise<Response>

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: URL_, SUPABASE_JWT_SECRET: SECRET, ANTHROPIC_API_KEY: 'test', ANTHROPIC_URL: 'http://127.0.0.1:9' })
  // @ts-expect-error plain JS serverless function
  ;({ POST } = await import('../api/ask.js'))
})

const token = (claims: Record<string, unknown>, issuer = `${URL_}/auth/v1`) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuer(issuer).setAudience('authenticated').setExpirationTime('5m').sign(new TextEncoder().encode(SECRET))

const ask = (auth?: string) => POST(new Request('https://konu.app/api/ask', {
  method: 'POST',
  headers: { origin: 'https://konu.app', host: 'konu.app', 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
  body: JSON.stringify({ question: 'How many visits today?' }),
}))

describe('api/ask sign-in lock', () => {
  it('refuses a request with no token', async () => expect((await ask()).status).toBe(401))
  it('refuses a junk token', async () => expect((await ask('nope')).status).toBe(401))
  it('refuses another account', async () => expect((await ask(await token({ role: 'authenticated', email: 'someone@else.com' }))).status).toBe(401))
  it('refuses a token from another project', async () => expect((await ask(await token({ role: 'authenticated', email: 'aiforkokku@gmail.com' }, 'https://evil.supabase.co/auth/v1'))).status).toBe(401))
  // Past the lock it tries Claude, which is unreachable in the test: 502 means the token was accepted.
  it('lets the admin through', async () => expect((await ask(await token({ role: 'authenticated', email: 'AIforKokku@gmail.com' }))).status).toBe(502))
})
