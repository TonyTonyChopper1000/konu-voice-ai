// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { conversionActions, googleTime, metaEvent, pullSpend, sendConversions, sha256, type Conversion } from '../supabase/functions/_shared/ads'

type Row = Record<string, any>
const NOW = Date.parse('2026-12-19T09:00:00Z')

function fakeDb(conversions: Conversion[], integrations: Record<string, Record<string, string>>, spend: Row[] = []) {
  const status: Record<number, Row> = {}
  const db = {
    from(table: string) {
      let ids: unknown[] | null = null
      let patch: Row | null = null
      let upsert: Row[] | null = null
      let integrationKind: string | null = null
      const q: any = {
        select: () => q, order: () => q, limit: () => q, maybeSingle: () => q,
        eq: (_k: string, v: string) => { integrationKind = v; return q },
        in: (_k: string, v: unknown[]) => { ids = v; return q },
        update: (p: Row) => { patch = p; return q },
        upsert: (r: Row[]) => { upsert = r; return q },
        // oxlint-disable-next-line unicorn/no-thenable -- it stands in for the awaitable query builder
        then: (ok: (v: unknown) => unknown) => {
          if (table === 'ad_conversions' && patch && ids) for (const id of ids as number[]) status[id] = { ...status[id], ...patch }
          if (table === 'ad_spend' && upsert) spend.push(...upsert)
          if (table === 'integrations') {
            const v = integrationKind ? integrations[integrationKind] : undefined
            return Promise.resolve(ok({ data: v ? { kind: integrationKind, config: v, secret_id: null } : null, error: null }))
          }
          return Promise.resolve(ok({ data: table === 'ad_spend' ? spend : [], error: null }))
        },
      }
      return q
    },
    rpc: async (fn: string) => (fn === 'conversions_to_send' ? { data: conversions, error: null } : { data: null, error: { message: fn } }),
  }
  return { db, status, spend }
}

const conv = (over: Partial<Conversion>): Conversion => ({ id: 1, platform: 'meta', event: 'VisitBooked', occurred_at: '2026-12-19T08:35:00Z', phone: '+919876543210', email: 'Ravi@Example.com ', attribution: {}, attempts: 0, ...over })
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

describe('conversion payloads', () => {
  it('hashes phone and email the way Meta matches them, and uses the Meta lead id', async () => {
    const e = await metaEvent(conv({ attribution: { lead_id: '120211234567' } }))
    expect(e).toMatchObject({ event_name: 'VisitBooked', action_source: 'system_generated', event_id: 'konu-1', event_time: Date.parse('2026-12-19T08:35:00Z') / 1000 })
    expect(e.user_data).toEqual({ ph: [await sha256('919876543210')], em: [await sha256('ravi@example.com')], lead_id: 120211234567 })
    expect(await sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
  it('writes Google times in India time with the offset, and reads the action map', () => {
    expect(googleTime('2026-12-19T08:35:00Z')).toBe('2026-12-19 14:05:00+05:30')
    expect(conversionActions('QualifiedLead=111, VisitBooked: 222\nBooked=444; junk')).toEqual({ QualifiedLead: '111', VisitBooked: '222', Booked: '444' })
  })
})

describe('sending conversions', () => {
  it('sends Meta events to the dataset and marks them sent', async () => {
    const d = fakeDb([conv({ id: 1 }), conv({ id: 2, event: 'QualifiedLead' })], { meta_ads: { ad_account_id: '1', access_token: 'tok', dataset_id: '555' } })
    const calls: { url: string; body: any }[] = []
    const f = (async (url: string, init?: RequestInit) => { calls.push({ url, body: JSON.parse(String(init?.body)) }); return reply(200, { events_received: 2 }) }) as unknown as typeof fetch
    expect(await sendConversions({ db: d.db, fetch: f, now: () => NOW })).toEqual({ sent: 2, failed: 0, skipped: 0, waiting: 0 })
    expect(calls[0].url).toBe('https://graph.facebook.com/v21.0/555/events?access_token=tok')
    expect(calls[0].body.data.map((e: Row) => e.event_name)).toEqual(['VisitBooked', 'QualifiedLead'])
    expect(d.status[1].status).toBe('sent')
  })
  it('waits without a dataset, skips what is too old, and retries a failure', async () => {
    const none = fakeDb([conv({})], { meta_ads: { ad_account_id: '1', access_token: 'tok' } })
    expect(await sendConversions({ db: none.db, fetch: fetch, now: () => NOW })).toMatchObject({ waiting: 1, sent: 0 })
    expect(none.status[1]).toBeUndefined()
    const d = fakeDb([conv({ id: 1, occurred_at: '2026-12-01T00:00:00Z' }), conv({ id: 2, attempts: 1 })], { meta_ads: { ad_account_id: '1', access_token: 'tok', dataset_id: '555' } })
    const f = (async () => reply(400, { error: { message: 'Invalid parameter' } })) as unknown as typeof fetch
    expect(await sendConversions({ db: d.db, fetch: f, now: () => NOW })).toMatchObject({ skipped: 1, failed: 1 })
    expect(d.status[1]).toMatchObject({ status: 'skipped' })
    expect(d.status[2]).toMatchObject({ status: 'pending', attempts: 2, error: 'Invalid parameter' })
  })
  it('uploads Google click conversions per milestone, and records the ones Google rejects', async () => {
    const d = fakeDb([
      conv({ id: 1, platform: 'google', event: 'QualifiedLead', attribution: { gclid: 'Cj0KCQ' } }),
      conv({ id: 2, platform: 'google', event: 'VisitBooked' }),
      conv({ id: 3, platform: 'google', event: 'Booked' }),
    ], { google_ads: { developer_token: 'dev', client_id: 'c', client_secret: 's', refresh_token: 'r', customer_id: '123-456-7890', conversion_actions: 'QualifiedLead=11, VisitBooked=22' } })
    let upload: any = null
    const f = (async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2')) return reply(200, { access_token: 'ya29' })
      upload = { url, headers: init?.headers, body: JSON.parse(String(init?.body)) }
      return reply(200, { partialFailureError: { details: [{ errors: [{ message: 'The click is too old', location: { fieldPathElements: [{ fieldName: 'conversions', index: 1 }] } }] }] } })
    }) as unknown as typeof fetch
    expect(await sendConversions({ db: d.db, fetch: f, now: () => NOW })).toEqual({ sent: 1, failed: 1, skipped: 1, waiting: 0 })
    expect(upload.url).toBe('https://googleads.googleapis.com/v18/customers/1234567890:uploadClickConversions')
    expect(upload.body.conversions[0]).toEqual({ conversionAction: 'customers/1234567890/conversionActions/11', conversionDateTime: '2026-12-19 14:05:00+05:30', gclid: 'Cj0KCQ', orderId: 'konu-1' })
    expect(upload.body.conversions[1].userIdentifiers[0].hashedPhoneNumber).toBe(await sha256('+919876543210'))
    expect(d.status[3]).toMatchObject({ status: 'skipped' })
    expect(d.status[2]).toMatchObject({ status: 'pending', error: 'The click is too old' })
  })
})

describe('spend', () => {
  it('pulls daily spend per campaign from both platforms, at most hourly', async () => {
    const d = fakeDb([], {
      meta_ads: { ad_account_id: '42', access_token: 'tok' },
      google_ads: { developer_token: 'dev', client_id: 'c', client_secret: 's', refresh_token: 'r', customer_id: '1234567890' },
    })
    const f = (async (url: string) => {
      if (url.includes('oauth2')) return reply(200, { access_token: 'ya29' })
      if (url.includes('/insights')) return reply(200, { data: [{ campaign_id: '2385001', campaign_name: 'Moonglade Dec', spend: '1520.50', date_start: '2026-12-18' }] })
      return reply(200, { results: [{ campaign: { id: '987', name: 'Search Kokapet' }, segments: { date: '2026-12-18' }, metrics: { costMicros: '2500000000' } }] })
    }) as unknown as typeof fetch
    expect(await pullSpend({ db: d.db, fetch: f, now: () => NOW })).toEqual({ rows: 2, errors: [] })
    expect(d.spend.map((r) => [r.platform, r.campaign_id, r.spend_inr])).toEqual([['meta', '2385001', 1520.5], ['google', '987', 2500]])
    expect(await pullSpend({ db: d.db, fetch: f, now: () => NOW + 60_000 })).toBeNull()
  })
})
