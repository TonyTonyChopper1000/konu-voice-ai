// The ad platforms, after the lead: conversions sent back (Meta Conversions API, Google Ads offline click conversions)
// so the platforms optimise for people who qualify, book and visit; and spend per campaign pulled in for cost per lead.
// Both run on the engine's tick with the keys from Vault. Nothing here ever blocks the dialler.
import type { Db } from './compile.ts'
import { loadIntegration } from './connect.ts'
import { googleToken } from './integrations.ts'

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>
export type AdsDeps = { db: Db & { rpc: Rpc }; fetch: typeof fetch; now?: () => number }

export const GRAPH = 'https://graph.facebook.com/v21.0'
export const GADS = 'https://googleads.googleapis.com/v18'
const DAY = 86_400_000

export type Conversion = { id: number; platform: 'meta' | 'google'; event: string; occurred_at: string; phone: string; email: string | null; attribution: Record<string, string>; attempts: number }
export type ConversionReport = { sent: number; failed: number; skipped: number; waiting: number }

export async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** One Meta CRM event. Matches on the Meta lead id when there is one, else the hashed phone and email. */
export async function metaEvent(c: Conversion) {
  const user: Record<string, unknown> = { ph: [await sha256(c.phone.replace(/\D/g, ''))] }
  if (c.email) user.em = [await sha256(c.email.trim().toLowerCase())]
  if (/^\d+$/.test(c.attribution.lead_id ?? '')) user.lead_id = Number(c.attribution.lead_id)
  return {
    event_name: c.event, event_time: Math.floor(Date.parse(c.occurred_at) / 1000), action_source: 'system_generated', event_id: `konu-${c.id}`,
    user_data: user, custom_data: { event_source: 'crm', lead_event_source: 'KONU Voice' },
  }
}

/** Google Ads wants the time with its offset: 2026-12-19 14:05:00+05:30. */
export function googleTime(ts: string): string {
  return new Date(Date.parse(ts) + 330 * 60_000).toISOString().slice(0, 19).replace('T', ' ') + '+05:30'
}

/** "QualifiedLead=111, VisitBooked=222" → {QualifiedLead: '111', VisitBooked: '222'} */
export function conversionActions(spec: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (spec ?? '').split(/[,\n;]/)) {
    const m = /^\s*(\w+)\s*[=:]\s*(\d+)\s*$/.exec(part)
    if (m) out[m[1]] = m[2]
  }
  return out
}

export async function googleConversion(c: Conversion, customer: string, action: string) {
  const ids: Record<string, string>[] = [{ hashedPhoneNumber: await sha256(c.phone) }]
  if (c.email) ids.push({ hashedEmail: await sha256(c.email.trim().toLowerCase()) })
  return {
    conversionAction: `customers/${customer}/conversionActions/${action}`, conversionDateTime: googleTime(c.occurred_at),
    ...(c.attribution.gclid ? { gclid: c.attribution.gclid } : { userIdentifiers: ids }), orderId: `konu-${c.id}`,
  }
}

const cut = (s: unknown) => String(s ?? '').slice(0, 300)
const digits = (s: string | undefined) => (s ?? '').replace(/\D/g, '')

async function mark(db: AdsDeps['db'], ids: number[], patch: Record<string, unknown>) {
  if (ids.length) await db.from('ad_conversions').update(patch).in('id', ids)
}
/** A failure is tried again on the next tick, up to five times. */
async function failed(db: AdsDeps['db'], rows: Conversion[], error: string) {
  for (const r of rows) await mark(db, [r.id], { status: r.attempts + 1 >= 5 ? 'failed' : 'pending', attempts: r.attempts + 1, error: cut(error) })
}

export async function sendConversions(deps: AdsDeps): Promise<ConversionReport> {
  const out: ConversionReport = { sent: 0, failed: 0, skipped: 0, waiting: 0 }
  const { data, error } = await deps.db.rpc('conversions_to_send', { p_limit: 200 })
  if (error || !data?.length) return out
  const rows = data as Conversion[]
  const now = deps.now?.() ?? Date.now()

  // ---- Meta
  const metaRows = rows.filter((r) => r.platform === 'meta')
  if (metaRows.length) {
    const meta = await loadIntegration(deps.db, 'meta_ads')
    const old = metaRows.filter((r) => now - Date.parse(r.occurred_at) > 7 * DAY)
    await mark(deps.db, old.map((r) => r.id), { status: 'skipped', error: 'Older than the 7 days Meta accepts' })
    out.skipped += old.length
    const fresh = metaRows.filter((r) => !old.includes(r))
    if (!meta || meta instanceof Error || !meta.access_token || !meta.dataset_id) out.waiting += fresh.length   // sent once the dataset is set
    else if (fresh.length) {
      const res = await deps.fetch(`${GRAPH}/${encodeURIComponent(meta.dataset_id)}/events?access_token=${encodeURIComponent(meta.access_token)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: await Promise.all(fresh.map(metaEvent)) }),
      }).catch((e) => e as Error)
      const body = res instanceof Error ? null : await res.json().catch(() => ({}))
      if (res instanceof Error || !res.ok) { await failed(deps.db, fresh, res instanceof Error ? res.message : body?.error?.message ?? `Meta ${res.status}`); out.failed += fresh.length }
      else { await mark(deps.db, fresh.map((r) => r.id), { status: 'sent', sent_at: new Date(now).toISOString(), error: null }); out.sent += fresh.length }
    }
  }

  // ---- Google
  const gRows = rows.filter((r) => r.platform === 'google')
  if (gRows.length) {
    const g = await loadIntegration(deps.db, 'google_ads')
    const customer = g && !(g instanceof Error) ? digits(g.customer_id) : ''
    const actions = g && !(g instanceof Error) ? conversionActions(g.conversion_actions) : {}
    if (!g || g instanceof Error || !customer || !Object.keys(actions).length) out.waiting += gRows.length
    else {
      const noAction = gRows.filter((r) => !actions[r.event])
      const old = gRows.filter((r) => actions[r.event] && now - Date.parse(r.occurred_at) > 90 * DAY)
      await mark(deps.db, noAction.map((r) => r.id), { status: 'skipped', error: 'No Google Ads conversion action set for this milestone' })
      await mark(deps.db, old.map((r) => r.id), { status: 'skipped', error: 'Older than the 90 days Google accepts' })
      out.skipped += noAction.length + old.length
      const send = gRows.filter((r) => !noAction.includes(r) && !old.includes(r))
      if (send.length) {
        const token = await googleToken(g, deps.fetch)
        if (typeof token !== 'string') { await failed(deps.db, send, token.detail); out.failed += send.length }
        else {
          const res = await deps.fetch(`${GADS}/customers/${customer}:uploadClickConversions`, {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'developer-token': g.developer_token, 'content-type': 'application/json', ...(g.login_customer_id ? { 'login-customer-id': digits(g.login_customer_id) } : {}) },
            body: JSON.stringify({ conversions: await Promise.all(send.map((r) => googleConversion(r, customer, actions[r.event]))), partialFailure: true }),
          }).catch((e) => e as Error)
          const body = res instanceof Error ? null : await res.json().catch(() => ({}))
          if (res instanceof Error || !res.ok) { await failed(deps.db, send, res instanceof Error ? res.message : body?.error?.message ?? `Google Ads ${res.status}`); out.failed += send.length }
          else {
            // partial failure: the rows Google names failed; the rest went through
            const bad = new Map<number, string>()
            for (const d of body?.partialFailureError?.details ?? []) for (const e of d.errors ?? []) {
              const i = (e.location?.fieldPathElements ?? []).find((f: { fieldName?: string; index?: number }) => f.fieldName === 'conversions')?.index
              if (typeof i === 'number') bad.set(i, e.message ?? 'Rejected')
            }
            const ok = send.filter((_, i) => !bad.has(i))
            await mark(deps.db, ok.map((r) => r.id), { status: 'sent', sent_at: new Date(now).toISOString(), error: null })
            for (const [i, why] of bad) await failed(deps.db, [send[i]], why)
            out.sent += ok.length; out.failed += bad.size
          }
        }
      }
    }
  }
  return out
}

export type SpendRow = { platform: 'meta' | 'google'; campaign_id: string; day: string; campaign_name: string | null; spend_inr: number }

async function metaSpend(v: Record<string, string>, f: typeof fetch): Promise<SpendRow[]> {
  const act = v.ad_account_id.startsWith('act_') ? v.ad_account_id : `act_${v.ad_account_id}`
  let url: string | null = `${GRAPH}/${encodeURIComponent(act)}/insights?level=campaign&fields=campaign_id,campaign_name,spend&time_increment=1&date_preset=last_30d&limit=500&access_token=${encodeURIComponent(v.access_token)}`
  const out: SpendRow[] = []
  for (let page = 0; url && page < 20; page++) {
    const res = await f(url)
    const b = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(`Meta spend: ${b?.error?.message ?? res.status}`)
    for (const r of b.data ?? []) out.push({ platform: 'meta', campaign_id: String(r.campaign_id), day: r.date_start, campaign_name: r.campaign_name ?? null, spend_inr: Number(r.spend) || 0 })
    url = b.paging?.next ?? null
  }
  return out
}

async function googleSpend(v: Record<string, string>, f: typeof fetch): Promise<SpendRow[]> {
  const customer = digits(v.customer_id)
  const token = await googleToken(v, f)
  if (typeof token !== 'string') throw new Error(`Google Ads spend: ${token.detail}`)
  const out: SpendRow[] = []
  let pageToken: string | undefined
  for (let page = 0; page < 20; page++) {
    const res = await f(`${GADS}/customers/${customer}/googleAds:search`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'developer-token': v.developer_token, 'content-type': 'application/json', ...(v.login_customer_id ? { 'login-customer-id': digits(v.login_customer_id) } : {}) },
      body: JSON.stringify({ query: 'SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros FROM campaign WHERE segments.date DURING LAST_30_DAYS AND metrics.cost_micros > 0', ...(pageToken ? { pageToken } : {}) }),
    })
    const b = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(`Google Ads spend: ${b?.error?.message ?? res.status}`)
    for (const r of b.results ?? []) out.push({ platform: 'google', campaign_id: String(r.campaign?.id), day: r.segments?.date, campaign_name: r.campaign?.name ?? null, spend_inr: Math.round(Number(r.metrics?.costMicros ?? 0) / 10_000) / 100 })
    pageToken = b.nextPageToken
    if (!pageToken) break
  }
  return out
}

/** Last 30 days of spend per campaign from both platforms, at most once an hour. */
export async function pullSpend(deps: AdsDeps, force = false): Promise<{ rows: number; errors: string[] } | null> {
  const now = deps.now?.() ?? Date.now()
  if (!force) {
    const { data } = await deps.db.from('ad_spend').select('updated_at').order('updated_at', { ascending: false }).limit(1)
    if (data?.[0] && now - Date.parse(data[0].updated_at) < 3_600_000) return null
  }
  const errors: string[] = []
  const rows: SpendRow[] = []
  const meta = await loadIntegration(deps.db, 'meta_ads')
  if (meta && !(meta instanceof Error) && meta.ad_account_id && meta.access_token) rows.push(...await metaSpend(meta, deps.fetch).catch((e) => { errors.push(cut(e.message)); return [] }))
  const g = await loadIntegration(deps.db, 'google_ads')
  if (g && !(g instanceof Error) && g.customer_id && g.developer_token) rows.push(...await googleSpend(g, deps.fetch).catch((e) => { errors.push(cut(e.message)); return [] }))
  const stamp = new Date(now).toISOString()
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await deps.db.from('ad_spend').upsert(rows.slice(i, i + 500).map((r) => ({ ...r, updated_at: stamp })), { onConflict: 'platform,campaign_id,day' })
    if (error) errors.push(cut(error.message))
  }
  return { rows: rows.length, errors }
}

/** The tick's ad work: conversions every time, spend hourly. Never throws. */
export async function runAds(deps: AdsDeps) {
  const conversions = await sendConversions(deps).catch((e) => ({ error: cut(e?.message ?? e) }))
  const spend = await pullSpend(deps).catch((e) => ({ error: cut(e?.message ?? e) }))
  return { conversions, ...(spend ? { spend } : {}) }
}
