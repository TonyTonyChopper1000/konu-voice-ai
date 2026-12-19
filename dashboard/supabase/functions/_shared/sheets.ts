// Google Sheets, direct. Two kinds of sync, both run on the calling engine's tick and from "Sync now":
//   leads_in: every new row with a phone becomes a lead (lead.created, source 'sheet'), is called like a form lead,
//             and its stage, outcome, summary, next action and last contact are written back to the same row.
//   export:   the tab is replaced with every lead and its latest call, whenever something changed.
// And the console's import: list a spreadsheet's tabs and read one tab, through `sheets` (admin only).
import type { Db } from './compile.ts'
import { loadIntegration } from './connect.ts'
import { colLetter, Sheets, sheetsAuth, spreadsheetId } from './google.ts'

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: any; error: { message: string } | null }>
export type SheetsDeps = { db: Db & { rpc: Rpc }; fetch: typeof fetch; now?: () => number }

export type SheetSync = {
  id: string; title: string; spreadsheet_id: string; tab: string; mode: 'leads_in' | 'export'
  phone_col: number | null; name_col: number | null; email_col: number | null; project_col: number | null
  header_row: number; last_row: number; call_new: boolean; write_back: boolean; result_col: number | null
  project_id: string | null; last_write_at: string | null; rows_in?: number
}
export type SyncReport = { id: string; title: string; leads: number; skipped: number; written: number; error?: string }

/** Rows read per run, so one run stays well inside the function's time limit. */
export const BATCH = 200
export const RESULT_HEADERS = ['KONU stage', 'KONU outcome', 'KONU summary', 'KONU next action', 'KONU last contact']

const words = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '')
/** India time, as people read it in a sheet: 2026-12-19 14:05. */
export function ist(ts: string | null | undefined): string {
  if (!ts) return ''
  const d = new Date(Date.parse(ts) + 330 * 60_000)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16).replace('T', ' ')
}

/** What one sheet row says, from the column numbers (1-based) saved for the sync. */
export function rowLead(s: SheetSync, row: string[]) {
  const cell = (c: number | null) => (c ? (row[c - 1] ?? '').trim() : '')
  return { phone: cell(s.phone_col), name: cell(s.name_col), email: cell(s.email_col), project: cell(s.project_col) }
}

/**
 * Which of the rows read (starting at sheet row `from`) to take now: everything up to the last row with a phone.
 * Rows after it are left for the next run, in case someone is still typing them.
 */
export function rowsToTake(s: SheetSync, rows: string[][], from: number) {
  let last = -1
  rows.forEach((r, i) => { if (rowLead(s, r).phone) last = i })
  const take: { rowNo: number; lead: ReturnType<typeof rowLead> }[] = []
  for (let i = 0; i <= last; i++) if (rows[i].some((c) => c.trim())) take.push({ rowNo: from + i, lead: rowLead(s, rows[i]) })
  return { take, lastRow: last === -1 ? from - 1 : from + last }
}

type ResultRow = { row_no: number; stage: string | null; outcome: string | null; summary: string | null; next_action: string | null; next_action_at: string | null; last_contacted_at: string | null; problem: string | null }
/** The five result cells written back to a row. */
export function resultCells(r: ResultRow): string[] {
  if (r.problem) return ['Not called', r.problem, '', '', '']
  const next = [r.next_action ?? '', r.next_action_at ? `(${ist(r.next_action_at)})` : ''].filter(Boolean).join(' ')
  return [words(r.stage), words(r.outcome), (r.summary ?? '').slice(0, 1000), next, ist(r.last_contacted_at)]
}

type LeadResult = {
  name: string | null; phone: string; email: string | null; source: string | null; project: string | null; stage: string; outcome: string | null
  summary: string; captured: Record<string, unknown> | null; next_action: string; next_action_at: string | null; last_contacted_at: string | null; dnc: boolean; created_at: string
}
/** The export tab: one header row, then a row per lead, with every captured field as its own column. */
export function exportGrid(leads: LeadResult[]): string[][] {
  const keys = [...new Set(leads.flatMap((l) => Object.keys(l.captured ?? {})))].sort().slice(0, 40)
  const show = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  return [
    ['Name', 'Phone', 'Email', 'Source', 'Project', 'Stage', 'Outcome', 'Summary', 'Next action', 'Next action due', 'Last contact', 'Added', 'Do not call', ...keys.map(words)],
    ...leads.map((l) => [
      l.name ?? '', l.phone, l.email ?? '', words(l.source), l.project ?? '', words(l.stage), words(l.outcome), l.summary.slice(0, 1000),
      l.next_action, ist(l.next_action_at), ist(l.last_contacted_at), ist(l.created_at), l.dnc ? 'Yes' : '',
      ...keys.map((k) => show(l.captured?.[k])),
    ]),
  ]
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)

async function leadsIn(deps: SheetsDeps, sheets: Sheets, s: SheetSync): Promise<SyncReport> {
  const out: SyncReport = { id: s.id, title: s.title, leads: 0, skipped: 0, written: 0 }
  const from = s.last_row + 1
  const { take, lastRow } = rowsToTake(s, await sheets.read(s.spreadsheet_id, s.tab, from, from + BATCH - 1), from)
  const links: Record<string, unknown>[] = []
  for (const { rowNo, lead } of take) {
    if (!lead.phone) { out.skipped++; links.push({ sync_id: s.id, row_no: rowNo, problem: 'No phone number' }); continue }
    const { data, error } = await deps.db.rpc('apply_call_event', { p: {
      event: 'lead.created', phone: lead.phone, name: lead.name, email: lead.email, project_name: lead.project || undefined,
      project_id: s.project_id ?? undefined, source: 'sheet', source_ref: `${s.title} row ${rowNo}`, ref: `sheet:${s.id}:${rowNo}`, call: s.call_new,
    } })
    if (error || !data?.ok) {
      out.skipped++
      const why = String(error?.message ?? data?.error ?? '')
      links.push({ sync_id: s.id, row_no: rowNo, phone: lead.phone, problem: /valid phone/.test(why) ? 'Not a valid phone number' : 'Could not be added' })
    } else {
      if (!data.duplicate) out.leads++
      links.push({ sync_id: s.id, row_no: rowNo, phone: lead.phone, lead_id: data.lead_id ?? null, problem: null })
    }
  }
  if (links.length) {
    const { error } = await deps.db.from('sheet_rows').upsert(links, { onConflict: 'sync_id,row_no', ignoreDuplicates: false })
    if (error) throw new Error(`Could not save the sheet rows: ${error.message}`)
  }
  const patch: Record<string, unknown> = { last_row: Math.max(s.last_row, lastRow), rows_in: (s.rows_in ?? 0) + out.leads }
  if (s.write_back) out.written = await writeBack(deps, sheets, s, patch)
  await deps.db.from('sheet_syncs').update({ ...patch, last_run_at: new Date().toISOString(), last_error: null }).eq('id', s.id)
  return out
}

async function writeBack(deps: SheetsDeps, sheets: Sheets, s: SheetSync, patch: Record<string, unknown>): Promise<number> {
  const stamp = new Date().toISOString()
  const { data, error } = await deps.db.rpc('sheet_rows_to_write', { p_sync: s.id, p_limit: BATCH })
  if (error) throw new Error(`Could not read the results: ${error.message}`)
  const rows = (data ?? []) as ResultRow[]
  if (!rows.length) return 0
  let col = s.result_col
  const writes: { range: string; values: string[][] }[] = []
  if (!col) {
    // first write: the results go just right of the sheet's own columns, under their own headers
    const [head = []] = await sheets.read(s.spreadsheet_id, s.tab, s.header_row, s.header_row)
    col = Math.max(head.length, s.phone_col ?? 0, s.name_col ?? 0, s.email_col ?? 0, s.project_col ?? 0) + 1
    patch.result_col = col
    writes.push({ range: Sheets.range(s.tab, `${colLetter(col)}${s.header_row}:${colLetter(col + 4)}${s.header_row}`), values: [RESULT_HEADERS] })
  }
  for (const r of rows) writes.push({ range: Sheets.range(s.tab, `${colLetter(col)}${r.row_no}:${colLetter(col + 4)}${r.row_no}`), values: [resultCells(r)] })
  await sheets.write(s.spreadsheet_id, writes)
  await deps.db.from('sheet_rows').update({ written_at: stamp }).eq('sync_id', s.id).in('row_no', rows.map((r) => r.row_no))
  patch.last_write_at = stamp
  return rows.length
}

async function exportTab(deps: SheetsDeps, sheets: Sheets, s: SheetSync): Promise<SyncReport> {
  const out: SyncReport = { id: s.id, title: s.title, leads: 0, skipped: 0, written: 0 }
  const stamp = new Date().toISOString()
  if (s.last_write_at) {
    const { data } = await deps.db.from('sheet_lead_results').select('lead_id').gt('changed_at', s.last_write_at).limit(1)
    if (!data?.length) { await deps.db.from('sheet_syncs').update({ last_run_at: stamp, last_error: null }).eq('id', s.id); return out }
  }
  const { data, error } = await deps.db.from('sheet_lead_results').select('*').order('created_at', { ascending: false }).limit(5000)
  if (error) throw new Error(`Could not read the leads: ${error.message}`)
  const grid = exportGrid((data ?? []) as LeadResult[])
  await sheets.replace(s.spreadsheet_id, s.tab, grid)
  out.written = grid.length - 1
  await deps.db.from('sheet_syncs').update({ last_run_at: stamp, last_write_at: stamp, last_error: null }).eq('id', s.id)
  return out
}

/** Google Sheets with the saved keys, or the reason it cannot be used. */
export async function openSheets(deps: SheetsDeps): Promise<{ sheets: Sheets; who: string } | { error: string }> {
  const keys = await loadIntegration(deps.db, 'google_sheets')
  if (keys === null) return { error: 'Connect Google Sheets on the Integrations page first.' }
  if (keys instanceof Error) return { error: keys.message }
  try {
    const { token, who } = await sheetsAuth(keys, deps.fetch)
    return { sheets: new Sheets(token, deps.fetch, who), who }
  } catch (e) { return { error: message(e) } }
}

/** Runs every enabled sync (or one), each on its own: one broken sheet never stops the others. */
export async function runSheetSyncs(deps: SheetsDeps, only?: string): Promise<SyncReport[]> {
  let q = deps.db.from('sheet_syncs').select('*').eq('enabled', true)
  if (only) q = q.eq('id', only)
  const { data: syncs } = await q
  if (!syncs?.length) return []
  const g = await openSheets(deps)
  if ('error' in g) {
    for (const s of syncs as SheetSync[]) await deps.db.from('sheet_syncs').update({ last_error: g.error, last_run_at: new Date().toISOString() }).eq('id', s.id)
    return (syncs as SheetSync[]).map((s) => ({ id: s.id, title: s.title, leads: 0, skipped: 0, written: 0, error: g.error }))
  }
  const reports: SyncReport[] = []
  for (const s of syncs as SheetSync[]) {
    try {
      reports.push(s.mode === 'export' ? await exportTab(deps, g.sheets, s) : await leadsIn(deps, g.sheets, s))
    } catch (e) {
      await deps.db.from('sheet_syncs').update({ last_error: message(e), last_run_at: new Date().toISOString() }).eq('id', s.id)
      reports.push({ id: s.id, title: s.title, leads: 0, skipped: 0, written: 0, error: message(e) })
    }
  }
  return reports
}

// ------------------------------------------------------------------ the console's endpoint
export type HandleSheetsDeps = SheetsDeps & { isAdmin: (token: string) => Promise<boolean>; dial?: () => Promise<unknown> }

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } })

/** Rows the console may read in one go, the same cap as an uploaded list. */
export const MAX_IMPORT = 20000

/**
 *   POST /functions/v1/sheets {action: 'tabs', sheet}         → {id, title, tabs: [{title, rows}], who}
 *                             {action: 'read', sheet, tab}    → {id, header, rows}
 *                             {action: 'sync', id?}           → {reports}
 */
export async function handleSheets(req: Request, deps: HandleSheetsDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token || !(await deps.isAdmin(token))) return json({ error: 'Sign in as the KONU admin.' }, 401)
  const body = await req.json().catch(() => null) as { action?: string; sheet?: string; tab?: string; id?: string } | null
  if (!body?.action) return json({ error: 'Say what to do.' }, 400)

  if (body.action === 'sync') {
    const reports = await runSheetSyncs(deps, typeof body.id === 'string' ? body.id : undefined)
    if (deps.dial && reports.some((r) => r.leads > 0)) await deps.dial().catch(() => null)
    return json({ reports })
  }
  if (body.action !== 'tabs' && body.action !== 'read') return json({ error: 'Unknown action' }, 400)
  const id = spreadsheetId(String(body.sheet ?? ''))
  if (!id) return json({ error: 'Paste the link to a Google Sheet (docs.google.com/spreadsheets/d/…).' }, 400)
  const g = await openSheets(deps)
  if ('error' in g) return json({ error: g.error }, 412)
  try {
    if (body.action === 'tabs') return json({ id, ...(await g.sheets.tabs(id)), who: g.who })
    if (!body.tab) return json({ error: 'Choose a tab.' }, 400)
    const grid = await g.sheets.read(id, body.tab, 1, MAX_IMPORT + 1)
    if (grid.length < 2) return json({ error: 'That tab needs a header row and at least one person.' }, 422)
    const width = Math.max(...grid.map((r) => r.length))
    const header = Array.from({ length: width }, (_, i) => (grid[0][i] ?? '').trim() || `Column ${i + 1}`)
    const rows = grid.slice(1).filter((r) => r.some((c) => c.trim())).map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim()))
    return json({ id, header, rows, total: grid.length - 1 })
  } catch (e) { return json({ error: message(e) }, 502) }
}
