// Reading an uploaded calling list: CSV (any delimiter Excel uses) or Excel (.xlsx), then
// guessing which column is the phone, the name and so on.
import { toE164 } from './phone'

export type Table = { header: string[]; rows: string[][] }

/** Parses CSV text: quoted fields, doubled quotes, CRLF, and ; or tab when that is what the file uses. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\ufeff/, '')
  const first = src.slice(0, src.indexOf('\n') === -1 ? undefined : src.indexOf('\n'))
  const sep = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c.trim())) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim())) rows.push(row)
  return rows
}

export async function readTable(file: File): Promise<Table> {
  let grid: string[][]
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser')
    const data = await readSheet(file)
    grid = data.map((r) => r.map((c) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))))
  } else if (/\.(csv|txt)$/i.test(file.name) || file.type === 'text/csv') {
    grid = parseCsv(await file.text())
  } else {
    throw new Error('Upload a .csv or .xlsx file. For an older .xls file, save it as .xlsx first.')
  }
  if (grid.length < 2) throw new Error('The file needs a header row and at least one person.')
  const width = Math.max(...grid.map((r) => r.length))
  const header = Array.from({ length: width }, (_, i) => (grid[0][i] ?? '').trim() || `Column ${i + 1}`)
  return { header, rows: grid.slice(1).map((r) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim())) }
}

export type ColumnMap = { phone: number; name: number | null; extra: Record<string, number> }

const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** Guesses the columns from the header names, and failing that from the values. */
export function guessColumns(t: Table): ColumnMap {
  const names = t.header.map(key)
  let phone = names.findIndex((n) => /(^|_)(phone|mobile|contact|number|whatsapp|cell)(_|$)/.test(n))
  if (phone === -1) {
    const scores = t.header.map((_, i) => t.rows.slice(0, 50).filter((r) => toE164(r[i])).length)
    phone = scores.indexOf(Math.max(...scores))
  }
  const name = names.findIndex((n, i) => i !== phone && /(^|_)(name|full_name|customer|client|lead)(_|$)/.test(n))
  const extra: Record<string, number> = {}
  names.forEach((n, i) => { if (i !== phone && i !== name && n) extra[n] = i })
  return { phone, name: name === -1 ? null : name, extra }
}

export type Checked = { phone: string | null; raw: string; name: string; variables: Record<string, string>; problem: 'invalid' | 'duplicate' | null }

/** Cleans every row with the column map: E.164 numbers, repeats flagged, extra columns as call variables. */
export function checkRows(t: Table, map: ColumnMap): Checked[] {
  const seen = new Set<string>()
  return t.rows.map((r) => {
    const raw = r[map.phone] ?? ''
    const phone = toE164(raw)
    const variables: Record<string, string> = {}
    for (const [k, i] of Object.entries(map.extra)) if (r[i]) variables[k] = r[i]
    const name = map.name === null ? '' : r[map.name] ?? ''
    let problem: Checked['problem'] = null
    if (!phone) problem = 'invalid'
    else if (seen.has(phone)) problem = 'duplicate'
    else seen.add(phone)
    return { phone, raw, name, variables, problem }
  })
}
