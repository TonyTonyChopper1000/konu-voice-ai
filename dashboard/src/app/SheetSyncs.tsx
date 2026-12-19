// Google Sheets in the console: pick a sheet and a tab (shared by import and live sync), and the live syncs panel.
import { ExternalLink, FileSpreadsheet, Plus, RefreshCw, Sheet, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useProjects } from '../lib/agents'
import { ago } from '../lib/format'
import { Link } from '../lib/router'
import { guessColumns, type Table } from '../lib/sheet'
import { addSheetSync, deleteSheetSync, readSheetTab, sheetId, sheetLink, sheetTabs, syncSheets, updateSheetSync, useSheetSyncs, useSheetsRefresh, type SheetInfo, type SheetSync } from '../lib/sheets'
import { SectionHead } from './kit'
import { Empty, Loading } from './states'
import { ConfirmButton, Drawer, Field, Switch, useAction } from './ui'

/** Paste a link, open it, choose a tab. `onTab` gets the chosen tab; with `read`, its rows too. */
export function SheetPicker({ read = true, onTab }: { read?: boolean; onTab: (r: { info: SheetInfo; tab: string; table: (Table & { total: number }) | null }) => void }) {
  const [link, setLink] = useState('')
  const [info, setInfo] = useState<SheetInfo | null>(null)
  const [tab, setTab] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<'open' | 'read' | null>(null)
  const open = async () => {
    setErr(''); setInfo(null)
    if (!sheetId(link)) { setErr('Paste the link to a Google Sheet (docs.google.com/spreadsheets/d/…).'); return }
    setBusy('open')
    try {
      const i = await sheetTabs(link)
      setInfo(i); setTab(i.tabs[0]?.title ?? '')
      if (!read && i.tabs[0]) onTab({ info: i, tab: i.tabs[0].title, table: null })
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(null) }
  }
  const pick = (t: string) => {
    setTab(t); setErr('')
    if (info && !read) onTab({ info, tab: t, table: null })
  }
  const load = async () => {
    if (!info || !tab) return
    setBusy('read'); setErr('')
    try {
      const table = await readSheetTab(link, tab)
      if (table.rows.length > 20000) throw new Error('At most 20,000 rows per list. Split the sheet.')
      onTab({ info, tab, table })
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(null) }
  }
  return (
    <div className="stack gap sheet-picker">
      <div className="row sheet-link">
        <Field label="Google Sheet link">{(id) => (
          <input id={id} type="url" inputMode="url" value={link} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => { setLink(e.target.value); setInfo(null) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void open() } }} />
        )}</Field>
        <button type="button" className="btn" disabled={busy !== null || !link.trim()} onClick={() => void open()}>{busy === 'open' ? 'Opening…' : 'Open'}</button>
      </div>
      {info && (
        <div className="row sheet-link">
          <Field label={`Tab in "${info.title}"`}>{(id) => (
            <select id={id} value={tab} onChange={(e) => pick(e.target.value)}>
              {info.tabs.map((t) => <option key={t.title} value={t.title}>{t.title}</option>)}
            </select>
          )}</Field>
          {read && <button type="button" className="btn btn-primary" disabled={busy !== null || !tab} onClick={() => void load()}>{busy === 'read' ? 'Reading…' : 'Read rows'}</button>}
        </div>
      )}
      {err && <p className="notice-line bad" role="alert">{err}</p>}
      {!info && !err && <p className="muted small">The sheet must be shared with the Google account connected on the <Link to="/integrations">Integrations</Link> page (Editor, so results can be written back).</p>}
    </div>
  )
}

const colName = (header: string[], c: number | null) => (c ? header[c - 1] ?? `Column ${c}` : '')
const guessCol = (header: string[], re: RegExp) => { const i = header.findIndex((h) => re.test(h.toLowerCase())); return i === -1 ? null : i + 1 }

type Draft = { mode: 'leads_in' | 'export'; info: SheetInfo | null; tab: string; table: (Table & { total: number }) | null; phone: number | null; name: number | null; email: number | null; project: number | null; callNew: boolean; writeBack: boolean; existing: boolean; projectId: string }
const EMPTY: Draft = { mode: 'leads_in', info: null, tab: '', table: null, phone: null, name: null, email: null, project: null, callNew: true, writeBack: true, existing: false, projectId: '' }

function AddSync({ onClose }: { onClose: () => void }) {
  const refresh = useSheetsRefresh()
  const projects = useProjects()
  const { busy, run } = useAction()
  const [d, setD] = useState<Draft>(EMPTY)
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const header = d.table?.header ?? []
  const ready = d.info && d.tab && (d.mode === 'export' || d.phone)
  const save = () => run('save', async () => {
    if (!d.info || !ready) return
    const id = await addSheetSync({
      title: `${d.info.title} · ${d.tab}`, spreadsheet_id: d.info.id, tab: d.tab, mode: d.mode,
      phone_col: d.mode === 'leads_in' ? d.phone : null, name_col: d.name, email_col: d.email, project_col: d.project,
      header_row: 1, last_row: d.mode === 'leads_in' && !d.existing ? 1 + (d.table?.total ?? 0) : 1,
      call_new: d.callNew, write_back: d.writeBack, project_id: d.projectId || null, enabled: true,
    })
    refresh(); onClose()
    await syncSheets(id).catch(() => null)
    refresh()
  }, d.mode === 'export' ? 'Sheet connected. It fills in a moment.' : 'Sheet connected. New rows will be called.')
  const colSelect = (label: string, key: 'phone' | 'name' | 'email' | 'project', none?: string) => (
    <Field label={label}>{(id) => (
      <select id={id} value={d[key] ?? ''} onChange={(e) => set({ [key]: e.target.value === '' ? null : Number(e.target.value) } as Partial<Draft>)}>
        {none && <option value="">{none}</option>}
        {header.map((h, i) => <option key={i} value={i + 1}>{h}</option>)}
      </select>
    )}</Field>
  )
  return (
    <Drawer title="Connect a Google Sheet" onClose={onClose} wide foot={
      <div className="row end"><button type="button" className="btn btn-primary" disabled={busy !== null || !ready} onClick={() => void save()}>{busy ? 'Connecting…' : 'Connect sheet'}</button></div>
    }>
      <div className="stack gap">
        <div className="tabs" role="tablist" aria-label="What the sheet is for">
          {([['leads_in', 'Call new rows'], ['export', 'Keep a copy of all leads']] as const).map(([k, name]) => (
            <button key={k} type="button" role="tab" aria-selected={d.mode === k} onClick={() => setD({ ...EMPTY, mode: k })}>{name}</button>
          ))}
        </div>
        <p className="muted small">{d.mode === 'leads_in'
          ? 'Each new row with a phone number becomes a lead and is called like a form lead, inside the calling window. Its stage, outcome, summary and next step are written in five columns at the right.'
          : 'The tab is replaced with every lead and their latest call whenever something changes. Use an empty tab: what is there now is overwritten.'}</p>
        <SheetPicker key={d.mode} read={d.mode === 'leads_in'} onTab={({ info, tab, table }) => {
          if (!table) { set({ info, tab, table: null }); return }
          const map = guessColumns(table)
          set({ info, tab, table, phone: map.phone + 1, name: map.name === null ? null : map.name + 1, email: guessCol(table.header, /e-?mail/), project: guessCol(table.header, /project|property/) })
        }} />
        {d.mode === 'leads_in' && d.table && (
          <>
            <div className="form-grid">
              {colSelect('Phone column', 'phone')}
              {colSelect('Name column', 'name', 'No name column')}
              {colSelect('Email column', 'email', 'No email column')}
              {colSelect('Project column', 'project', 'No project column')}
              <Field label="Project for every row" hint="Used when there is no project column, or it is empty.">{(id) => (
                <select id={id} value={d.projectId} onChange={(e) => set({ projectId: e.target.value })}>
                  <option value="">None</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}</Field>
            </div>
            <Switch label="Call new rows" hint="Off: rows become leads without a call." checked={d.callNew} onChange={(v) => set({ callNew: v })} />
            <Switch label="Write results back to each row" checked={d.writeBack} onChange={(v) => set({ writeBack: v })} />
            <Switch label={`Also take the ${d.table.total} row${d.table.total === 1 ? '' : 's'} already there`} hint="Off: only rows added from now on." checked={d.existing} onChange={(v) => set({ existing: v })} />
            {d.phone && <p className="muted small">First rows: {d.table.rows.slice(0, 3).map((r) => [colName(header, d.name) && r[(d.name ?? 1) - 1], r[d.phone! - 1]].filter(Boolean).join(' ')).join(' · ') || '—'}</p>}
          </>
        )}
      </div>
    </Drawer>
  )
}

/** The live syncs: what each sheet does, when it last ran, and what went wrong. */
export function SheetSyncsPanel() {
  const syncs = useSheetSyncs()
  const refresh = useSheetsRefresh()
  const { busy, run } = useAction()
  const [adding, setAdding] = useState(false)
  const syncNow = (s?: SheetSync) => run(`sync:${s?.id ?? 'all'}`, async () => {
    const { reports } = await syncSheets(s?.id)
    refresh()
    const bad = reports.find((r) => r.error)
    if (bad) throw new Error(`${bad.title}: ${bad.error}`)
  }, 'Sheets are up to date')
  return (
    <section className="part panel" aria-labelledby="sheets-h">
      <div className="intro-row">
        <div>
          <SectionHead id="sheets-h" icon={Sheet} title="Google Sheets" count={syncs.data?.length} />
          <p className="muted">Call new rows from a sheet and write each result back to the row, or keep a sheet with every lead up to date. Sheets are checked every few minutes.</p>
        </div>
        <div className="row">
          {(syncs.data ?? []).length > 0 && <button type="button" className="btn" disabled={busy !== null} onClick={() => void syncNow()}><RefreshCw size={15} aria-hidden="true" />{busy === 'sync:all' ? 'Syncing…' : 'Sync now'}</button>}
          <button type="button" className="btn" onClick={() => setAdding(true)}><Plus size={15} aria-hidden="true" />Connect sheet</button>
        </div>
      </div>
      {syncs.isPending ? <Loading rows={2} /> : (syncs.data ?? []).length === 0
        ? <Empty size="inline" icon={FileSpreadsheet} title="No sheets connected" text="Connect Google Sheets on the Integrations page, then connect a sheet here." />
        : (
          <ul className="queue">
            {syncs.data!.map((s) => (
              <li key={s.id} data-done={!s.enabled || undefined}>
                <span className="queue-who">
                  <b>{s.title}</b>
                  <small className="muted">
                    {s.mode === 'export' ? 'Keeps a copy of all leads' : `${s.call_new ? 'Calls new rows' : 'Adds new rows as leads'}${s.write_back ? ', writes results back' : ''} · ${s.rows_in} lead${s.rows_in === 1 ? '' : 's'} so far`}
                    {' · '}{s.last_run_at ? `checked ${ago(s.last_run_at)}` : 'not checked yet'}
                  </small>
                  {s.last_error && <small className="warn-text">{s.last_error}</small>}
                </span>
                {!s.enabled && <span className="badge">Off</span>}
                <a className="icon-btn" href={sheetLink(s.spreadsheet_id)} target="_blank" rel="noreferrer" aria-label={`Open ${s.title}`} title="Open the sheet"><ExternalLink size={16} /></a>
                <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run('toggle', async () => { await updateSheetSync(s.id, { enabled: !s.enabled }); refresh() }, s.enabled ? 'Sheet paused' : 'Sheet on')}>{s.enabled ? 'Pause' : 'Turn on'}</button>
                {s.enabled && <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void syncNow(s)}>{busy === `sync:${s.id}` ? 'Syncing…' : 'Sync'}</button>}
                <ConfirmButton className="icon-btn" confirm="Disconnect?" onConfirm={() => void run('del', async () => { await deleteSheetSync(s.id); refresh() }, 'Sheet disconnected')}><Trash2 size={16} aria-label="Disconnect" /></ConfirmButton>
              </li>
            ))}
          </ul>
        )}
      {adding && <AddSync onClose={() => setAdding(false)} />}
    </section>
  )
}
