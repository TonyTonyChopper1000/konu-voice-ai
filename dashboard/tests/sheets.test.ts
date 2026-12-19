// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { colLetter, parseServiceAccount, serviceJwt, spreadsheetId } from '../supabase/functions/_shared/google'
import { checkIntegration } from '../supabase/functions/_shared/integrations'
import { exportGrid, handleSheets, ist, resultCells, rowsToTake, runSheetSyncs, type SheetSync } from '../supabase/functions/_shared/sheets'

type Row = Record<string, any>
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'

async function serviceAccount() {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')
  const pem = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`
  return { json: JSON.stringify({ type: 'service_account', client_email: 'konu-sync@konu.iam.gserviceaccount.com', private_key: pem }), pub: pair.publicKey }
}

/** A Google that knows one spreadsheet: a token endpoint and the few Sheets calls the sync makes. */
function fakeGoogle(tabs: Record<string, string[][]>, opts: { shared?: boolean } = {}) {
  const writes: { range: string; values: string[][] }[] = []
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  const parse = (a1: string) => {
    const m = /^'((?:[^']|'')+)'(?:!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?)?$/.exec(a1)!
    return { tab: m[1].replace(/''/g, "'"), from: m[3] ? Number(m[3]) : 1, to: m[5] ? Number(m[5]) : Infinity, col: m[2] }
  }
  const f = (async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://oauth2.googleapis.com/token')) return reply(200, { access_token: 'ya29.test' })
    if (opts.shared === false) return reply(403, { error: { message: 'The caller does not have permission' } })
    const u = new URL(url)
    const path = decodeURIComponent(u.pathname.replace('/v4/spreadsheets/', ''))
    if (path === ID) return reply(200, { properties: { title: 'Site visits' }, sheets: Object.keys(tabs).map((t) => ({ properties: { title: t, gridProperties: { rowCount: 1000 } } })) })
    if (path.startsWith(`${ID}/values/`) && path.endsWith(':clear')) { const { tab } = parse(path.slice(ID.length + 8, -6)); tabs[tab] = []; return reply(200, {}) }
    if (path === `${ID}/values:batchUpdate`) {
      for (const d of JSON.parse(String(init!.body)).data) {
        writes.push(d)
        const { tab, from, col } = parse(d.range)
        const c0 = [...col].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
        d.values.forEach((vals: string[], i: number) => { const r = (tabs[tab][from - 1 + i] ??= []); vals.forEach((v, j) => { r[c0 + j] = v }) })
      }
      return reply(200, {})
    }
    if (path.startsWith(`${ID}/values/`)) {
      const { tab, from, to } = parse(path.slice(ID.length + 8))
      if (!tabs[tab]) return reply(400, { error: { message: 'Unable to parse range' } })
      const values = tabs[tab].slice(from - 1, to === Infinity ? undefined : to)
      while (values.length && !values[values.length - 1].some((c) => c)) values.pop()
      return reply(200, { values })
    }
    return reply(404, {})
  }) as unknown as typeof fetch
  return { f, writes, tabs }
}

/** Just enough of the database for the sync: the tables it reads and writes, and the functions it calls. */
function fakeDb(sa: string, syncs: Row[], leadResults: Row[] = []) {
  const tables: Record<string, Row[]> = { sheet_syncs: syncs, sheet_rows: [], sheet_lead_results: leadResults, integrations: [{ kind: 'google_sheets', config: {}, secret_id: 's' }] }
  const events: Row[] = []
  const db = {
    from(table: string) {
      let rows = tables[table] ?? []
      let op: { kind: 'update' | 'upsert'; v: any } | null = null
      let single = false
      const q: any = {
        select: () => q, order: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q },
        eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q },
        in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return q },
        gt: (k: string, v: string) => { rows = rows.filter((r) => r[k] > v); return q },
        update: (v: Row) => { op = { kind: 'update', v }; return q },
        upsert: (v: Row[]) => { op = { kind: 'upsert', v }; return q },
        maybeSingle: () => { single = true; return q },
        // oxlint-disable-next-line unicorn/no-thenable -- it stands in for the awaitable query builder
        then: (ok: (v: unknown) => unknown) => {
          if (op?.kind === 'update') for (const r of rows) Object.assign(r, op.v)
          if (op?.kind === 'upsert') for (const v of op.v) {
            const old = tables[table].find((r) => r.sync_id === v.sync_id && r.row_no === v.row_no)
            if (old) Object.assign(old, v)
            else tables[table].push({ written_at: null, ...v })
          }
          return Promise.resolve(ok({ data: single ? rows[0] ?? null : rows, error: null }))
        },
      }
      return q
    },
    async rpc(fn: string, args: Row = {}) {
      if (fn === 'get_integration_secret') return { data: JSON.stringify({ service_account_json: sa }), error: null }
      if (fn === 'apply_call_event') {
        const p = args.p
        events.push(p)
        if (!/^\+?\d{10,13}$/.test(String(p.phone).replace(/\s/g, ''))) return { data: null, error: { message: 'lead.created needs a valid phone' } }
        const lead = { lead_id: `lead-${events.length}`, stage: 'new', outcome: null, summary: '', next_action: '', next_action_at: null, last_contacted_at: null, changed_at: '2026-12-19T00:00:00Z' }
        leadResults.push(lead)
        return { data: { ok: true, lead_id: lead.lead_id }, error: null }
      }
      if (fn === 'sheet_rows_to_write') {
        const data = tables.sheet_rows.filter((r) => r.sync_id === args.p_sync).flatMap((r) => {
          const v = leadResults.find((l) => l.lead_id === r.lead_id)
          if (r.written_at && !(v && v.changed_at > r.written_at)) return []
          return [{ row_no: r.row_no, problem: r.problem ?? null, ...v }]
        })
        return { data, error: null }
      }
      return { data: null, error: { message: `no ${fn}` } }
    },
  }
  return { db, tables, events, leadResults }
}

const leadsSync = (over: Partial<SheetSync> = {}): Row => ({
  id: 'sync-1', title: 'Site visit sign-ups', spreadsheet_id: ID, tab: 'Form responses 1', mode: 'leads_in', enabled: true,
  phone_col: 3, name_col: 2, email_col: null, project_col: 4, header_row: 1, last_row: 1, call_new: true, write_back: true, result_col: null,
  project_id: null, last_write_at: null, rows_in: 0, ...over,
})

describe('google helpers', () => {
  it('finds the spreadsheet id in a link or on its own', () => {
    expect(spreadsheetId(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`)).toBe(ID)
    expect(spreadsheetId(ID)).toBe(ID)
    expect(spreadsheetId('https://example.com/not-a-sheet')).toBeNull()
  })
  it('names columns like a sheet does', () => {
    expect([1, 26, 27, 52, 53, 702, 703].map(colLetter)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA'])
  })
  it('signs a service-account assertion Google can verify', async () => {
    const { json, pub } = await serviceAccount()
    const jwt = await serviceJwt(parseServiceAccount(json), 'https://www.googleapis.com/auth/spreadsheets', 1_800_000_000)
    const [h, c, sig] = jwt.split('.')
    const claims = JSON.parse(Buffer.from(c, 'base64url').toString())
    expect(claims).toMatchObject({ iss: 'konu-sync@konu.iam.gserviceaccount.com', aud: 'https://oauth2.googleapis.com/token', iat: 1_800_000_000, exp: 1_800_003_600 })
    expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pub, Buffer.from(sig, 'base64url'), new TextEncoder().encode(`${h}.${c}`))).toBe(true)
  })
  it('explains a key that is not a service account key', () => {
    expect(() => parseServiceAccount('{"client_email": "x"}')).toThrow(/client_email and private_key/)
    expect(() => parseServiceAccount('not json')).toThrow(/not valid JSON/)
  })
  it('the integration check names the account to share sheets with', async () => {
    const { json } = await serviceAccount()
    const g = fakeGoogle({ Sheet1: [['Name']] })
    expect(await checkIntegration('google_sheets', { service_account_json: json }, g.f)).toEqual({ ok: true, detail: 'Signed in. Share sheets with konu-sync@konu.iam.gserviceaccount.com as an Editor.' })
    expect((await checkIntegration('google_sheets', { service_account_json: json, test_sheet: `https://docs.google.com/spreadsheets/d/${ID}/edit` }, g.f)).detail).toBe('Opened "Site visits" (1 tab). Shared with konu-sync@konu.iam.gserviceaccount.com.')
    const closed = fakeGoogle({}, { shared: false })
    expect((await checkIntegration('google_sheets', { service_account_json: json, test_sheet: ID }, closed.f)).detail).toMatch(/Share it with konu-sync@/)
    expect((await checkIntegration('google_sheets', {}, g.f)).ok).toBe(false)
  })
})

describe('sheet rows', () => {
  const s = leadsSync() as SheetSync
  it('takes rows up to the last one with a phone, and leaves the rest for next time', () => {
    const rows = [['t', 'Ravi', '9876543210'], [], ['t', 'No phone yet', ''], ['t', 'Sita', '9876500000'], ['t', 'Typing…', '']]
    const { take, lastRow } = rowsToTake(s, rows, 2)
    expect(take.map((t) => [t.rowNo, t.lead.name])).toEqual([[2, 'Ravi'], [4, 'No phone yet'], [5, 'Sita']])
    expect(lastRow).toBe(5)
    expect(rowsToTake(s, [['t', 'Typing…', '']], 9)).toEqual({ take: [], lastRow: 8 })
  })
  it('writes results people can read, in India time', () => {
    expect(ist('2026-12-19T08:35:00Z')).toBe('2026-12-19 14:05')
    expect(resultCells({ row_no: 2, stage: 'visit_scheduled', outcome: 'interested', summary: 'Wants 3 BHK', next_action: 'Send brochure', next_action_at: '2026-12-20T05:30:00Z', last_contacted_at: '2026-12-19T08:35:00Z', problem: null }))
      .toEqual(['Visit scheduled', 'Interested', 'Wants 3 BHK', 'Send brochure (2026-12-20 11:00)', '2026-12-19 14:05'])
    expect(resultCells({ row_no: 3, stage: null, outcome: null, summary: null, next_action: null, next_action_at: null, last_contacted_at: null, problem: 'Not a valid phone number' })[0]).toBe('Not called')
  })
  it('exports a column per captured field', () => {
    const grid = exportGrid([{ name: 'Ravi', phone: '+919876543210', email: null, source: 'sheet', project: 'IRA', stage: 'interested', outcome: 'interested', summary: '', captured: { bhk: '3', budget_max: 9000000 }, next_action: '', next_action_at: null, last_contacted_at: null, dnc: false, created_at: '2026-12-19T00:00:00Z' }])
    expect(grid[0].slice(-2)).toEqual(['Bhk', 'Budget max'])
    expect(grid[1].slice(-2)).toEqual(['3', '9000000'])
  })
})

describe('leads-in sync', () => {
  it('turns new rows into leads, writes each result back to its row, and never reads a row twice', async () => {
    const { json } = await serviceAccount()
    const g = fakeGoogle({ 'Form responses 1': [['Time', 'Name', 'Phone', 'Project'], ['t1', 'Ravi', '98765 43210', 'IRA Moonglade'], ['t2', 'Bad', '12'], ['t3', 'Sita', '9876500000']] })
    const d = fakeDb(json, [leadsSync()])
    const [r] = await runSheetSyncs({ db: d.db, fetch: g.f })
    expect(r).toMatchObject({ leads: 2, skipped: 1, written: 3 })
    expect(d.events[0]).toMatchObject({ event: 'lead.created', phone: '98765 43210', name: 'Ravi', project_name: 'IRA Moonglade', source: 'sheet', ref: 'sheet:sync-1:2', call: true })
    const tab = g.tabs['Form responses 1']
    expect(tab[0].slice(4)).toEqual(['KONU stage', 'KONU outcome', 'KONU summary', 'KONU next action', 'KONU last contact'])
    expect(tab[1][4]).toBe('New')
    expect(tab[2].slice(4, 6)).toEqual(['Not called', 'Not a valid phone number'])
    expect(d.tables.sheet_syncs[0]).toMatchObject({ last_row: 4, result_col: 5, rows_in: 2, last_error: null })

    // the call happens: the result reaches the row on the next run; nothing is read twice
    Object.assign(d.leadResults[0], { stage: 'interested', outcome: 'interested', summary: 'Wants a 3 BHK', changed_at: '2999-01-01T00:00:00Z' })
    g.tabs['Form responses 1'].push(['t4', 'Anil', '9876511111'])
    const [r2] = await runSheetSyncs({ db: d.db, fetch: g.f })
    expect(r2).toMatchObject({ leads: 1, skipped: 0, written: 2 })
    expect(d.events).toHaveLength(4)
    expect(tab[1].slice(4, 7)).toEqual(['Interested', 'Interested', 'Wants a 3 BHK'])
    expect(tab[4][4]).toBe('New')
  })
  it('records a sheet it cannot open, and carries on with the others', async () => {
    const { json } = await serviceAccount()
    const g = fakeGoogle({ Leads: [['Name', 'Phone'], ['Ravi', '9876543210']] })
    const d = fakeDb(json, [leadsSync({ id: 'gone', tab: 'Deleted tab' }), leadsSync({ id: 'ok', tab: 'Leads', phone_col: 2, name_col: 1, project_col: null })])
    const reports = await runSheetSyncs({ db: d.db, fetch: g.f })
    expect(reports.map((r) => [r.id, r.leads, Boolean(r.error)])).toEqual([['gone', 0, true], ['ok', 1, false]])
    expect(d.tables.sheet_syncs[0].last_error).toMatch(/Unable to parse range/)
  })
  it('without keys, every sync says to connect Google Sheets', async () => {
    const g = fakeGoogle({})
    const d = fakeDb('', [leadsSync()])
    d.tables.integrations = []
    const [r] = await runSheetSyncs({ db: d.db, fetch: g.f })
    expect(r.error).toMatch(/Connect Google Sheets/)
  })
})

describe('export sync', () => {
  it('replaces the tab when something changed, and leaves it alone otherwise', async () => {
    const { json } = await serviceAccount()
    const g = fakeGoogle({ Export: [['old']] })
    const lead = { lead_id: 'l1', name: 'Ravi', phone: '+919876543210', email: null, source: 'meta', project: 'IRA', stage: 'interested', outcome: 'interested', summary: 'Hi', captured: {}, next_action: '', next_action_at: null, last_contacted_at: null, dnc: false, created_at: '2026-12-19T00:00:00Z', changed_at: '2026-12-19T00:00:00Z' }
    const d = fakeDb(json, [{ id: 'e', title: 'All leads', spreadsheet_id: ID, tab: 'Export', mode: 'export', enabled: true, last_write_at: null }], [lead])
    expect((await runSheetSyncs({ db: d.db, fetch: g.f }))[0].written).toBe(1)
    expect(g.tabs.Export[1].slice(0, 2)).toEqual(['Ravi', '+919876543210'])
    const n = g.writes.length
    expect((await runSheetSyncs({ db: d.db, fetch: g.f }))[0].written).toBe(0)
    expect(g.writes.length).toBe(n)
  })
})

describe('sheets edge function', () => {
  const call = (deps: Parameters<typeof handleSheets>[1], body: unknown, token = 'admin') =>
    handleSheets(new Request('https://x/functions/v1/sheets', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), deps)
  it('only answers the admin, and reads a tab for import', async () => {
    const { json } = await serviceAccount()
    const g = fakeGoogle({ Leads: [['Name', 'Phone'], ['Ravi', '9876543210'], [], ['Sita', '9876500000']] })
    const d = fakeDb(json, [])
    const deps = { db: d.db, fetch: g.f, isAdmin: async (t: string) => t === 'admin' }
    expect((await call(deps, { action: 'tabs', sheet: ID }, 'someone')).status).toBe(401)
    expect(await (await call(deps, { action: 'tabs', sheet: `https://docs.google.com/spreadsheets/d/${ID}/edit` })).json()).toMatchObject({ id: ID, title: 'Site visits', tabs: [{ title: 'Leads' }], who: 'konu-sync@konu.iam.gserviceaccount.com' })
    expect(await (await call(deps, { action: 'read', sheet: ID, tab: 'Leads' })).json()).toEqual({ id: ID, header: ['Name', 'Phone'], rows: [['Ravi', '9876543210'], ['Sita', '9876500000']], total: 3 })
    expect((await call(deps, { action: 'tabs', sheet: 'nope' })).status).toBe(400)
  })
  it('dials straight away when a sync brought new leads', async () => {
    const { json } = await serviceAccount()
    const g = fakeGoogle({ 'Form responses 1': [['Time', 'Name', 'Phone'], ['t1', 'Ravi', '9876543210']] })
    const d = fakeDb(json, [leadsSync({ project_col: null })])
    let dialled = 0
    const r = await (await call({ db: d.db, fetch: g.f, isAdmin: async () => true, dial: async () => { dialled++ } }, { action: 'sync' })).json()
    expect(r.reports[0].leads).toBe(1)
    expect(dialled).toBe(1)
  })
})
