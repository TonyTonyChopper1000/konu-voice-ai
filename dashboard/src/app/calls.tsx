// Shared by Conversations, Incoming calls and the lead drawer: the call table, the call drawer,
// the outcome badge and "call now".
import { ArrowDownLeft, ArrowUpRight, Ban, Check, Flag, FlaskConical, Mic, PhoneCall, PhoneMissed, User } from 'lucide-react'
import { waveBars } from '../lib/wave'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useAgents, useOutcomes } from '../lib/agents'
import { dispatch } from '../lib/calls'
import { ago, duration, showDateTime, showTime } from '../lib/format'
import { showPhone } from '../lib/phone'
import { recordingLink, setDnc, stageName, updateCall, useCall, useResultsRefresh, type CallStatus, type FeedRow, type Turn } from '../lib/results'
import { Link } from '../lib/router'
import { Failed, Loading } from './states'
import { Drawer, useAction, useToast } from './ui'

export const STATUS_NAME: Record<CallStatus, string> = {
  queued: 'Dialling', ringing: 'Ringing', in_progress: 'Live', completed: 'Completed', no_answer: 'No answer', busy: 'Busy', failed: 'Failed', canceled: 'Cancelled',
}
const REASONS: Record<string, string> = {
  no_free_line: 'All 4 lines were busy',
  no_agent_for_number: 'No agent answers this number',
}
/** An end reason in words: known codes get a sentence, anything else is shown as it came. */
export const reason = (r: string) => REASONS[r] ?? r.replace(/_/g, ' ')
const today = (iso: string) => new Date(iso).toDateString() === new Date().toDateString()
export const when = (iso: string) => (today(iso) ? showTime(iso) : showDateTime(iso))

/** The outcome if there is one, else the call's status. Coloured by the outcome's kind. */
export function OutcomeBadge({ row }: { row: Pick<FeedRow, 'outcome' | 'status'> }) {
  const outcomes = useOutcomes()
  const o = outcomes.data?.find((x) => x.key === row.outcome)
  if (o) return <span className="badge" data-kind={o.kind}>{o.label}</span>
  return <span className="badge" data-status={row.status === 'in_progress' ? 'live' : undefined} data-kind={['no_answer', 'busy', 'failed', 'canceled'].includes(row.status) ? 'muted' : undefined}>{STATUS_NAME[row.status]}</span>
}

export function Who({ row }: { row: Pick<FeedRow, 'lead_name' | 'phone' | 'lead_hot'> }) {
  return (
    <span className="who">
      <b>{row.lead_name || showPhone(row.phone) || 'Unknown'}</b>
      {row.lead_name && <small className="muted num">{showPhone(row.phone)}</small>}
      {row.lead_hot && <span className="hot" title="Hot lead">Hot</span>}
    </span>
  )
}

export function CallsTable({ rows, onOpen, openId, showAgent = true }: { rows: FeedRow[]; onOpen: (id: string) => void; openId?: string | null; showAgent?: boolean }) {
  return (
    <div className="table-wrap">
      <table className="table calls-table">
        <thead><tr><th>When</th><th>Who</th><th><span className="sr-only">Direction</span></th>{showAgent && <th>Agent</th>}<th>Length</th><th>Result</th><th>Summary</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-open={r.id === openId || undefined} data-missed={['no_answer', 'busy', 'failed', 'canceled'].includes(r.status) || undefined}
              onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button')) onOpen(r.id) }}>
              <td className="nowrap" title={showDateTime(r.at)}>{when(r.at)}</td>
              <td><button type="button" className="row-open" onClick={() => onOpen(r.id)}><Who row={r} /></button></td>
              <td>{r.direction === 'inbound' ? <ArrowDownLeft size={16} aria-label="Incoming" className="dir-in" /> : <ArrowUpRight size={16} aria-label="Outgoing" className="dir-out" />}{r.dry_run && <FlaskConical size={14} aria-label="Test call" className="muted" />}</td>
              {showAgent && <td>{r.agent_name ?? <span className="muted">—</span>}</td>}
              <td className="num nowrap">{r.duration_s ? duration(r.duration_s) : <span className="muted">—</span>}</td>
              <td className="nowrap"><OutcomeBadge row={r} />{!r.reviewed && r.answered_at && <span className="dot-new" title="Not reviewed yet" />}</td>
              <td className="summary-cell"><span className="clamp">{r.summary ?? (r.end_reason ? <span className="muted">{reason(r.end_reason)}</span> : '')}</span>{r.has_recording && <Mic size={13} aria-label="Recorded" className="muted" />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Pager({ page, total, size, onPage }: { page: number; total: number; size: number; onPage: (p: number) => void }) {
  const last = Math.max(0, Math.ceil(total / size) - 1)
  if (total <= size) return null
  return (
    <nav className="pager" aria-label="Pages">
      <button type="button" className="btn btn-small" disabled={page === 0} onClick={() => onPage(page - 1)}>Newer</button>
      <span className="muted">{page * size + 1}–{Math.min(total, (page + 1) * size)} of {total}</span>
      <button type="button" className="btn btn-small" disabled={page >= last} onClick={() => onPage(page + 1)}>Older</button>
    </nav>
  )
}

/** Choose a live agent and call this person now. The console's usual checks still apply (DNC, window, 4 lines). */
export function CallNow({ phone, leadId, preferAgent, compact }: { phone: string | null; leadId?: string | null; preferAgent?: string | null; compact?: boolean }) {
  const agents = useAgents()
  const toast = useToast()
  const { busy, run } = useAction()
  const live = (agents.data ?? []).filter((a) => a.status === 'live' && a.taking_calls)
  const [agent, setAgent] = useState('')
  const chosen = agent || (live.find((a) => a.id === preferAgent) ?? live.find((a) => a.job !== 'inbound') ?? live[0])?.id || ''
  if (!phone) return null
  if (!live.length) return <p className="muted small">No live agent to call with. Publish an agent and turn on Taking calls.</p>
  return (
    <div className={compact ? 'call-now is-compact' : 'call-now'}>
      {live.length > 1 && (
        <select aria-label="Agent to call with" value={chosen} onChange={(e) => setAgent(e.target.value)}>
          {live.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      )}
      <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run('call', async () => {
        const r = await dispatch('call', { agent_id: chosen, phone, lead_id: leadId ?? null })
        if (!r.ok) throw new Error(r.error ?? 'The call could not be started.')
        toast(`Calling ${showPhone(phone)}${live.length > 1 ? ` with ${live.find((a) => a.id === chosen)?.name}` : ''}`)
      })}>
        <PhoneCall size={15} aria-hidden="true" />{busy ? 'Calling…' : compact ? 'Call' : 'Call now'}
      </button>
    </div>
  )
}

function Recording({ call }: { call: { id: string; recording_path: string | null; recording_url: string | null } }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setSrc(undefined)
    void recordingLink(call).then((s) => { if (live) setSrc(s) })
    return () => { live = false }
  }, [call.id, call.recording_path, call.recording_url]) // eslint-disable-line react-hooks/exhaustive-deps -- call identity changes every render
  if (!call.recording_path && !call.recording_url) return null
  if (src === undefined) return <p className="muted small">Loading the recording…</p>
  if (!src) return <p className="muted small">The recording could not be opened.</p>
  return <Player id={call.id} src={src} />
}

function Player({ id, src }: { id: string; src: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const bars = useMemo(() => waveBars(id), [id])
  const seek = (e: MouseEvent<HTMLDivElement>) => {
    const a = audio.current
    if (!a || !a.duration) return
    const r = e.currentTarget.getBoundingClientRect()
    a.currentTime = ((e.clientX - r.left) / r.width) * a.duration
  }
  return (
    <div className="player" data-playing={playing || undefined}>
      <div className="player-wave" aria-hidden="true" onClick={seek}>
        {bars.map((b, i) => <i key={i} style={{ height: `${b * 100}%`, animationDelay: `${(i % 8) * -0.12}s` }} data-done={i / bars.length < at || undefined} />)}
      </div>
      <audio ref={audio} className="audio" controls preload="metadata" src={src}
        onTimeUpdate={(e) => { const a = e.currentTarget; setAt(a.duration ? a.currentTime / a.duration : 0) }}
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}><track kind="captions" /></audio>
    </div>
  )
}

const speakerOf = (t: Turn) => (t.speaker ?? t.role ?? '').toLowerCase()
const isAgent = (t: Turn) => /agent|assistant|ai|bot/.test(speakerOf(t))

export function CallDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const call = useCall(id)
  const refresh = useResultsRefresh()
  const { busy, run } = useAction()
  const [notes, setNotes] = useState<string | null>(null)
  const c = call.data
  const title = c ? (c.lead_name || showPhone(c.phone) || 'Call') : 'Call'
  const insights = c?.insights ?? {}
  const extracted = Object.entries(c?.extracted ?? {}).filter(([, v]) => v !== null && v !== '' && v !== undefined)

  return (
    <Drawer title={title} onClose={onClose} wide>
      {call.isPending ? <Loading rows={5} /> : call.isError ? <Failed what="this call" retry={() => call.refetch()} /> : !c ? <p className="muted">This call no longer exists.</p> : (
        <div className="call-detail">
          <header className="call-head">
            <p className="row">
              {c.direction === 'inbound' ? <span className="way dir-in"><ArrowDownLeft size={15} aria-hidden="true" />Incoming</span> : <span className="way dir-out"><ArrowUpRight size={15} aria-hidden="true" />Outgoing</span>}
              <OutcomeBadge row={c} />
              {c.dry_run && <span className="badge"><FlaskConical size={12} aria-hidden="true" /> Test call</span>}
            </p>
            <p className="muted">{showDateTime(c.at)}{c.duration_s ? ` · ${duration(c.duration_s)}` : ''}{c.agent_name ? ` · ${c.agent_name}` : ''}{c.number_label ? ` · ${c.number_label}` : ''}</p>
            <p className="num">{showPhone(c.phone)}{c.lead_stage ? ` · ${stageName(c.lead_stage)}` : ''}</p>
          </header>

          <div className="row">
            <button type="button" className="btn btn-small" aria-pressed={c.reviewed} disabled={busy !== null} onClick={() => void run('rev', async () => { await updateCall(c.id, { reviewed: !c.reviewed }); refresh() })}>
              <Check size={15} aria-hidden="true" />{c.reviewed ? 'Reviewed' : 'Mark reviewed'}
            </button>
            <button type="button" className="btn btn-small" aria-pressed={c.flagged_for_training} disabled={busy !== null} onClick={() => void run('flag', async () => { await updateCall(c.id, { flagged_for_training: !c.flagged_for_training }); refresh() }, c.flagged_for_training ? undefined : 'Flagged for training')}>
              <Flag size={15} aria-hidden="true" />{c.flagged_for_training ? 'Flagged for training' : 'Flag for training'}
            </button>
            {c.lead_id && <Link to={`/leads/${c.lead_id}`} className="btn btn-small"><User size={15} aria-hidden="true" />Open lead</Link>}
            {!c.dry_run && <CallNow phone={c.phone} leadId={c.lead_id} preferAgent={c.agent_id} />}
          </div>

          <Recording call={c} />

          {c.summary && <section><h3>Summary</h3><p>{c.summary}</p></section>}
          {!c.summary && c.end_reason && <p className="notice-line"><PhoneMissed size={15} aria-hidden="true" /> {reason(c.end_reason)}</p>}

          {extracted.length > 0 && (
            <section><h3>Captured</h3>
              <dl className="kv">{extracted.map(([k, v]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd></div>)}</dl>
            </section>
          )}

          {Object.keys(insights).length > 0 && (
            <section><h3>Insights</h3>
              <dl className="kv">
                {Object.entries(insights).map(([k, v]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{Array.isArray(v) ? v.join(' · ') : typeof v === 'object' && v ? JSON.stringify(v) : String(v)}</dd></div>)}
              </dl>
            </section>
          )}

          <section>
            <h3>What was said</h3>
            {c.transcript?.length ? (
              <ol className="transcript">
                {c.transcript.map((t, i) => (
                  <li key={i} data-who={isAgent(t) ? 'agent' : 'caller'}>
                    <span className="by">{isAgent(t) ? (c.agent_name ?? 'Agent') : (c.lead_name ?? 'Caller')}{t.start_s != null && <small> {duration(t.start_s)}</small>}</span>
                    <span lang={t.lang}>{t.text}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="muted">{c.answered_at ? 'No transcript yet. It arrives a minute or two after the call ends.' : 'Nobody spoke on this call.'}</p>}
          </section>

          <section>
            <h3><label htmlFor="call-notes">Notes</label></h3>
            <textarea id="call-notes" rows={3} value={notes ?? c.notes ?? ''} onChange={(e) => setNotes(e.target.value)} placeholder="Anything worth remembering about this call" />
            {notes !== null && notes !== (c.notes ?? '') && (
              <div className="row"><button type="button" className="btn btn-small btn-primary" disabled={busy !== null} onClick={() => void run('notes', async () => { await updateCall(c.id, { notes: notes.trim() || null }); setNotes(null); refresh() }, 'Note saved')}>Save note</button></div>
            )}
          </section>

          {!c.dry_run && c.phone && (
            <section className="danger-zone">
              <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => { if (window.confirm(`Never call ${showPhone(c.phone)} again?`)) void run('dnc', async () => { await setDnc(c.phone!, true, 'Added from a call'); refresh() }, 'Added to the do-not-call list') }}>
                <Ban size={15} aria-hidden="true" />Add to do-not-call
              </button>
            </section>
          )}
          <p className="muted small">Call {c.id.slice(0, 8)} · attempt {c.attempt}{c.cost_inr != null ? ` · ₹${c.cost_inr}` : ''} · {ago(c.at)}</p>
        </div>
      )}
    </Drawer>
  )
}

