// Signed requests to the console, the same scheme as dashboard/supabase/functions/_shared/signature.ts:
//   X-Konu-Signature: t=<unix seconds>,n=<nonce>,v1=<hex HMAC-SHA256(secret, "<t>.<n>.<payload>")>
// The payload is the raw body for POST and the query string (without "?") for GET.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

export function sign(secret: string, payload: string, t = Math.floor(Date.now() / 1000), nonce = randomUUID()): string {
  const v1 = createHmac('sha256', secret).update(`${t}.${nonce}.${payload}`).digest('hex')
  return `t=${t},n=${nonce},v1=${v1}`
}

/** Compares two secrets in constant time. */
export function sameSecret(given: string | undefined | null, want: string): boolean {
  if (!given || !want) return false
  const a = Buffer.from(given), b = Buffer.from(want)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** A short token for one call's provider URLs, so a stranger cannot drive someone else's call. */
export function callToken(secret: string, sessionId: string): string {
  return createHmac('sha256', secret).update(`call:${sessionId}`).digest('base64url').slice(0, 22)
}
