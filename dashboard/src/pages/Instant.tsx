// Instant leads: every new lead is called within a minute, while their interest is fresh.
import { History, Inbox, Plus, Radio, RotateCcw, Timer, Trash2, X, Zap } from 'lucide-react'
import { useState } from 'react'
import { CallDrawer } from '../app/calls'
import { Kpi } from '../app/charts'
import { Alert, SectionHead } from '../app/kit'
import { AdCampaignsPanel } from '../app/AdCampaigns'
import { SheetSyncsPanel } from '../app/SheetSyncs'
import { Empty, Failed, Loading } from '../app/states'
import { Drawer, Field, Switch, useAction } from '../app/ui'
import { useAgents } from '../lib/agents'
import { ago, duration, showDateTime } from '../lib/format'
import { showPhone } from '../lib/phone'
import { useOnline } from '../lib/queries'
import { cancelQueued, deleteLeadSource, instantStats, retryNow, saveLeadSource, SOURCE_KINDS, useInstantFeed, useLeadSources, useQueueRefresh, type FeedItem, type LeadSource } from '../lib/queue'
import { go, Link } from '../lib/router'

const STATUS: Record<FeedItem['status'], string> = { pending: 'Waiting', dialling: 'Calling', done: 'Reached', failed: 'Not reached', canceled: 'Cancelled' }
const REASON: Record<string, string> = { new_lead: 'New lead', callback: 'Callback', whatsapp_reply: 'WhatsApp reply', missed_call: 'Missed call', 'follow_up:post_visit': 'After-visit call', 'follow_up:nurture': 'Nurture call', 'follow_up:manual': 'Follow-up', 'follow_up:price_change': 'Price or new match' }
const sourceName = (s: string | null) => SOURCE_KINDS.find((k) => k.id === s)?.name ?? (s ? s.replace(/_/g, ' ') : '—')

export function InstantPage() {
  const online = useOnline()
  const feed = useInstantFeed()
  const agents = useAgents()
  const [openCall, setOpenCall] = useState<string | null>(null)
  const target = 60 // seconds: the speed-to-lead goal
  const stats = instantStats(feed.data ?? [], target)
  const queue = (feed.data ?? []).filter((r) => r.status === 'pending' || r.status === 'dialling').sort((a, b) => Date.parse(a.next_attempt_at) - Date.parse(b.next_attempt_at))
  const recent = (feed.data ?? []).filter((r) => r.status !== 'pending' && r.status !== 'dialling').slice(0, 100)
  const liveInstant = (agents.data ?? []).filter((a) => a.job === 'instant' && a.status === 'live' && a.taking_calls)

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Instant leads</h1>
          <p>A new lead from an ad, the website or WhatsApp is called within seconds. Missed ones are retried on the agent's schedule, inside the calling window.</p>
        </div>
      </header>
      {!online ? <section className="part"><Empty icon={Zap} title="Not connected" text="Sign in to see instant leads." /></section> : (
        <>
          {agents.data && liveInstant.length === 0 && (
            <Alert tone="danger" title="No instant caller is live" action={<Link to="/agents/new" className="btn btn-primary"><Plus size={16} aria-hidden="true" />Create instant caller</Link>}>
              New leads are saved but not called. Create one from the "New-lead instant caller" template, or publish an existing one.
            </Alert>
          )}
          <section className="part" aria-label="Today">
            <div className="kpi-row">
              <Kpi label="New leads today" value={stats.leads} />
              <Kpi label={`Called within ${target}s`} value={`${stats.dialled ? Math.round((stats.within / stats.dialled) * 100) : 0}%`} hint={`${stats.within} of ${stats.dialled}`} />
              <Kpi label="Typical speed" value={stats.median === null ? '' : duration(stats.median)} pending={stats.median === null ? 'Shows after the first call' : undefined} hint="median, first dial" />
              <Kpi label="Answered" value={stats.answered} />
              <Kpi label="Qualified" value={stats.qualified} />
              <Kpi label="Never reached" value={stats.neverReached} />
            </div>
          </section>

          <div className="part card-pair">
          <section className="card-box" aria-labelledby="queue-h">
            <SectionHead id="queue-h" icon={Timer} title="In the queue" count={queue.length} />
            {feed.isPending ? <Loading rows={3} /> : feed.isError ? <Failed what="the queue" retry={() => feed.refetch()} />
              : queue.length === 0 ? <Empty size="inline" icon={Inbox} title="Nobody waiting" text="New leads are called as soon as they arrive; retries and callbacks wait here for their time." />
              : <QueueList rows={queue} />}
          </section>

          <section className="card-box flush" aria-labelledby="recent-h">
            <div className="card-box-head"><SectionHead id="recent-h" icon={History} title="Last 7 days" count={recent.length} /></div>
            {feed.isPending ? <Loading rows={4} /> : recent.length === 0 ? <Empty size="inline" icon={History} title="No instant leads yet" text="They arrive from Meta, Google, the website and WhatsApp." /> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Arrived</th><th>Who</th><th>Source</th><th>Agent</th><th>Speed</th><th>Tries</th><th>Result</th></tr></thead>
                  <tbody>
                    {recent.map((r) => (
                      <tr key={r.id} onClick={() => r.last_call_id && setOpenCall(r.last_call_id)}>
                        <td className="nowrap" title={showDateTime(r.received_at)}>{ago(r.received_at)}</td>
                        <td><button type="button" className="row-open" onClick={(e) => { e.stopPropagation(); go(`/leads/${r.lead_id}`) }}><span className="who"><b>{r.lead_name || showPhone(r.phone)}</b>{r.lead_name && <small className="muted num">{showPhone(r.phone)}</small>}</span></button></td>
                        <td>{sourceName(r.source)}{r.reason !== 'new_lead' && <small className="muted"> · {REASON[r.reason] ?? r.reason}</small>}</td>
                        <td>{r.agent_name ?? '—'}</td>
                        <td className="num">{r.speed_s === null ? '—' : <span className={r.speed_s <= target ? 'good-text' : 'warn-text'}>{duration(r.speed_s)}</span>}</td>
                        <td className="num">{r.attempts}</td>
                        <td><span className="badge" data-kind={r.status === 'done' ? (r.call_outcome === 'qualified' ? 'positive' : undefined) : r.status === 'failed' ? 'negative' : 'muted'}>{r.status === 'done' && r.call_outcome ? r.call_outcome.replace(/_/g, ' ') : STATUS[r.status]}</span>{r.error && r.status !== 'done' && <small className="muted"> {r.error}</small>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          </div>

          <Sources />
          <AdCampaignsPanel />
          <SheetSyncsPanel />
        </>
      )}
      {openCall && <CallDrawer id={openCall} onClose={() => setOpenCall(null)} />}
    </div>
  )
}

function QueueList({ rows }: { rows: FeedItem[] }) {
  const refresh = useQueueRefresh()
  const { busy, run } = useAction()
  return (
    <ul className="queue">
      {rows.map((r) => {
        const due = Date.parse(r.next_attempt_at) <= Date.now()
        return (
          <li key={r.id}>
            <span className="queue-who">
              <button type="button" className="link" onClick={() => go(`/leads/${r.lead_id}`)}><b>{r.lead_name || showPhone(r.phone)}</b></button>
              <small className="muted">{REASON[r.reason] ?? r.reason} · {sourceName(r.source)} · {r.agent_name ?? 'no agent'} · {r.status === 'dialling' ? 'calling now' : due ? 'next free line' : `at ${showDateTime(r.next_attempt_at)}`}{r.attempts ? ` · try ${r.attempts + (r.status === 'dialling' ? 0 : 1)}` : ''}</small>
              {r.error && <small className="warn-text">{r.error}</small>}
            </span>
            {r.status === 'pending' && (
              <>
                <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run('now', async () => { const res = await retryNow(r.id); refresh(); if (!res.ok) throw new Error(res.error ?? 'Could not dial now') }, 'Calling now')}><RotateCcw size={14} aria-hidden="true" />Call now</button>
                <button type="button" className="icon-btn" aria-label="Cancel" title="Cancel" disabled={busy !== null} onClick={() => void run('cancel', async () => { await cancelQueued(r.id); refresh() }, 'Taken out of the queue')}><X size={16} /></button>
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Sources() {
  const sources = useLeadSources()
  const agents = useAgents()
  const refresh = useQueueRefresh()
  const { busy, run } = useAction()
  const [editing, setEditing] = useState<(Partial<LeadSource> & { kind: string; name: string }) | null>(null)
  const live = (agents.data ?? []).filter((a) => a.status !== 'archived')
  return (
    <section className="part panel" aria-labelledby="sources-h">
      <div className="intro-row">
        <div>
          <SectionHead id="sources-h" icon={Radio} title="Lead sources" count={sources.data?.length} />
          <p className="muted">Leads arrive from Meta and Google lead forms, the website and WhatsApp. Choose which agent calls each source; without one, any live instant caller that takes that source does.</p>
        </div>
        <button type="button" className="btn" onClick={() => setEditing({ kind: 'meta', name: 'Meta lead ads', enabled: true, agent_id: null, retry_policy: { mode: 'daily', days: 4 } })}><Plus size={15} aria-hidden="true" />Add source</button>
      </div>
      {sources.isPending ? <Loading rows={2} /> : (sources.data ?? []).length === 0 ? <p className="muted top-gap">No sources set yet, so leads from every source go to your live instant caller.</p> : (
        <ul className="queue">
          {sources.data!.map((s) => (
            <li key={s.id} data-done={!s.enabled || undefined}>
              <span className="queue-who"><b>{s.name}</b><small className="muted">{sourceName(s.kind)} · {live.find((a) => a.id === s.agent_id)?.name ?? 'any instant caller'} · {s.last_event_at ? `last lead ${ago(s.last_event_at)}` : 'no leads yet'}</small></span>
              {!s.enabled && <span className="badge">Off</span>}
              <button type="button" className="btn btn-small" onClick={() => setEditing(s)}>Edit</button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <Drawer title={editing.id ? 'Edit source' : 'Add a source'} onClose={() => setEditing(null)} foot={
          <div className="row between">
            {editing.id ? <button type="button" className="btn btn-small" onClick={() => void run('del', async () => { await deleteLeadSource(editing.id!); refresh(); setEditing(null) }, 'Source removed')}><Trash2 size={15} aria-hidden="true" />Remove</button> : <span />}
            <button type="button" className="btn btn-primary" disabled={busy !== null || !editing.name.trim()} onClick={() => void run('save', async () => { await saveLeadSource({ ...editing, name: editing.name.trim() }); refresh(); setEditing(null) }, 'Source saved')}>Save</button>
          </div>
        }>
          <div className="stack gap">
            <Field label="Kind">{(id) => (
              <select id={id} value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value, name: editing.id ? editing.name : SOURCE_KINDS.find((k) => k.id === e.target.value)?.name ?? editing.name })}>
                {SOURCE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            )}</Field>
            <Field label="Name" hint="e.g. IRA Moonglade Facebook campaign">{(id) => <input id={id} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />}</Field>
            <Field label="Agent who calls these leads">{(id) => (
              <select id={id} value={editing.agent_id ?? ''} onChange={(e) => setEditing({ ...editing, agent_id: e.target.value || null })}>
                <option value="">Any live instant caller</option>
                {live.map((a) => <option key={a.id} value={a.id}>{a.name}{a.status !== 'live' ? ` (${a.status})` : ''}</option>)}
              </select>
            )}</Field>
            <Field label="When a lead does not answer" hint="A requested callback always replaces these tries.">{(id) => (
              <select id={id} value={editing.retry_policy?.mode === 'daily' ? String(editing.retry_policy.days) : 'agent'}
                onChange={(e) => setEditing({ ...editing, retry_policy: e.target.value === 'agent' ? { mode: 'agent' } : { mode: 'daily', days: Number(e.target.value) } })}>
                <option value="agent">Retry on the agent's schedule</option>
                {[2, 3, 4, 5].map((n) => <option key={n} value={n}>Once a day for {n} calling days{n === 4 ? ' (recommended for ads)' : ''}</option>)}
              </select>
            )}</Field>
            <Switch label="Call leads from this source" checked={editing.enabled ?? true} onChange={(v) => setEditing({ ...editing, enabled: v })} />
          </div>
        </Drawer>
      )}
    </section>
  )
}
