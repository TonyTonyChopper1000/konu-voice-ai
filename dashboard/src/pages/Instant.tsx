// Instant leads: every new lead is called within a minute, while their interest is fresh.
import { Plus, RotateCcw, Timer, Trash2, X, Zap } from 'lucide-react'
import { useState } from 'react'
import { CallDrawer } from '../app/calls'
import { Empty, Failed, Loading } from '../app/states'
import { Drawer, Field, Switch, useAction } from '../app/ui'
import { useAgents } from '../lib/agents'
import { ago, duration, showDateTime } from '../lib/format'
import { showPhone } from '../lib/phone'
import { useOnline } from '../lib/queries'
import { cancelQueued, deleteLeadSource, instantStats, retryNow, saveLeadSource, SOURCE_KINDS, useInstantFeed, useLeadSources, useQueueRefresh, type FeedItem, type LeadSource } from '../lib/queue'
import { go, Link } from '../lib/router'

const STATUS: Record<FeedItem['status'], string> = { pending: 'Waiting', dialling: 'Calling', done: 'Reached', failed: 'Not reached', canceled: 'Cancelled' }
const REASON: Record<string, string> = { new_lead: 'New lead', callback: 'Callback', whatsapp_reply: 'WhatsApp reply' }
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
            <p className="notice-line bad pad-x top-gap">No instant caller is live, so new leads are saved but not called. <Link to="/agents/new" className="link">Create one</Link> from the "New-lead instant caller" template, or publish an existing one.</p>
          )}
          <section className="part tiles" aria-label="Today">
            <Tile label="New leads today" value={stats.leads} />
            <Tile label={`Called within ${target}s`} value={stats.dialled ? `${Math.round((stats.within / stats.dialled) * 100)}%` : '—'} hint={`${stats.within} of ${stats.dialled}`} />
            <Tile label="Typical speed" value={stats.median === null ? '—' : duration(stats.median)} hint="median, first dial" />
            <Tile label="Answered" value={stats.answered} />
            <Tile label="Qualified" value={stats.qualified} />
            <Tile label="Never reached" value={stats.neverReached} warn={stats.neverReached > 0} />
          </section>

          <section className="part panel" aria-labelledby="queue-h">
            <h2 id="queue-h"><Timer size={17} aria-hidden="true" /> In the queue <span className="muted">{queue.length}</span></h2>
            {feed.isPending ? <Loading rows={3} /> : feed.isError ? <Failed what="the queue" retry={() => feed.refetch()} />
              : queue.length === 0 ? <p className="muted">Nobody waiting. New leads are called as soon as they arrive; retries and callbacks wait here for their time.</p>
              : <QueueList rows={queue} />}
          </section>

          <section className="part panel flush-x" aria-labelledby="recent-h">
            <h2 id="recent-h" className="pad-x">Last 7 days</h2>
            {feed.isPending ? <Loading rows={4} /> : recent.length === 0 ? <p className="muted pad-x">No instant leads yet. They arrive through n8n from Meta, Google, the website and WhatsApp.</p> : (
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

          <Sources />
        </>
      )}
      {openCall && <CallDrawer id={openCall} onClose={() => setOpenCall(null)} />}
    </div>
  )
}

function Tile({ label, value, hint, warn }: { label: string; value: string | number; hint?: string; warn?: boolean }) {
  return <div className="tile" data-warn={warn || undefined}><span className="muted small">{label}</span><b className="num">{value}</b>{hint && <small className="muted">{hint}</small>}</div>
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
      <div className="row between">
        <h2 id="sources-h">Lead sources</h2>
        <button type="button" className="btn btn-small" onClick={() => setEditing({ kind: 'meta', name: 'Meta lead ads', enabled: true, agent_id: null })}><Plus size={15} aria-hidden="true" />Add source</button>
      </div>
      <p className="muted small">Leads arrive through n8n (Meta and Google lead forms, the website, WhatsApp). Choose which agent calls each source; without one, any live instant caller that takes that source does.</p>
      {sources.isPending ? <Loading rows={2} /> : (sources.data ?? []).length === 0 ? <p className="muted">No sources set. Leads from every source go to your live instant caller.</p> : (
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
            <Switch label="Call leads from this source" checked={editing.enabled ?? true} onChange={(v) => setEditing({ ...editing, enabled: v })} />
          </div>
        </Drawer>
      )}
    </section>
  )
}
