// Incoming calls: who answers each KONU number, the calls that came in, callbacks owed and
// callers who did not get through.
import { Check, Hash, PhoneIncoming, PhoneMissed, Timer } from 'lucide-react'
import { useState } from 'react'
import { CallDrawer, CallNow, CallsTable, Pager, when } from '../app/calls'
import { SectionHead } from '../app/kit'
import { Empty, Failed, Loading } from '../app/states'
import { useAction } from '../app/ui'
import { STATUS_NAME } from '../lib/db'
import { useNumberList } from '../lib/calls'
import { ago, showDateTime } from '../lib/format'
import { showPhone } from '../lib/phone'
import { useOnline } from '../lib/queries'
import { PAGE, updateLead, useCallbacks, useCallFeed, useMissedCallers, useResultsRefresh, type CallFilter } from '../lib/results'
import { go, Link } from '../lib/router'

type Tab = 'all' | 'open' | 'resolved'
const TABS: { id: Tab; name: string; hint: string }[] = [
  { id: 'all', name: 'All', hint: '' },
  { id: 'open', name: 'Open', hint: 'Not reviewed yet. Open a call and mark it reviewed once handled.' },
  { id: 'resolved', name: 'Resolved', hint: '' },
]

export function IncomingPage() {
  const online = useOnline()
  const [openCall, setOpenCall] = useState<string | null>(null)
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Incoming calls</h1>
          <p>Calls to KONU numbers, answered by your receptionist agents. Nobody who rings should be left without a reply.</p>
        </div>
      </header>
      {!online ? <section className="part"><Empty icon={PhoneIncoming} title="Not connected" text="Sign in to see incoming calls." /></section> : (
        <>
          <Routing />
          <div className="part card-pair even">
            <Callbacks />
            <MissedCallers />
          </div>
          <InboundCalls onOpen={setOpenCall} />
        </>
      )}
      {openCall && <CallDrawer id={openCall} onClose={() => setOpenCall(null)} />}
    </div>
  )
}

function Routing() {
  const numbers = useNumberList()
  return (
    <section className="part panel" aria-labelledby="routing-h">
      <SectionHead id="routing-h" icon={Hash} title="Who answers which number" actions={<Link to="/numbers" className="btn btn-small">Manage numbers</Link>} />
      {numbers.isPending ? <Loading rows={2} /> : numbers.isError ? <Failed what="the numbers" retry={() => numbers.refetch()} />
        : numbers.data.length === 0 ? <Empty size="inline" icon={Hash} title="No KONU numbers yet" text="Add one on Numbers & lines, then choose it on an inbound agent's Job tab." action={<Link to="/numbers" className="btn btn-primary">Add a number</Link>} /> : (
          <ul className="routing">
            {numbers.data.map((n) => {
              const a = n.agents[0]
              const ok = n.inbound_enabled && a && a.status === 'live'
              return (
                <li key={n.id} data-ok={ok || undefined}>
                  <span className="routing-num"><b>{n.label}</b><span className="num muted">{showPhone(n.e164)}</span></span>
                  <span aria-hidden="true" className="routing-arrow">→</span>
                  {a ? <Link to={`/agents/${a.id}/job`} className="routing-agent"><b>{a.name}</b><span className="badge" data-status={a.status}>{STATUS_NAME[a.status as keyof typeof STATUS_NAME] ?? a.status}</span></Link>
                    : <span className="warn-text">No agent answers this number</span>}
                  {!n.inbound_enabled && <span className="badge">Incoming off</span>}
                  {n.agents.length > 1 && <span className="warn-text small">{n.agents.length} agents share it; the most recently changed answers</span>}
                </li>
              )
            })}
          </ul>
        )}
    </section>
  )
}

function InboundCalls({ onOpen }: { onOpen: (id: string) => void }) {
  const [tab, setTab] = useState<Tab>('all')
  const [page, setPage] = useState(0)
  const f: CallFilter = { direction: 'inbound', days: 30, ...(tab === 'open' ? { reviewed: false } : tab === 'resolved' ? { reviewed: true } : {}) }
  const feed = useCallFeed(f, page)
  return (
    <section className="part panel flush-x" aria-labelledby="inbound-h">
      <div className="pad-x"><SectionHead id="inbound-h" icon={PhoneIncoming} title="Calls in the last 30 days" count={feed.data?.total} actions={
        <div className="tabs" role="tablist" aria-label="Show">
          {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => { setTab(t.id); setPage(0) }}>{t.name}</button>)}
        </div>} /></div>
      {TABS.find((t) => t.id === tab)!.hint && <p className="muted small pad-x">{TABS.find((t) => t.id === tab)!.hint}</p>}
      {feed.isPending ? <Loading rows={4} /> : feed.isError ? <Failed what="the calls" retry={() => feed.refetch()} />
        : feed.data.total === 0 ? <Empty size="inline" icon={tab === 'open' ? Check : PhoneIncoming} title={tab === 'open' ? 'Nothing open' : 'No incoming calls yet'} text={tab === 'open' ? 'Every incoming call has been reviewed.' : 'Calls to KONU numbers show here once an agent answers them.'} />
        : <><CallsTable rows={feed.data.rows} onOpen={onOpen} /><Pager page={page} total={feed.data.total} size={PAGE} onPage={setPage} /></>}
    </section>
  )
}

function Callbacks() {
  const cbs = useCallbacks()
  const refresh = useResultsRefresh()
  const { run } = useAction()
  const due = (cbs.data ?? []).filter((l) => l.next_action_at)
  return (
    <section className="card-box" aria-labelledby="cb-h">
      <SectionHead id="cb-h" icon={Timer} title="Callbacks owed" count={due.length} />
      {cbs.isPending ? <Loading rows={3} /> : cbs.isError ? <Failed what="the callbacks" retry={() => cbs.refetch()} />
        : due.length === 0 ? <Empty size="inline" icon={Timer} title="No callbacks owed" text="When a caller asks to be called back, they appear here with the time they asked for." /> : (
          <ul className="queue">
            {due.map((l) => {
              const late = Date.parse(l.next_action_at!) < Date.now()
              return (
                <li key={l.id} data-late={late || undefined}>
                  <span className="queue-who">
                    <button type="button" className="link" onClick={() => go(`/leads/${l.id}`)}><b>{l.name || showPhone(l.phone)}</b></button>
                    <small className="muted">{l.next_action ?? 'Call back'} · <span title={showDateTime(l.next_action_at!)} className={late ? 'bad-text' : undefined}>{late ? `due ${ago(l.next_action_at!)}` : when(l.next_action_at!)}</span></small>
                  </span>
                  <CallNow phone={l.phone} leadId={l.id} compact />
                  <button type="button" className="icon-btn" aria-label={`Done: clear the callback for ${l.name || showPhone(l.phone)}`} title="Done"
                    onClick={() => void run('done', async () => { await updateLead(l.id, { next_action: null, next_action_at: null }); refresh() }, 'Callback cleared')}><Check size={16} /></button>
                </li>
              )
            })}
          </ul>
        )}
    </section>
  )
}

function MissedCallers() {
  const missed = useMissedCallers()
  const [showReached, setShowReached] = useState(false)
  const rows = (missed.data ?? []).filter((m) => showReached || !m.reached_since)
  const waiting = (missed.data ?? []).filter((m) => !m.reached_since).length
  return (
    <section className="card-box" aria-labelledby="missed-h">
      <SectionHead id="missed-h" icon={PhoneMissed} title="Did not get through" count={waiting} tip="Counted when a call rang out, the line was busy, or no agent was set for the number."
        actions={<label className="check small"><input type="checkbox" checked={showReached} onChange={(e) => setShowReached(e.target.checked)} />Include reached</label>} />
      {missed.isPending ? <Loading rows={3} /> : missed.isError ? <Failed what="the missed callers" retry={() => missed.refetch()} />
        : rows.length === 0 ? <Empty size="inline" icon={PhoneMissed} title="Nobody is waiting" text="Callers from the last 30 days who rang when no line or agent was free show here until someone reaches them." /> : (
          <ul className="queue">
            {rows.map((m) => (
              <li key={m.phone} data-done={m.reached_since || undefined}>
                <span className="queue-who">
                  {m.lead_id ? <button type="button" className="link" onClick={() => go(`/leads/${m.lead_id}`)}><b>{m.lead_name || showPhone(m.phone)}</b></button> : <b>{showPhone(m.phone)}</b>}
                  <small className="muted">{m.tries} tr{m.tries === 1 ? 'y' : 'ies'} · last <span title={showDateTime(m.last_at)}>{ago(m.last_at)}</span>{m.reached_since ? ' · reached since' : ''}</small>
                </span>
                {m.dnc ? <span className="badge">Do not call</span> : !m.reached_since && <CallNow phone={m.phone} leadId={m.lead_id} compact />}
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}
