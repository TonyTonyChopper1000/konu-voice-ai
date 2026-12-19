// Home: the command center. What is happening now, how today compares with yesterday, and what needs someone.
import { AlertTriangle, ArrowRight, Bot, CheckCircle2, Clock, Flame, Megaphone, MessagesSquare, PhoneCall, PhoneMissed, Timer, Zap } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { CallDrawer, CallsTable } from '../app/calls'
import { Kpi } from '../app/charts'
import { LineSlots } from '../app/LiveLines'
import { SectionHead } from '../app/kit'
import { Empty, Failed, Loading } from '../app/states'
import { Theatre } from '../components/Theatre'
import { duration, inr } from '../lib/format'
import { useLines, useOnline } from '../lib/queries'
import { delta, rate, useHome } from '../lib/reports'
import { useCallFeed } from '../lib/results'
import { Link } from '../lib/router'

/** One thing waiting on the admin: what it is, and a button that goes and fixes it. */
function Attention({ to, icon: Icon, count, text, tone = 'warn', action = 'Open', showCount = true }: { to: string; icon: typeof Clock; count: number; text: ReactNode; tone?: 'warn' | 'bad'; action?: string; showCount?: boolean }) {
  if (!count) return null
  return (
    <li className="attention-row" data-tone={tone}>
      <span className="attention-icon" aria-hidden="true"><Icon size={17} /></span>
      <span className="attention-text">{showCount && <b className="num">{count} </b>}{text}</span>
      <Link to={to} className="btn btn-small attention-go">{action}<ArrowRight size={15} aria-hidden="true" /></Link>
    </li>
  )
}

export function HomePage() {
  const online = useOnline()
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
      <div className="home-actions">
        <Link to="/agents/new" className="btn"><Bot size={16} aria-hidden="true" />New agent</Link>
        <Link to="/campaigns/new" className="btn btn-primary"><Megaphone size={16} aria-hidden="true" />New campaign</Link>
      </div>
      {!online ? <section className="part"><Empty icon={Zap} title="Not connected" text="Sign in to see today's calls." /></section>
        : home.isPending ? <section className="part"><Loading rows={5} /></section>
        : home.isError || !h ? <section className="part"><Failed what="today's numbers" retry={() => home.refetch()} /></section>
        : (
          <>
            <section className="part" aria-label="Today so far, against yesterday at this time">
              <div className="kpi-row">
                <Kpi label="Calls today" value={h.today.calls} change={delta(h.today.calls, h.yesterday.calls)} vs="vs yesterday" />
                <Kpi label="Answered" value={`${rate(h.today.answered, h.today.calls)}%`} change={delta(h.today.answered, h.yesterday.answered)} vs="vs yesterday" />
                <Kpi label="Qualified" value={h.today.qualified} change={delta(h.today.qualified, h.yesterday.qualified)} vs="vs yesterday" />
                <Kpi label="Visits booked" value={h.today.visits} change={delta(h.today.visits, h.yesterday.visits)} vs="vs yesterday" />
                <Kpi label="New leads" value={h.leads_today} change={delta(h.leads_today, h.leads_yesterday)} vs="vs yesterday" />
                <Kpi label="Talk time" value={duration(h.today.seconds)} hint={`${inr(h.today.cost)} spent`} />
              </div>
            </section>

            <div className="two-col home-grid">
              <section className="part panel" aria-labelledby="att-h">
                <SectionHead id="att-h" icon={AlertTriangle} title="Needs you" count={items || null} />
                {items === 0 ? <p className="all-clear"><CheckCircle2 size={18} aria-hidden="true" />All clear. Nothing is waiting on you right now.</p> : (
                  <ul className="attention-list">
                    <Attention to="/agents" icon={Bot} count={h.live_agents ? 0 : 1} tone="bad" showCount={false} action="Publish an agent" text="No agent is live, so nothing will be called or answered." />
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
                <SectionHead id="now-h" icon={Zap} title="Right now" />
                {lines.data ? <LineSlots lines={lines.data} /> : <Loading rows={2} />}
                <p className="muted small">{h.queue ? <><Link to="/instant" className="link">{h.queue} in the instant queue</Link>. </> : 'Instant queue empty. '}{h.live_agents} agent{h.live_agents === 1 ? '' : 's'} taking calls.</p>
              </section>
            </div>

            {h.campaigns.length > 0 && (
              <section className="part panel" aria-labelledby="camps-h">
                <SectionHead id="camps-h" icon={Megaphone} title="Campaigns" count={h.campaigns.length} />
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
              <div className="pad-x"><SectionHead id="recent-h" icon={PhoneCall} title="Latest calls" actions={<Link to="/conversations" className="btn btn-small btn-ghost">All conversations<ArrowRight size={15} aria-hidden="true" /></Link>} /></div>
              {recent.isPending ? <Loading rows={3} /> : !recent.data?.rows.length ? <Empty size="inline" icon={PhoneCall} title="No calls today yet" text="Calls show here as soon as they finish." action={<Link to="/agents" className="btn btn-primary"><PhoneCall size={16} aria-hidden="true" />Make a test call</Link>} />
                : <CallsTable rows={recent.data.rows.slice(0, 8)} onOpen={setOpenCall} />}
            </section>
          </>
        )}
      {openCall && <CallDrawer id={openCall} onClose={() => setOpenCall(null)} />}
    </div>
  )
}
