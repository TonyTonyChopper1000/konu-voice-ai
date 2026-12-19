// Shared sign-in lock for the serverless functions. Files starting with "_" are not routes on Vercel.
// Every request must carry the KONU admin's Supabase access token, checked against the project's keys.
import { createRemoteJWKSet, jwtVerify } from 'jose'

const SUPABASE_URL = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '')
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? 'aiforkokku@gmail.com').toLowerCase()
const jwks = SUPABASE_URL ? createRemoteJWKSet(new URL(process.env.SUPABASE_JWKS_URL ?? `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`)) : null
// Projects still on the older shared-secret tokens set SUPABASE_JWT_SECRET instead.
const legacy = process.env.SUPABASE_JWT_SECRET ? new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET) : null

/** The admin's email if the bearer token is a valid, unexpired Supabase session for them; otherwise null. */
export async function admin(request) {
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token || !SUPABASE_URL) return null
  const options = { issuer: `${SUPABASE_URL}/auth/v1`, audience: 'authenticated' }
  try {
    const { payload } = legacy ? await jwtVerify(token, legacy, options) : await jwtVerify(token, jwks, options)
    const email = String(payload.email ?? '').toLowerCase()
    return payload.role === 'authenticated' && email === ADMIN_EMAIL ? email : null
  } catch {
    return null
  }
}

/** Requests must come from the dashboard's own origin. */
export function sameOrigin(request) {
  const origin = request.headers.get('origin')
  try {
    return Boolean(origin) && new URL(origin).host === request.headers.get('host')
  } catch {
    return false
  }
}

const recent = new Map()
/** A small per-user limiter: more than `max` requests in a minute is refused. */
export function tooMany(who, max = 8) {
  const now = Date.now()
  const times = (recent.get(who) ?? []).filter((t) => now - t < 60_000)
  times.push(now)
  recent.set(who, times)
  if (recent.size > 5000) recent.clear()
  return times.length > max
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
