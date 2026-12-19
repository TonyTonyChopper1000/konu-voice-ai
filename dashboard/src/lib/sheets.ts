// Google Sheets from the console: read a tab to import it, and the live syncs (new rows called, results written back).
// The Google key never reaches the browser: the `sheets` edge function holds it.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOnline } from './queries'
import type { Table } from './sheet'
import { supabase } from './supabase'

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('sheets', { body })
  if (!error) return data as T
  const res = (error as { context?: Response }).context
  const detail = res && typeof res.json === 'function' ? await res.clone().json().catch(() => null) : null
  if (detail?.error) throw new Error(detail.error)
  if (res?.status === 404) throw new Error('Google Sheets is not set up on the server yet. Ask KONU support.')
  throw new Error(/Failed to send|fetch/i.test(error.message) ? 'Google Sheets could not be reached. Try again in a minute.' : error.message)
}

/** A spreadsheet id from a pasted link (or the id itself); null when it is not a Google Sheet. */
export function sheetId(input: string): string | null {
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(input) ?? /^([A-Za-z0-9_-]{20,})$/.exec(input.trim())
  return m ? m[1] : null
}

export type SheetInfo = { id: string; title: string; tabs: { title: string; rows: number }[]; who: string }
export const sheetTabs = (sheet: string) => call<SheetInfo>({ action: 'tabs', sheet })
export async function readSheetTab(sheet: string, tab: string): Promise<Table & { total: number }> {
  const r = await call<{ header: string[]; rows: string[][]; total: number }>({ action: 'read', sheet, tab })
  return { header: r.header, rows: r.rows, total: r.total }
}

export type SyncReport = { id: string; title: string; leads: number; skipped: number; written: number; error?: string }
export const syncSheets = (id?: string) => call<{ reports: SyncReport[] }>({ action: 'sync', ...(id ? { id } : {}) })

export type SheetSync = {
  id: string; title: string; spreadsheet_id: string; tab: string; mode: 'leads_in' | 'export'
  phone_col: number | null; name_col: number | null; email_col: number | null; project_col: number | null
  header_row: number; last_row: number; call_new: boolean; write_back: boolean; project_id: string | null
  enabled: boolean; rows_in: number; last_run_at: string | null; last_write_at: string | null; last_error: string | null
}
export type NewSheetSync = Omit<SheetSync, 'id' | 'rows_in' | 'last_run_at' | 'last_write_at' | 'last_error'>

export const SHEETS_KEY = ['sheet_syncs'] as const
export function useSheetSyncs() {
  const online = useOnline()
  return useQuery({
    queryKey: SHEETS_KEY,
    enabled: online,
    refetchInterval: 30_000,
    queryFn: async () => must(await supabase.from('sheet_syncs').select('*').order('created_at')) as SheetSync[],
  })
}
export function useSheetsRefresh() {
  const qc = useQueryClient()
  return () => { void qc.invalidateQueries({ queryKey: SHEETS_KEY }) }
}

export async function addSheetSync(s: NewSheetSync) {
  return (must(await supabase.from('sheet_syncs').insert(s).select('id').single()) as { id: string }).id
}
export async function updateSheetSync(id: string, patch: Partial<NewSheetSync>) {
  must(await supabase.from('sheet_syncs').update(patch).eq('id', id))
}
export async function deleteSheetSync(id: string) {
  must(await supabase.from('sheet_syncs').delete().eq('id', id))
}

export const sheetLink = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`
