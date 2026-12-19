// Every tool KONU can connect, what each one needs, and how to check it really works.
// Shared by the console (the form fields) and the integrations edge function (the check,
// which runs on the server with the keys from Vault; the browser never holds them after saving).

export type FieldDef = { key: string; label: string; secret?: boolean; placeholder?: string; hint?: string; optional?: boolean }
export type CheckResult = { ok: boolean | null; detail: string }
type Fetch = typeof fetch
type Check = (v: Record<string, string>, f: Fetch) => Promise<CheckResult>
export type IntegrationDef = {
  kind: string; name: string; category: 'Ads and social' | 'Messaging and email' | 'Calendar and meetings' | 'CRM' | 'Calling and voice' | 'AI and automation'
  blurb: string; auth: 'api_key' | 'oauth' | 'webhook'; fields: FieldDef[]; how: string; check?: Check; manage?: string
}

import { sheetsAuth, Sheets, spreadsheetId } from './google.ts'

const GRAPH = 'https://graph.facebook.com/v21.0'
const enc = encodeURIComponent

async function json(res: Response): Promise<any> {
  const text = await res.text()
  try { return text ? JSON.parse(text) : {} } catch { return { message: text.slice(0, 200) } }
}
const fail = (body: any, res: Response): CheckResult =>
  ({ ok: false, detail: String(body?.error?.message ?? body?.error_description ?? body?.message ?? body?.error ?? `${res.status} ${res.statusText}`).slice(0, 300) })

/** Google: swaps the refresh token for an access token. */
export async function googleToken(v: Record<string, string>, f: Fetch): Promise<string | CheckResult> {
  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: v.client_id, client_secret: v.client_secret, refresh_token: v.refresh_token, grant_type: 'refresh_token' }),
  })
  const b = await json(res)
  return res.ok && b.access_token ? b.access_token : fail(b, res)
}

/** Microsoft 365: an app-only token for Graph (client credentials). */
async function msToken(v: Record<string, string>, f: Fetch): Promise<string | CheckResult> {
  const res = await f(`https://login.microsoftonline.com/${enc(v.tenant_id)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: v.client_id, client_secret: v.client_secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  })
  const b = await json(res)
  return res.ok && b.access_token ? b.access_token : fail(b, res)
}

const basic = (u: string, p: string) => `Basic ${btoa(`${u}:${p}`)}`
const GOOGLE_OAUTH: FieldDef[] = [
  { key: 'client_id', label: 'OAuth client ID', placeholder: '…apps.googleusercontent.com' },
  { key: 'client_secret', label: 'OAuth client secret', secret: true },
  { key: 'refresh_token', label: 'Refresh token', secret: true, hint: 'From the OAuth Playground or your consent flow, with the scopes below.' },
]
const MS_APP: FieldDef[] = [
  { key: 'tenant_id', label: 'Directory (tenant) ID' },
  { key: 'client_id', label: 'Application (client) ID' },
  { key: 'client_secret', label: 'Client secret', secret: true },
]

export const INTEGRATIONS: IntegrationDef[] = [
  // ---------------------------------------------------------------- ads and social
  {
    kind: 'meta_ads', name: 'Meta Ads', category: 'Ads and social', auth: 'api_key',
    blurb: 'Facebook and Instagram ad accounts: lead form results, spend per campaign, and qualified leads, visits and bookings sent back as conversions.',
    fields: [
      { key: 'ad_account_id', label: 'Ad account ID', placeholder: 'act_1234567890' },
      { key: 'access_token', label: 'System user access token', secret: true, hint: 'Business Settings → System users, with ads_read, leads_retrieval and ads_management (for conversions).' },
      { key: 'dataset_id', label: 'Dataset (pixel) ID for conversions', optional: true, placeholder: '1234567890', hint: 'Events Manager → your CRM dataset. Qualified leads, booked visits, visits and bookings are sent to it.' },
    ],
    how: 'Reads the ad account name.',
    check: async (v, f) => {
      const id = v.ad_account_id.startsWith('act_') ? v.ad_account_id : `act_${v.ad_account_id}`
      const res = await f(`${GRAPH}/${enc(id)}?fields=name,account_status&access_token=${enc(v.access_token)}`)
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Ad account "${b.name}"${b.account_status === 1 ? '' : ' (not active)'}` } : fail(b, res)
    },
  },
  {
    kind: 'facebook_page', name: 'Facebook Page', category: 'Ads and social', auth: 'api_key',
    blurb: 'The KONU page: lead ads on the page, and posting project updates.',
    fields: [{ key: 'page_id', label: 'Page ID' }, { key: 'page_access_token', label: 'Page access token', secret: true }],
    how: 'Reads the page name.',
    check: async (v, f) => {
      const res = await f(`${GRAPH}/${enc(v.page_id)}?fields=name,followers_count&access_token=${enc(v.page_access_token)}`)
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Page "${b.name}"${b.followers_count ? `, ${b.followers_count} followers` : ''}` } : fail(b, res)
    },
  },
  {
    kind: 'instagram', name: 'Instagram', category: 'Ads and social', auth: 'api_key',
    blurb: 'The Instagram business account linked to the page: posts and DMs.',
    fields: [{ key: 'ig_user_id', label: 'Instagram business account ID' }, { key: 'access_token', label: 'Access token', secret: true }],
    how: 'Reads the account username.',
    check: async (v, f) => {
      const res = await f(`${GRAPH}/${enc(v.ig_user_id)}?fields=username,followers_count&access_token=${enc(v.access_token)}`)
      const b = await json(res)
      return res.ok ? { ok: true, detail: `@${b.username}${b.followers_count ? `, ${b.followers_count} followers` : ''}` } : fail(b, res)
    },
  },
  {
    kind: 'google_ads', name: 'Google Ads', category: 'Ads and social', auth: 'oauth',
    blurb: 'Lead form extensions, spend per campaign, and qualified leads, visits and bookings sent back as offline conversions.',
    fields: [
      { key: 'developer_token', label: 'Developer token', secret: true }, ...GOOGLE_OAUTH,
      { key: 'login_customer_id', label: 'Manager account ID', optional: true, placeholder: '1234567890' },
      { key: 'customer_id', label: 'Ads account ID (for spend and conversions)', optional: true, placeholder: '1234567890' },
      { key: 'conversion_actions', label: 'Conversion action IDs', optional: true, placeholder: 'QualifiedLead=111, VisitBooked=222, VisitAttended=333, Booked=444', hint: 'Tools → Conversions: one "Import → CRM / clicks" action per milestone. Leave a milestone out to not send it.' },
    ],
    how: 'Lists the accounts the login can reach (scope: adwords).',
    check: async (v, f) => {
      const token = await googleToken(v, f)
      if (typeof token !== 'string') return token
      const res = await f('https://googleads.googleapis.com/v18/customers:listAccessibleCustomers', {
        headers: { authorization: `Bearer ${token}`, 'developer-token': v.developer_token, ...(v.login_customer_id ? { 'login-customer-id': v.login_customer_id.replace(/\D/g, '') } : {}) },
      })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `${(b.resourceNames ?? []).length} Google Ads account(s) reachable` } : fail(b, res)
    },
  },
  {
    kind: 'youtube', name: 'YouTube', category: 'Ads and social', auth: 'api_key',
    blurb: 'The KONU channel: project walkthrough videos to share with leads.',
    fields: [{ key: 'channel_id', label: 'Channel ID', placeholder: 'UC…' }, { key: 'api_key', label: 'API key', secret: true, hint: 'Google Cloud → Credentials, with the YouTube Data API on.' }],
    how: 'Reads the channel title.',
    check: async (v, f) => {
      const res = await f(`https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${enc(v.channel_id)}&key=${enc(v.api_key)}`)
      const b = await json(res)
      if (!res.ok) return fail(b, res)
      const c = (b.items ?? [])[0]
      return c ? { ok: true, detail: `Channel "${c.snippet.title}", ${c.statistics?.videoCount ?? '?'} videos` } : { ok: false, detail: 'The key works but no channel has that ID.' }
    },
  },
  {
    kind: 'linkedin', name: 'LinkedIn', category: 'Ads and social', auth: 'oauth',
    blurb: 'The company page: posts for channel partners and NRI buyers.',
    fields: [{ key: 'access_token', label: 'Access token', secret: true, hint: 'With openid, profile and w_organization_social.' }, { key: 'organization_id', label: 'Organization ID', optional: true }],
    how: 'Reads who the token belongs to.',
    check: async (v, f) => {
      const res = await f('https://api.linkedin.com/v2/userinfo', { headers: { authorization: `Bearer ${v.access_token}` } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Signed in as ${b.name ?? b.email ?? 'LinkedIn member'}` } : fail(b, res)
    },
  },
  // ---------------------------------------------------------------- messaging and email
  {
    kind: 'whatsapp', name: 'WhatsApp Business', category: 'Messaging and email', auth: 'api_key',
    blurb: 'Pre-call messages, brochures, visit reminders and replies.',
    fields: [{ key: 'phone_number_id', label: 'Phone number ID' }, { key: 'access_token', label: 'Permanent access token', secret: true }, { key: 'business_account_id', label: 'WhatsApp business account ID', optional: true }],
    how: 'Reads the number and its verified name.',
    check: async (v, f) => {
      const res = await f(`${GRAPH}/${enc(v.phone_number_id)}?fields=display_phone_number,verified_name,quality_rating&access_token=${enc(v.access_token)}`)
      const b = await json(res)
      return res.ok ? { ok: true, detail: `${b.display_phone_number} (${b.verified_name})${b.quality_rating ? `, quality ${b.quality_rating}` : ''}` } : fail(b, res)
    },
  },
  {
    kind: 'gmail', name: 'Gmail', category: 'Messaging and email', auth: 'oauth',
    blurb: 'Send brochures and follow-ups from the KONU mailbox; read portal lead emails.',
    fields: GOOGLE_OAUTH, how: 'Reads the mailbox address (scope: gmail.modify or gmail.send).',
    check: async (v, f) => {
      const token = await googleToken(v, f)
      if (typeof token !== 'string') return token
      const res = await f('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: { authorization: `Bearer ${token}` } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Mailbox ${b.emailAddress}` } : fail(b, res)
    },
  },
  {
    kind: 'outlook', name: 'Outlook', category: 'Messaging and email', auth: 'oauth',
    blurb: 'Microsoft 365 mail and calendar for the sales team.',
    fields: [...MS_APP, { key: 'mailbox', label: 'Mailbox', placeholder: 'sales@konu.in' }],
    how: 'Reads the mailbox user (application permission User.Read.All, plus Mail.Send and Calendars.ReadWrite to use it).',
    check: async (v, f) => {
      const token = await msToken(v, f)
      if (typeof token !== 'string') return token
      const res = await f(`https://graph.microsoft.com/v1.0/users/${enc(v.mailbox)}?$select=displayName,mail`, { headers: { authorization: `Bearer ${token}` } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `${b.displayName} <${b.mail}>` } : fail(b, res)
    },
  },
  {
    kind: 'slack', name: 'Slack', category: 'Messaging and email', auth: 'webhook',
    blurb: 'Hot leads and booked visits posted to a sales channel.',
    fields: [{ key: 'webhook_url', label: 'Incoming webhook URL', secret: true, placeholder: 'https://hooks.slack.com/services/…' }],
    how: 'Posts a test message to the channel.',
    check: async (v, f) => {
      if (!v.webhook_url.startsWith('https://hooks.slack.com/')) return { ok: false, detail: 'That is not a Slack incoming webhook URL.' }
      const res = await f(v.webhook_url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'KONU Voice is connected. Hot leads and booked visits will appear here.' }) })
      return res.ok ? { ok: true, detail: 'Test message posted' } : { ok: false, detail: `${res.status} ${(await res.text()).slice(0, 120)}` }
    },
  },
  // ---------------------------------------------------------------- calendar and meetings
  {
    kind: 'google_sheets', name: 'Google Sheets', category: 'CRM', auth: 'api_key',
    blurb: 'Read leads and calling lists straight from a sheet, call new rows as they arrive, and write each result back.',
    fields: [
      { key: 'service_account_json', label: 'Service account key (JSON)', secret: true, optional: true, placeholder: '{"type": "service_account", …}', hint: 'Google Cloud → IAM → Service accounts → Keys → Add key → JSON, with the Google Sheets API on. Paste the whole file. Then share each sheet with its client_email.' },
      { key: 'client_id', label: 'Or: OAuth client ID', optional: true, placeholder: '…apps.googleusercontent.com' },
      { key: 'client_secret', label: 'OAuth client secret', secret: true, optional: true },
      { key: 'refresh_token', label: 'Refresh token', secret: true, optional: true, hint: 'Scope: spreadsheets.' },
      { key: 'test_sheet', label: 'A sheet to test with', optional: true, placeholder: 'https://docs.google.com/spreadsheets/d/…' },
    ],
    how: 'Signs in to Google, and opens the test sheet when one is given.',
    check: async (v, f) => {
      try {
        const { token, who } = await sheetsAuth(v, f)
        const id = v.test_sheet ? spreadsheetId(v.test_sheet) : null
        if (!id) return { ok: true, detail: who ? `Signed in. Share sheets with ${who} as an Editor.` : 'Signed in to Google.' }
        const t = await new Sheets(token, f, who).tabs(id)
        return { ok: true, detail: `Opened "${t.title}" (${t.tabs.length} tab${t.tabs.length === 1 ? '' : 's'})${who ? `. Shared with ${who}.` : ''}` }
      } catch (e) { return { ok: false, detail: e instanceof Error ? e.message : String(e) } }
    },
  },
  {
    kind: 'google_calendar', name: 'Google Calendar', category: 'Calendar and meetings', auth: 'oauth',
    blurb: 'Site-visit slots and bookings on the reps\' calendars.',
    fields: GOOGLE_OAUTH, how: 'Lists the calendars the login can see (scope: calendar).',
    check: async (v, f) => {
      const token = await googleToken(v, f)
      if (typeof token !== 'string') return token
      const res = await f('https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=50', { headers: { authorization: `Bearer ${token}` } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `${(b.items ?? []).length} calendar(s) visible` } : fail(b, res)
    },
  },
  {
    kind: 'teams', name: 'Microsoft Teams', category: 'Calendar and meetings', auth: 'oauth',
    blurb: 'Online meetings for NRI buyers who cannot visit, and alerts to a sales team channel.',
    fields: MS_APP, how: 'Reads your organisation name (application permission Organization.Read.All).',
    check: async (v, f) => {
      const token = await msToken(v, f)
      if (typeof token !== 'string') return token
      const res = await f('https://graph.microsoft.com/v1.0/organization?$select=displayName', { headers: { authorization: `Bearer ${token}` } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Organisation "${(b.value ?? [])[0]?.displayName ?? '?'}"` } : fail(b, res)
    },
  },
  // ---------------------------------------------------------------- CRM
  {
    kind: 'zoho_crm', name: 'Zoho CRM', category: 'CRM', auth: 'oauth',
    blurb: 'Leads and call outcomes kept in step with Zoho, matched on phone number.',
    fields: [{ key: 'data_center', label: 'Data centre', placeholder: 'in', hint: 'in for India (zoho.in), com for global.' }, { key: 'client_id', label: 'Client ID' }, { key: 'client_secret', label: 'Client secret', secret: true }, { key: 'refresh_token', label: 'Refresh token', secret: true }],
    how: 'Reads the organisation name.',
    check: async (v, f) => {
      const dc = (v.data_center || 'in').replace(/[^a-z.]/g, '')
      const t = await f(`https://accounts.zoho.${dc}/oauth/v2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: v.client_id, client_secret: v.client_secret, refresh_token: v.refresh_token, grant_type: 'refresh_token' }) })
      const tb = await json(t)
      if (!t.ok || !tb.access_token) return fail(tb, t)
      const res = await f(`https://www.zohoapis.${dc}/crm/v6/org`, { headers: { authorization: `Zoho-oauthtoken ${tb.access_token}` } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Organisation "${(b.org ?? [])[0]?.company_name ?? '?'}"` } : fail(b, res)
    },
  },
  // ---------------------------------------------------------------- calling and voice
  {
    kind: 'exotel', name: 'Exotel', category: 'Calling and voice', auth: 'api_key',
    blurb: 'Indian numbers and calls, used by the voice service.',
    fields: [{ key: 'account_sid', label: 'Account SID' }, { key: 'api_key', label: 'API key' }, { key: 'api_token', label: 'API token', secret: true }, { key: 'subdomain', label: 'API host', placeholder: 'api.exotel.com', hint: 'api.exotel.com (Singapore) or api.in.exotel.com (Mumbai).' }],
    how: 'Reads the account.',
    check: async (v, f) => {
      const host = (v.subdomain || 'api.exotel.com').replace(/^https?:\/\//, '').replace(/[^a-z0-9.-]/gi, '')
      const res = await f(`https://${host}/v1/Accounts/${enc(v.account_sid)}.json`, { headers: { authorization: basic(v.api_key, v.api_token) } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Account ${b?.Account?.FriendlyName ?? v.account_sid}${b?.Account?.Status ? ` (${b.Account.Status})` : ''}` } : fail(b?.RestException ?? b, res)
    },
  },
  {
    kind: 'twilio', name: 'Twilio', category: 'Calling and voice', auth: 'api_key',
    blurb: 'Numbers and calls, if the voice service uses Twilio.',
    fields: [{ key: 'account_sid', label: 'Account SID', placeholder: 'AC…' }, { key: 'auth_token', label: 'Auth token', secret: true }],
    how: 'Reads the account.',
    check: async (v, f) => {
      const res = await f(`https://api.twilio.com/2010-04-01/Accounts/${enc(v.account_sid)}.json`, { headers: { authorization: basic(v.account_sid, v.auth_token) } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Account "${b.friendly_name}" (${b.status})` } : fail(b, res)
    },
  },
  {
    kind: 'voice_service', name: 'KONU voice service', category: 'Calling and voice', auth: 'api_key',
    blurb: 'The server that speaks on the phone: it places and answers calls for the agents.',
    fields: [
      { key: 'url', label: 'Address', placeholder: 'https://voice.konu.in', hint: 'The address of the voice server.' },
      { key: 'api_key', label: 'Voice service key', secret: true, hint: 'VOICE_API_KEY on the voice server.' },
    ],
    how: 'Asks the service whether it is up and how many lines are in use.',
    check: async (v, f) => {
      const base = String(v.url ?? '').replace(/\/+$/, '')
      if (!base.startsWith('https://')) return { ok: false, detail: 'The address must start with https://' }
      const res = await f(`${base}/health`, { headers: { 'x-konu-voice-key': v.api_key } })
      const b = await json(res)
      if (!res.ok || b.ok !== true) return fail(b, res)
      if (!b.lines) return { ok: false, detail: 'The service answered, but did not accept the key.' }
      return { ok: true, detail: `Up · ${b.telephony} · ${b.lines.busy} of ${b.lines.max} lines in use${b.recording ? ' · recording on' : ''}` }
    },
  },
  {
    kind: 'plivo', name: 'Plivo', category: 'Calling and voice', auth: 'api_key',
    blurb: 'Numbers and calls, if the voice service uses Plivo.',
    fields: [{ key: 'auth_id', label: 'Auth ID' }, { key: 'auth_token', label: 'Auth token', secret: true }],
    how: 'Reads the account.',
    check: async (v, f) => {
      const res = await f(`https://api.plivo.com/v1/Account/${enc(v.auth_id)}/`, { headers: { authorization: basic(v.auth_id, v.auth_token) } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Account "${b.name ?? v.auth_id}", balance ${b.cash_credits ?? '?'}` } : fail(b, res)
    },
  },
  {
    kind: 'sarvam', name: 'Sarvam AI', category: 'Calling and voice', auth: 'api_key',
    blurb: 'Telugu and Hindi voices for the agents.',
    fields: [{ key: 'api_key', label: 'API subscription key', secret: true }],
    how: 'Sarvam has no read-only check, so the key is saved and tested on the first call.',
  },
  // ---------------------------------------------------------------- AI and automation
  {
    kind: 'anthropic', name: 'Anthropic AI', category: 'AI and automation', auth: 'api_key',
    blurb: 'Writes call summaries and reads WhatsApp replies for the agents.',
    fields: [{ key: 'api_key', label: 'API key', secret: true, placeholder: 'sk-ant-…' }],
    how: 'Lists the models the key can use.',
    check: async (v, f) => {
      const res = await f('https://api.anthropic.com/v1/models?limit=5', { headers: { 'x-api-key': v.api_key, 'anthropic-version': '2023-06-01' } })
      const b = await json(res)
      return res.ok ? { ok: true, detail: `Key works (${(b.data ?? []).length}+ models)` } : fail(b, res)
    },
  },
  {
    kind: 'n8n', name: 'Calling engine', category: 'AI and automation', auth: 'webhook', fields: [],
    blurb: 'Places and answers the calls. Set up in Settings → Advanced.', how: 'Settings → Advanced → Check connection.', manage: '/settings#advanced',
  },
]

export const integrationDef = (kind: string) => INTEGRATIONS.find((i) => i.kind === kind)

/** Checks one integration with its keys. Never throws; times out after 12 seconds. */
export async function checkIntegration(kind: string, values: Record<string, string>, f: Fetch): Promise<CheckResult> {
  const def = integrationDef(kind)
  if (!def) return { ok: false, detail: 'Unknown integration' }
  const missing = def.fields.filter((x) => !x.optional && !values[x.key]?.trim()).map((x) => x.label)
  if (missing.length) return { ok: false, detail: `Missing: ${missing.join(', ')}` }
  if (!def.check) return { ok: null, detail: def.how }
  const timed: Fetch = (input, init) => f(input, { ...init, signal: AbortSignal.timeout(12_000) })
  try {
    return await def.check(values, timed)
  } catch (e) {
    return { ok: false, detail: `Could not reach the service: ${(e as Error).message}`.slice(0, 300) }
  }
}
