// Leads: a pipeline by stage, or a list. Open one for everything about them.
import { Ban, Download, Flame, LayoutGrid, List, MessageCircle, Plus, Search, Users } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { useMotionLevel } from '../lib/motionPref'
import { useEffect, useState } from 'react'
import { CallDrawer, CallsTable, CallNow, Pager, when } from '../app/calls'
import { Why } from '../app/kit'
import { Empty, Failed, Loading } from '../app/states'
import { Drawer, Field, Switch, useAction, useToast } from '../app/ui'
import { useProjects } from '../lib/agents'
import { ago, showDateTime } from '../lib/format'
import { showPhone, toE164 } from '../lib/phone'
import { useOnline } from '../lib/queries'
import {
  addLeadNote, createLead, downloadCsv, exportLeads, PAGE, setDnc, STAGES, stageName, updateLead, useLead, useLeadBoard, useLeadList, useLeadSources,
  LEADS_KEY, useResultsRefresh, useStageCounts, type Lead, type LeadFilter, type LeadStage,
} from '../lib/results'
import { go } from '../lib/router'

const captured = (l: Lead, ...keys: string[]) => keys.map((k) => l.captured?.[k]).find((v) => v !== undefined && v !== null && v !== '') as string | undefined

function LeadCard({ l, onOpen }: { l: Lead; onOpen: () => void }) {
  const budget = captured(l, 'budget_range', 'budget')
  const config = captured(l, 'configuration')
  return (
    <button type="button" className="lead-card" onClick={onOpen} draggable onDragStart={(e) => { e.dataTransfer.setData('text/konu-lead', JSON.stringify({ id: l.id, from: l.stage })); e.dataTransfer.effectAllowed = 'move' }} data-hot={l.is_hot || undefined} data-dnc={l.dnc || undefined}>
      <span className="lead-card-top"><b>{l.name || showPhone(l.phone)}</b>{l.is_hot && <Flame size={14} aria-label="Hot" className="hot-icon" />}{l.dnc && <Ban size={14} aria-label="Do not call" className="muted" />}</span>
      {l.name && <span className="muted num small">{showPhone(l.phone)}</span>}
      {(budget || config || l.project) && <span className="small">{[config, budget, l.project?.name].filter(Boolean).join(' · ')}</span>}
      <span className="muted small">{l.next_action ? `${l.next_action}${l.next_action_at ? ` · ${when(l.next_action_at)}` : ''}` : l.last_contacted_at ? `Called ${ago(l.last_contacted_at)}` : `Added ${ago(l.created_at)}`}</span>
    </button>
  )
}

export function LeadsPage({ open }: { open?: string }) {
  const online = useOnline()
  const projects = useProjects()
  const meta = useLeadSources()
  const counts = useStageCounts()
  const { busy, run } = useAction()
  const [view, setView] = useState<'board' | 'list'>(() => (localStorage.getItem('konu-leads-view') === 'list' ? 'list' : 'board'))
  const [f, setF] = useState<LeadFilter>({})
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [adding, setAdding] = useState(false)
  const [showLost, setShowLost] = useState(false)
  useEffect(() => { const t = setTimeout(() => { setF((x) => ({ ...x, q })); setPage(0) }, 300); return () => clearTimeout(t) }, [q])
  useEffect(() => { localStorage.setItem('konu-leads-view', view) }, [view])
  const set = (patch: Partial<LeadFilter>) => { setF((x) => ({ ...x, ...patch })); setPage(0) }
  const board = useLeadBoard({ ...f, stage: '' }, view === 'board')
  const list = useLeadList(f, page, view === 'list')
  const total = Object.values(counts.data ?? {}).reduce((n, c) => n + (c?.leads ?? 0), 0)
  const openLead = (id: string) => go(`/leads/${id}`, true)
  const qc = useQueryClient()
  const toast = useToast()
  const still = useMotionLevel() === 'off'
  const [over, setOver] = useState<LeadStage | null>(null)
  // Drag a card to another column: moved at once on screen, then saved; put back if saving fails.
  const moveLead = async (id: string, from: LeadStage, to: LeadStage) => {
    if (from === to) return
    const key = [...LEADS_KEY, 'board', { ...f, stage: '' }]
    const before = qc.getQueryData<Record<LeadStage, Lead[]>>(key)
    const lead = before?.[from]?.find((x) => x.id === id)
    if (!before || !lead) return
    qc.setQueryData(key, { ...before, [from]: before[from].filter((x) => x.id !== id), [to]: [{ ...lead, stage: to }, ...(before[to] ?? [])] })
    try {
      await updateLead(id, { stage: to })
      toast(`${lead.name || showPhone(lead.phone)} moved to ${stageName(to)}`)
    } catch (e) {
      qc.setQueryData(key, before)
      toast(`Could not move the lead: ${e instanceof Error ? e.message : 'try again'}`, 'bad')
    } finally {
      void qc.invalidateQueries({ queryKey: LEADS_KEY })
    }
  }

  const exportNow = () => run('csv', async () => {
    const rows = await exportLeads(f)
    downloadCsv(`konu-leads-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Name', 'Phone', 'Email', 'Stage', 'Hot', 'Project', 'Source', 'Owner', 'Budget', 'Configuration', 'Next action', 'Next action at (IST)', 'Last called (IST)', 'DNC', 'Notes'],
      rows.map((l) => [l.name, showPhone(l.phone), l.email, stageName(l.stage), l.is_hot ? 'yes' : '', l.project?.name, l.source, l.assigned_to, captured(l, 'budget_range', 'budget'), captured(l, 'configuration'),
        l.next_action, l.next_action_at && showDateTime(l.next_action_at), l.last_contacted_at && showDateTime(l.last_contacted_at), l.dnc ? 'yes' : '', l.notes]))
  })

  const filtered = Boolean(f.q || f.project || f.source || f.hot || f.owner)
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Leads</h1>
          <p>{total ? `${total} lead${total === 1 ? '' : 's'}. ` : ''}Every person who called or was called, moving from new to booked. Calls move them forward on their own; you can move them too.</p>
        </div>
        <div className="head-actions">
          <Why why={online && !total && 'No leads to export'}><button type="button" className="btn" disabled={!online || busy !== null || !total} onClick={() => void exportNow()}><Download size={16} aria-hidden="true" />{busy ? 'Exporting…' : 'Export CSV'}</button></Why>
          <button type="button" className="btn btn-primary" disabled={!online} onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" />Add lead</button>
        </div>
      </header>
      {!online ? <section className="part"><Empty icon={Users} title="Not connected" text="Sign in to see leads." /></section> : (
        <>
          <div className="toolbar">
            <div className="tabs" role="tablist" aria-label="View">
              <button type="button" role="tab" aria-selected={view === 'board'} onClick={() => setView('board')}><LayoutGrid size={15} aria-hidden="true" />Pipeline</button>
              <button type="button" role="tab" aria-selected={view === 'list'} onClick={() => setView('list')}><List size={15} aria-hidden="true" />List</button>
            </div>
            <label className="search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search leads</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or email" /></label>
            <select aria-label="Project" value={f.project ?? ''} onChange={(e) => set({ project: e.target.value })}>
              <option value="">Every project</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select aria-label="Source" value={f.source ?? ''} onChange={(e) => set({ source: e.target.value })}>
              <option value="">Every source</option>{(meta.data?.sources ?? []).map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
            </select>
            {(meta.data?.owners.length ?? 0) > 0 && (
              <select aria-label="Owner" value={f.owner ?? ''} onChange={(e) => set({ owner: e.target.value })}>
                <option value="">Anyone</option>{meta.data!.owners.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            )}
            <label className="chip-toggle"><input type="checkbox" checked={Boolean(f.hot)} onChange={(e) => set({ hot: e.target.checked })} /><span aria-hidden="true">🔥</span>Hot only</label>
            {view === 'list' && (
              <select aria-label="Stage" value={f.stage ?? ''} onChange={(e) => set({ stage: e.target.value as LeadStage | '' })}>
                <option value="">Every stage</option>{STAGES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
          </div>

          {view === 'board' ? (
            <section className="part flush">
              {board.isPending ? <Loading rows={5} /> : board.isError ? <Failed what="the leads" retry={() => board.refetch()} />
                : total === 0 && !filtered ? <Empty icon={Users} title="No leads yet" text="Leads arrive from calls, Meta and Google ads, and your website forms. You can also add one." action={<button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>Add lead</button>} />
                : (
                  <>
                    <div className="pipeline" role="list">
                      {STAGES.filter((s) => s.id !== 'lost' || showLost).map((s) => {
                        const rows = board.data[s.id] ?? []
                        const n = filtered ? rows.length : counts.data?.[s.id]?.leads ?? rows.length
                        return (
                          <section key={s.id} className="stage-col" data-stage={s.id} data-over={over === s.id || undefined} role="listitem" aria-label={`${s.name}: ${n}`}
                            onDragOver={(e) => { if (e.dataTransfer.types.includes('text/konu-lead')) { e.preventDefault(); setOver(s.id) } }}
                            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }}
                            onDrop={(e) => { e.preventDefault(); setOver(null); try { const d = JSON.parse(e.dataTransfer.getData('text/konu-lead')) as { id: string; from: LeadStage }; void moveLead(d.id, d.from, s.id) } catch { /* not a lead */ } }}>
                            <header><h2>{s.name}</h2><span className="num muted">{n}{n > rows.length ? ` (showing ${rows.length})` : ''}</span></header>
                            <ul>{rows.map((l) => <motion.li key={l.id} layout={!still} layoutId={still ? undefined : `lead-${l.id}`} transition={{ type: 'spring', stiffness: 500, damping: 40 }}><LeadCard l={l} onOpen={() => openLead(l.id)} /></motion.li>)}</ul>
                            {rows.length === 0 && <p className="muted small none">Nobody here</p>}
                          </section>
                        )
                      })}
                    </div>
                    <button type="button" className="link small lost-toggle" onClick={() => setShowLost((v) => !v)}>{showLost ? 'Hide lost leads' : `Show lost leads (${counts.data?.lost?.leads ?? 0})`}</button>
                  </>
                )}
            </section>
          ) : (
            <section className="part flush">
              {list.isPending ? <Loading rows={6} /> : list.isError ? <Failed what="the leads" retry={() => list.refetch()} />
                : list.data.total === 0 ? <Empty icon={Users} title={filtered || f.stage ? 'No lead matches' : 'No leads yet'} text={filtered || f.stage ? 'Clear a filter or search for something else.' : 'Add one, or wait for the first call.'} />
                : (
                  <>
                    <div className="table-wrap">
                      <table className="table">
                        <thead><tr><th>Name</th><th>Stage</th><th>Project</th><th>Budget</th><th>Source</th><th>Next</th><th>Last called</th></tr></thead>
                        <tbody>
                          {list.data.rows.map((l) => (
                            <tr key={l.id} data-open={l.id === open || undefined} onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button')) openLead(l.id) }}>
                              <td><button type="button" className="row-open" onClick={() => openLead(l.id)}><span className="who"><b>{l.name || showPhone(l.phone)}</b>{l.name && <small className="muted num">{showPhone(l.phone)}</small>}{l.is_hot && <span className="hot">Hot</span>}</span></button></td>
                              <td><span className="badge" data-stage={l.stage}>{stageName(l.stage)}</span></td>
                              <td>{l.project?.name ?? <span className="muted">—</span>}</td>
                              <td>{captured(l, 'budget_range', 'budget') ?? <span className="muted">—</span>}</td>
                              <td>{l.source?.replace(/_/g, ' ') ?? <span className="muted">—</span>}</td>
                              <td>{l.next_action ? `${l.next_action}${l.next_action_at ? ` · ${when(l.next_action_at)}` : ''}` : <span className="muted">—</span>}</td>
                              <td className="nowrap">{l.last_contacted_at ? ago(l.last_contacted_at) : <span className="muted">Never</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <Pager page={page} total={list.data.total} size={PAGE} onPage={setPage} />
                  </>
                )}
            </section>
          )}
        </>
      )}
      {adding && <AddLead onClose={() => setAdding(false)} />}
      {open && online && <LeadDrawer id={open} onClose={() => go('/leads', true)} />}
    </div>
  )
}

function AddLead({ onClose }: { onClose: () => void }) {
  const projects = useProjects()
  const refresh = useResultsRefresh()
  const { busy, run } = useAction()
  const [l, setL] = useState({ phone: '', name: '', email: '', project_id: '', source: 'manual', consent: true })
  const save = () => run('save', async () => {
    const phone = toE164(l.phone)
    if (!phone) throw new Error('Enter a valid Indian mobile number.')
    const id = await createLead({ phone, name: l.name.trim() || undefined, email: l.email.trim() || undefined, project_id: l.project_id || null, source: l.source.trim() || 'manual', consent: l.consent })
    refresh()
    onClose()
    go(`/leads/${id}`, true)
  }, 'Lead added')
  return (
    <Drawer title="Add a lead" onClose={onClose} foot={<button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void save()}>{busy ? 'Saving…' : 'Add lead'}</button>}>
      <form className="stack gap" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="Mobile number">{(id) => <input id={id} type="tel" inputMode="tel" value={l.phone} onChange={(e) => setL({ ...l, phone: e.target.value })} placeholder="98xxxxxxxx" required />}</Field>
        <Field label="Name">{(id) => <input id={id} value={l.name} onChange={(e) => setL({ ...l, name: e.target.value })} />}</Field>
        <Field label="Email">{(id) => <input id={id} type="email" value={l.email} onChange={(e) => setL({ ...l, email: e.target.value })} />}</Field>
        <Field label="Project">{(id) => (
          <select id={id} value={l.project_id} onChange={(e) => setL({ ...l, project_id: e.target.value })}>
            <option value="">Not yet known</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}</Field>
        <Field label="Source" hint="Where they came from, e.g. walk-in, referral, 99acres">{(id) => <input id={id} value={l.source} onChange={(e) => setL({ ...l, source: e.target.value })} />}</Field>
        <Switch label="They agreed to be called" hint="Only call people who agreed. TRAI rules apply." checked={l.consent} onChange={(v) => setL({ ...l, consent: v })} />
      </form>
    </Drawer>
  )
}

function LeadDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const data = useLead(id)
  const projects = useProjects()
  const refresh = useResultsRefresh()
  const toast = useToast()
  const { busy, run } = useAction()
  const [note, setNote] = useState('')
  const [callOpen, setCallOpen] = useState<string | null>(null)
  const d = data.data
  const l = d?.lead
  const patch = (p: Parameters<typeof updateLead>[1], done?: string) => run('patch', async () => { await updateLead(id, p); refresh() }, done)
  const wa = l ? `https://wa.me/${l.phone.replace('+', '')}?text=${encodeURIComponent(`Hi ${l.name ?? ''}, this is Team KONU${l.project ? ` about ${l.project.name}` : ''}. `)}` : ''

  return (
    <Drawer title={l ? (l.name || showPhone(l.phone)) : 'Lead'} onClose={onClose} wide>
      {data.isPending ? <Loading rows={6} /> : data.isError ? <Failed what="this lead" retry={() => data.refetch()} /> : !l ? <p className="muted">This lead no longer exists.</p> : (
        <div className="lead-detail">
          <header className="call-head">
            <p className="num">{showPhone(l.phone)}{l.email ? ` · ${l.email}` : ''}</p>
            <p className="muted">{[l.project?.name, l.source && `from ${l.source.replace(/_/g, ' ')}`, `added ${ago(l.created_at)}`].filter(Boolean).join(' · ')}</p>
            {l.attribution && Object.keys(l.attribution).length > 0 && (
              <p className="muted small">{[l.ad_platform === 'meta' ? 'Meta ad' : l.ad_platform === 'google' ? 'Google ad' : 'Ad',
                l.attribution.campaign_name ?? (l.attribution.campaign_id && `campaign ${l.attribution.campaign_id}`), l.attribution.adset_name ?? (l.attribution.adset_id && `ad set ${l.attribution.adset_id}`),
                l.attribution.ad_id && `ad ${l.attribution.ad_id}`, l.attribution.form_id && `form ${l.attribution.form_id}`].filter(Boolean).join(' · ')}</p>
            )}
            {l.dnc && <p className="notice-line bad"><Ban size={15} aria-hidden="true" /> On the do-not-call list{d.dncEntry?.reason ? `: ${d.dncEntry.reason}` : ''}. No agent will call this number.</p>}
          </header>

          <div className="form-grid">
            <Field label="Stage">{(fid) => (
              <select id={fid} value={l.stage} disabled={busy !== null} onChange={(e) => void patch({ stage: e.target.value as LeadStage }, `Moved to ${stageName(e.target.value)}`)}>
                {STAGES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}</Field>
            <Switch label="Hot lead" checked={l.is_hot} onChange={(v) => void patch({ is_hot: v })} />
            <Field label="Name">{(fid) => <input id={fid} defaultValue={l.name ?? ''} onBlur={(e) => { if (e.target.value.trim() !== (l.name ?? '')) void patch({ name: e.target.value.trim() || null }) }} />}</Field>
            <Field label="Owner" hint="Who on the sales team follows up">{(fid) => <input id={fid} defaultValue={l.assigned_to ?? ''} onBlur={(e) => { if (e.target.value.trim() !== (l.assigned_to ?? '')) void patch({ assigned_to: e.target.value.trim() || null }) }} />}</Field>
            <Field label="Project">{(fid) => (
              <select id={fid} value={l.project_id ?? ''} onChange={(e) => void patch({ project_id: e.target.value || null })}>
                <option value="">Not yet known</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}</Field>
            <Field label="Next step">{(fid) => <input id={fid} defaultValue={l.next_action ?? ''} placeholder="e.g. Share price sheet" onBlur={(e) => { if (e.target.value.trim() !== (l.next_action ?? '')) void patch({ next_action: e.target.value.trim() || null }) }} />}</Field>
            <Field label="When">{(fid) => (
              <input id={fid} type="datetime-local" defaultValue={l.next_action_at ? new Date(new Date(l.next_action_at).getTime() + 330 * 60_000).toISOString().slice(0, 16) : ''}
                onBlur={(e) => { const v = e.target.value ? new Date(`${e.target.value}:00+05:30`).toISOString() : null; if (v !== l.next_action_at) void patch({ next_action_at: v }) }} />
            )}</Field>
          </div>

          <div className="row">
            {!l.dnc && <CallNow phone={l.phone} leadId={l.id} />}
            <a className="btn btn-small" href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={15} aria-hidden="true" />WhatsApp</a>
            <button type="button" className="btn btn-small" onClick={() => { void navigator.clipboard.writeText(`${l.name ?? ''} ${showPhone(l.phone)}`.trim()).then(() => toast('Copied')) }}>Copy number</button>
            <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => { if (l.dnc || window.confirm(`Never call ${showPhone(l.phone)} again?`)) void run('dnc', async () => { await setDnc(l.phone, !l.dnc); refresh() }, l.dnc ? 'Removed from do-not-call' : 'Added to do-not-call') }}>
              <Ban size={15} aria-hidden="true" />{l.dnc ? 'Allow calls again' : 'Do not call'}
            </button>
          </div>

          {Object.keys(l.captured ?? {}).length > 0 && (
            <section><h3>What we know</h3>
              <dl className="kv">{Object.entries(l.captured).filter(([, v]) => v !== null && v !== '').map(([k, v]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}</dd></div>)}</dl>
            </section>
          )}

          <section>
            <h3>Calls <span className="muted">{d.calls.length}</span></h3>
            {d.calls.length ? <CallsTable rows={d.calls} onOpen={setCallOpen} showAgent /> : <p className="muted">No calls yet.</p>}
          </section>

          <section>
            <h3>Timeline</h3>
            <form className="row" onSubmit={(e) => { e.preventDefault(); if (note.trim()) void run('note', async () => { await addLeadNote(id, note); setNote(''); refresh() }) }}>
              <label htmlFor="lead-note" className="sr-only">Add a note</label>
              <input id="lead-note" className="grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note to the timeline" />
              <button type="submit" className="btn btn-small" disabled={!note.trim() || busy !== null}>Add</button>
            </form>
            {d.events.length ? (
              <ol className="timeline-live">
                {d.events.map((e) => (
                  <li key={e.id} data-kind={e.kind}>
                    <time title={showDateTime(e.occurred_at)}>{ago(e.occurred_at)}</time>
                    <span>{e.call_id ? <button type="button" className="link" onClick={() => setCallOpen(e.call_id)}>{e.title}</button> : e.title}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="muted">Nothing has happened yet.</p>}
          </section>
          <p className="muted small">{l.consent ? 'Agreed to be called.' : 'No record of consent to be called.'}</p>
        </div>
      )}
      {callOpen && <CallDrawer id={callOpen} onClose={() => setCallOpen(null)} />}
    </Drawer>
  )
}
