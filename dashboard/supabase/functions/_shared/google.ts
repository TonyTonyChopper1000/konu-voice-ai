// Google APIs with a service account (the JSON key from Google Cloud). Web Crypto only, so it runs the same in
// Deno (edge functions) and Node (tests). The spreadsheet must be shared with the service account's email.
export type ServiceAccount = { client_email: string; private_key: string; token_uri?: string }
type Fetch = typeof fetch

const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === 'string' ? new TextEncoder().encode(b) : b instanceof Uint8Array ? b : new Uint8Array(b)
  let s = ''
  for (const x of bytes) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function parseServiceAccount(json: string): ServiceAccount {
  let sa: Partial<ServiceAccount>
  try { sa = JSON.parse(json) } catch { throw new Error('The service account key is not valid JSON. Paste the whole file from Google Cloud.') }
  if (!sa.client_email || !sa.private_key?.includes('PRIVATE KEY')) throw new Error('The key needs client_email and private_key. Download a JSON key for the service account in Google Cloud.')
  return sa as ServiceAccount
}

async function signRS256(pem: string, data: string): Promise<string> {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  return b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data)))
}

/** The signed assertion Google exchanges for an access token. */
export async function serviceJwt(sa: ServiceAccount, scope: string, now = Math.floor(Date.now() / 1000)): Promise<string> {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope, aud: sa.token_uri ?? 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  return `${head}.${claims}.${await signRS256(sa.private_key, `${head}.${claims}`)}`
}

export async function googleToken(sa: ServiceAccount, scope: string, f: Fetch): Promise<string> {
  const res = await f(sa.token_uri ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await serviceJwt(sa, scope) }),
  })
  const j = await res.json().catch(() => ({})) as { access_token?: string; error_description?: string; error?: string }
  if (!res.ok || !j.access_token) throw new Error(`Google refused the service account: ${j.error_description ?? j.error ?? res.status}`)
  return j.access_token
}

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets'

/**
 * An access token from the keys saved for Google Sheets: a service account JSON key, or else an OAuth client with a
 * refresh token. `who` is the account the sheet must be shared with (empty for OAuth, where it is the login's own sheets).
 */
export async function sheetsAuth(v: Record<string, string>, f: Fetch): Promise<{ token: string; who: string }> {
  if (v.service_account_json?.trim()) {
    const sa = parseServiceAccount(v.service_account_json)
    return { token: await googleToken(sa, SHEETS_SCOPE, f), who: sa.client_email }
  }
  if (!v.client_id || !v.client_secret || !v.refresh_token) throw new Error('Add a service account key, or an OAuth client ID, secret and refresh token.')
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: v.client_id, client_secret: v.client_secret, refresh_token: v.refresh_token, grant_type: 'refresh_token' }),
  })
  const j = await res.json().catch(() => ({})) as { access_token?: string; error_description?: string; error?: string }
  if (!res.ok || !j.access_token) throw new Error(`Google refused the login: ${j.error_description ?? j.error ?? res.status}`)
  return { token: j.access_token, who: '' }
}

/** A spreadsheet id from a pasted link or the id itself. */
export function spreadsheetId(input: string): string | null {
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(input) ?? /^([A-Za-z0-9_-]{20,})$/.exec(input.trim())
  return m ? m[1] : null
}

/** A1 column letters for a 1-based column number. */
export function colLetter(n: number): string {
  let s = ''
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s
  return s
}

const q = (tab: string) => `'${tab.replace(/'/g, "''")}'`

export class Sheets {
  private token: string
  private f: Fetch
  private who: string
  constructor(token: string, f: Fetch, who = '') { this.token = token; this.f = f; this.who = who }
  private async call(path: string, init: RequestInit = {}) {
    const res = await this.f(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, { ...init, headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json', ...init.headers } })
    const j = await res.json().catch(() => ({})) as Record<string, any>
    if (!res.ok) throw new Error(res.status === 403 || res.status === 404 ? `Google cannot open that sheet. Share it with ${this.who || 'the connected Google account'} as an Editor.` : `Google Sheets: ${j.error?.message ?? res.status}`)
    return j
  }
  async tabs(id: string): Promise<{ title: string; tabs: { title: string; rows: number }[] }> {
    const j = await this.call(`${id}?fields=properties.title,sheets.properties(title,gridProperties.rowCount)`)
    return { title: j.properties?.title ?? '', tabs: (j.sheets ?? []).map((s: any) => ({ title: s.properties.title, rows: s.properties.gridProperties?.rowCount ?? 0 })) }
  }
  async read(id: string, tab: string, fromRow = 1, toRow = 5000): Promise<string[][]> {
    const j = await this.call(`${id}/values/${encodeURIComponent(`${q(tab)}!A${fromRow}:ZZ${toRow}`)}?majorDimension=ROWS`)
    return ((j.values ?? []) as unknown[][]).map((r) => r.map((c) => (c == null ? '' : String(c))))
  }
  async write(id: string, data: { range: string; values: (string | number)[][] }[]) {
    if (!data.length) return
    await this.call(`${id}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) })
  }
  async replace(id: string, tab: string, values: (string | number)[][]) {
    await this.call(`${id}/values/${encodeURIComponent(q(tab))}:clear`, { method: 'POST', body: '{}' })
    await this.write(id, [{ range: `${q(tab)}!A1`, values }])
  }
  static range(tab: string, a1: string) { return `${q(tab)}!${a1}` }
}
