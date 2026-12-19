// Home: the command center. What is happening now, how today compares with yesterday, and what needs someone.
import { AlertTriangle, ArrowRight, Bot, Clock, Flame, Megaphone, MessagesSquare, PhoneMissed, Timer, Zap } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { CallDrawer, CallsTable } from '../app/calls'
import { Kpi } from '../app/charts'
import { LineSlots } from '../app/LiveLines'
import { Empty, Failed, Loading } from '../app/states'
import { Theatre } from '../components/Theatre'
import { useAdmin } from '../lib/auth'
import { duration, inr, showDay } from '../lib/format'
import { useLines, useOnline } from '../lib/queries'
import { delta, rate, useHome } from '../lib/reports'
import { useCallFeed } from '../lib/results'
import { Link } from '../lib/router'

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()))
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

function Attention({ to, icon: Icon, count, text, tone = 'warn' }: { to: string; icon: typeof Clock; count: number; text: ReactNode; tone?: 'warn' | 'bad' }) {
  if (!count) return null
  return (
    <li data-tone={tone}>
      <Link to={to} className="attention">
        <Icon size={18} aria-hidden="true" /><b className="num">{count}</b><span>{text}</span><ArrowRight size={16} aria-hidden="true" className="muted" />
      </Link>
    </li>
  )
}

export function HomePage() {
  const online = useOnline()
  const { email } = useAdmin()
  const home = useHome()
  const lines = useLines()
  const recent = useCallFeed({ days: 1 }, 0)
  const [openCall, setOpenCall] = useState<string | null>(null)
  const h = home.data
  const items = h ? [h.callbacks_late, h.hot_waiting, h.missed_waiting, h.to_review, h.queue_late, h.failures, h.live_agents ? 0 : 1].reduce((a, b) => a + b, 0) : 0

  return (
    <div className="page">
      <h1 className="sr-only">Home</h1>
      <Theatre />
      <header className="page-head home-head">
        <div>
          <h2 className="greeting">{greeting()}{email ? `, ${email.split('@')[0]}` : ''}</h2>
          <p>{showDay(new Date())} · India time</p>
        </div>
        <div className="head-actions">
          <Link to="/agents/new" className="btn"><Bot size={16} aria-hidden="true" />New agent</Link>
          <Link to="/campaigns/new" className="btn btn-primary"><Megaphone size={16} aria-hidden="true" />New campaign</Link>
        </div>
      </header>
      {!online ? <section className="part"><Empty icon={Zap} title="Not connected" text="Sign in to see today's calls." /></section>
        : home.isPending ? <section className="part"><Loading rows={5} /></section>
        : home.isError || !h ? <section className="part"><Failed what="today's numbers" retry={() => home.refetch()} /></section>
        : (
          <>
            <section className="part tiles" aria-label="Today so far, against yesterday at this time">
              <Kpi label="Calls today" value={h.today.calls} change={delta(h.today.calls, h.yesterday.calls)} hint="vs yesterday so far" />
              <Kpi label="Answered" value={h.today.calls ? `${rate(h.today.answered, h.today.calls)}%` : '—'} hint={`${h.today.answered} people`} change={delta(h.today.answered, h.yesterday.answered)} />
              <Kpi label="Qualified" value={h.today.qualified} change={delta(h.today.qualified, h.yesterday.qualified)} />
              <Kpi label="Visits booked" value={h.today.visits} change={delta(h.today.visits, h.yesterday.visits)} />
              <Kpi label="New leads" value={h.leads_today} change={delta(h.leads_today, h.leads_yesterday)} />
              <Kpi label="Talk time" value={duration(h.today.seconds)} hint={`${inr(h.today.cost)} spent`} />
            </section>

            <div className="two-col home-grid">
              <section className="part panel" aria-labelledby="att-h">
                <h2 id="att-h"><AlertTriangle size={17} aria-hidden="true" /> Needs you {items ? <span className="muted">{items}</span> : null}</h2>
                {items === 0 ? <p className="muted">All clear. Nothing is waiting on you right now.</p> : (
                  <ul className="attention-list">
                    <Attention to="/agents" icon={Bot} count={h.live_agents ? 0 : 1} tone="bad" text="No agent is live: nothing will be called or answered. Publish one and turn on Taking calls." />
                    <Attention to="/incoming" icon={Clock} count={h.callbacks_late} tone="bad" text={`callback${h.callbacks_late === 1 ? ' is' : 's are'} overdue`} />
                    <Attention to="/leads" icon={Flame} count={h.hot_waiting} text={`hot lead${h.hot_waiting === 1 ? '' : 's'} not called in 2 days`} />
                    <Attention to="/incoming" icon={PhoneMissed} count={h.missed_waiting} text={`caller${h.missed_waiting === 1 ? '' : 's'} who did not get through`} />
                    <Attention to="/instant" icon={Timer} count={h.queue_late} text={`instant lead${h.queue_late === 1 ? ' is' : 's are'} waiting longer than 10 minutes`} />
                    <Attention to="/conversations" icon={MessagesSquare} count={h.to_review} text={`answered call${h.to_review === 1 ? '' : 's'} this week not reviewed yet`} />
                    <Attention to="/numbers" icon={AlertTriangle} count={h.failures} tone="bad" text={`message${h.failures === 1 ? '' : 's'} to the calling engine failed in the last 24 hours`} />
                  </ul>
                )}
                {h.callbacks_due > h.callbacks_late && <p className="muted small">{h.callbacks_due - h.callbacks_late} more callback{h.callbacks_due - h.callbacks_late === 1 ? '' : 's'} due within the hour.</p>}
              </section>

              <section className="part panel" aria-labelledby="now-h">
                <h2 id="now-h"><Zap size={17} aria-hidden="true" /> Right now</h2>
                {lines.data ? <LineSlots lines={lines.data} /> : <Loading rows={2} />}
                <p className="muted small">{h.queue ? <><Link to="/instant" className="link">{h.queue} in the instant queue</Link>. </> : 'Instant queue empty. '}{h.live_agents} agent{h.live_agents === 1 ? '' : 's'} taking calls.</p>
              </section>
            </div>

            {h.campaigns.length > 0 && (
              <section className="part panel" aria-labelledby="camps-h">
                <h2 id="camps-h"><Megaphone size={17} aria-hidden="true" /> Campaigns</h2>
                <ul className="queue">
                  {h.campaigns.map((c) => {
                    const done = c.reached + c.not_reached + c.skipped_dnc
                    return (
                      <li key={c.id}>
                        <span className="queue-who"><Link to={`/campaigns/${c.id}`} className="link"><b>{c.name}</b></Link>
                          <small className="muted">{c.status} · {done} of {c.contacts} done · {c.reached} reached · {c.qualified} qualified{c.dialling ? ` · ${c.dialling} on the line` : ''}</small></span>
                        <span className="progress mini" role="img" aria-label={`${rate(done, c.contacts)}% done`}><i data-k="reached" style={{ width: `${rate(c.reached, c.contacts)}%` }} /><i data-k="not" style={{ width: `${rate(c.not_reached, c.contacts)}%` }} /></span>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}

            <section className="part panel flush-x" aria-labelledby="recent-h">
              <div className="row between pad-x"><h2 id="recent-h">Latest calls</h2><Link to="/conversations" className="link small">All conversations</Link></div>
              {recent.isPending ? <Loading rows={3} /> : !recent.data?.rows.length ? <p className="muted pad-x">No calls today yet.</p>
                : <CallsTable rows={recent.data.rows.slice(0, 8)} onOpen={setOpenCall} />}
            </section>
          </>
        )}
      {openCall && <CallDrawer id={openCall} onClose={() => setOpenCall(null)} />}
    </div>
  )
}
