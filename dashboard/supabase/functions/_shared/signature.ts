// Signed requests between the console and n8n, both ways.
//   X-Konu-Signature: t=<unix seconds>,n=<nonce>,v1=<hex HMAC-SHA256(secret, "<t>.<n>.<payload>")>
// The payload is the raw body for POST, and the query string (without "?") for GET.
// Web Crypto only, so it runs the same in Deno, Node and the browser.

const enc = new TextEncoder()

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)))
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Compares without leaking where two strings differ. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

export async function signPayload(secret: string, payload: string, t = Math.floor(Date.now() / 1000), nonce = crypto.randomUUID()): Promise<string> {
  return `t=${t},n=${nonce},v1=${await hmac(secret, `${t}.${nonce}.${payload}`)}`
}

export type Verdict = { ok: true; nonce: string; t: number } | { ok: false; reason: 'missing' | 'malformed' | 'stale' | 'bad_signature' }

/** Checks the header. Replay (a nonce seen before) is checked by the caller, against webhook_nonces. */
export async function verifyPayload(secret: string, header: string | null, payload: string, now = Math.floor(Date.now() / 1000), maxSkewS = 300): Promise<Verdict> {
  if (!header) return { ok: false, reason: 'missing' }
  const parts = Object.fromEntries(header.split(',').map((p) => { const i = p.indexOf('='); return [p.slice(0, i).trim(), p.slice(i + 1).trim()] }))
  const t = Number(parts.t)
  const nonce = parts.n
  if (!Number.isInteger(t) || !nonce || !/^[A-Za-z0-9_-]{8,100}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(parts.v1 ?? '')) return { ok: false, reason: 'malformed' }
  if (Math.abs(now - t) > maxSkewS) return { ok: false, reason: 'stale' }
  const want = await hmac(secret, `${t}.${nonce}.${payload}`)
  return same(want, parts.v1) ? { ok: true, nonce, t } : { ok: false, reason: 'bad_signature' }
}
