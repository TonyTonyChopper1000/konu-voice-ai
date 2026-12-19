// Performance: what the agents did and what it led to, for any period.
import { BarChart3, Download } from 'lucide-react'
import { useState } from 'react'
import { Bars, ChartCard, Columns, Kpi } from '../app/charts'
import { DateRange, Why } from '../app/kit'
import { Empty, Failed, Loading } from '../app/states'
import { duration, inr } from '../lib/format'
import { useOnline } from '../lib/queries'
import { customPeriod, delta, presetPeriod, rate, useReport, type Period } from '../lib/reports'
import { downloadCsv } from '../lib/results'
import { Link } from '../lib/router'
import { SOURCE_KINDS } from '../lib/queue'
import { costPer, PLATFORM_NAME, useAdReport } from '../lib/ads'

export const PRESETS = ['today', '7d', '30d', '90d'] as const
const dayLabel = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const sourceName = (s: string) => SOURCE_KINDS.find((k) => k.id === s)?.name ?? s.replace(/_/g, ' ')

/** Today / 7 / 30 / 90 days, or two dates. One row, above everything it scopes. */
const SHORT: Record<string, string> = { today: 'Today', '7d': '7D', '30d': '30D', '90d': '90D' }

export function PeriodPicker({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  const [range, setRange] = useState<{ from: string; to: string } | null>(null)
  return (
    <div className="toolbar period-bar">
      <div className="tabs" role="tablist" aria-label="Period">
        {PRESETS.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={period.id === id} aria-label={presetPeriod(id).name} onClick={() => onChange(presetPeriod(id))}>
            <span className="long">{presetPeriod(id).name}</span><span className="short" aria-hidden="true">{SHORT[id]}</span>
          </button>
        ))}
      </div>
      <DateRange from={period.id === 'custom' ? range?.from : undefined} to={period.id === 'custom' ? range?.to : undefined} active={period.id === 'custom'}
        onApply={(from, to) => { setRange({ from, to }); onChange(customPeriod(from, to)) }} />
    </div>
  )
}

export function PerformancePage() {
  const online = useOnline()
  const [period, setPeriod] = useState<Period>(() => presetPeriod('7d'))
  const report = useReport(period)
  const r = report.data
  const t = r?.totals
  const p = r?.previous
  const everyN = r ? Math.ceil(r.daily.length / 10) : 1

  const exportNow = () => r && downloadCsv(`konu-performance-${period.from.toISOString().slice(0, 10)}.csv`,
    ['Day', 'Calls', 'Answered', 'Qualified', 'Visits booked', 'Minutes', 'Cost (₹)'],
    r.daily.map((d) => [d.day.slice(0, 10), d.calls, d.answered, d.qualified, d.visits, Math.round(d.seconds / 60), d.cost]))

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Performance</h1>
          <p>How many people the agents reached, what came of it, and which agent, hour and lead source works best. Test calls are left out.</p>
        </div>
        <Why why={online && !t?.calls && 'No calls in this period to export'}><button type="button" className="btn" disabled={!r?.daily.length || !t?.calls} onClick={exportNow}><Download size={16} aria-hidden="true" />Export CSV</button></Why>
      </header>
      {!online ? <section className="part"><Empty icon={BarChart3} title="Not connected" text="Sign in to see performance." /></section> : (
        <>
          <PeriodPicker period={period} onChange={setPeriod} />
          {report.isPending ? <section className="part"><Loading rows={6} /></section> : report.isError ? <section className="part"><Failed what="the numbers" retry={() => report.refetch()} /></section> : !r || !t || !p ? null : (
            <div className="report" data-stale={report.isFetching || undefined}>
              <section className="part" aria-label={`${period.name}, against the period before`}><div className="kpi-row">
                <Kpi label="Calls" value={t.calls} change={delta(t.calls, p.calls)} vs="vs before" hint={t.inbound ? `${t.inbound} incoming` : undefined} />
                <Kpi label="Answered" value={`${rate(t.answered, t.calls)}%`} hint={`${t.answered} people`} change={delta(t.answered, p.answered)} />
                <Kpi label="Interested or better" value={t.interested} change={delta(t.interested, p.interested)} />
                <Kpi label="Qualified" value={t.qualified} change={delta(t.qualified, p.qualified)} hint={t.answered ? `${rate(t.qualified, t.answered)}% of answered` : undefined} />
                <Kpi label="Site visits booked" value={t.visits} change={delta(t.visits, p.visits)} />
                <Kpi label="New leads" value={t.leads} change={delta(t.leads, p.leads)} />
              </div></section>
              {t.calls === 0 && t.leads === 0 ? (
                <section className="part"><div className="ghost-chart" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ height: `${28 + ((i * 37) % 60)}%` }} />)}</div>
                  <Empty size="inline" icon={BarChart3} title="No calls in this period" text="Numbers appear as soon as calls are made. Try a longer period." /></section>
              ) : (
                <>
                  <section className="part chart-grid">
                    <ChartCard title="Calls per day" columns={['Day', 'Calls', 'Answered']} rows={r.daily.map((d) => [dayLabel(d.day), d.calls, d.answered])}>
                      <Columns data={r.daily.map((d) => ({ label: dayLabel(d.day), value: d.calls, sub: `${d.answered} answered` }))} labelEvery={everyN} />
                    </ChartCard>
                    <ChartCard title="Qualified per day" columns={['Day', 'Qualified', 'Visits booked']} rows={r.daily.map((d) => [dayLabel(d.day), d.qualified, d.visits])}>
                      <Columns data={r.daily.map((d) => ({ label: dayLabel(d.day), value: d.qualified, sub: `${d.visits} visits booked` }))} labelEvery={everyN} />
                    </ChartCard>
                    <ChartCard title="Answer rate by hour" note="Outgoing calls, India time. Call when people pick up." columns={['Hour', 'Calls', 'Answered', 'Rate']}
                      rows={r.hourly.map((h) => [`${h.hour}:00`, h.calls, h.answered, `${rate(h.answered, h.calls)}%`])}>
                      <Columns data={r.hourly.map((h) => ({ label: `${h.hour}`, value: rate(h.answered, h.calls), sub: `${h.answered} of ${h.calls} calls` }))} format={(n) => `${n}%`} max={100} />
                    </ChartCard>
                    <ChartCard title="How calls ended" columns={['Outcome', 'Calls']} rows={r.outcomes.map((o) => [o.label, o.calls])}>
                      {r.outcomes.length ? <Bars data={r.outcomes.map((o) => ({ label: o.label, value: o.calls, kind: o.kind }))} /> : <p className="muted">No outcomes recorded yet.</p>}
                    </ChartCard>
                  </section>

                  <section className="part panel flush-x" aria-labelledby="agents-h">
                    <h2 id="agents-h" className="pad-x">Agents</h2>
                    {r.agents.length === 0 ? <p className="muted pad-x">No agent made calls in this period.</p> : (
                      <div className="table-wrap">
                        <table className="table">
                          <thead><tr><th>Agent</th><th className="num right">Calls</th><th className="num right">Answered</th><th className="num right">Avg length</th><th className="num right">Interested</th><th className="num right">Qualified</th><th className="num right">Visits</th><th className="num right">Cost</th></tr></thead>
                          <tbody>{r.agents.map((a) => (
                            <tr key={a.agent_id}>
                              <td><Link to={`/agents/${a.agent_id}`} className="link">{a.name}</Link> <small className="muted">{a.job}</small></td>
                              <td className="num right">{a.calls}</td>
                              <td className="num right">{rate(a.answered, a.calls)}% <small className="muted">({a.answered})</small></td>
                              <td className="num right">{a.avg_s ? duration(a.avg_s) : '—'}</td>
                              <td className="num right">{a.interested}</td>
                              <td className="num right">{a.qualified} <small className="muted">{a.answered ? `${rate(a.qualified, a.answered)}%` : ''}</small></td>
                              <td className="num right">{a.visits}</td>
                              <td className="num right">{inr(a.cost)}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    )}
                  </section>

                  <div className="two-col">
                    <section className="part panel flush-x" aria-labelledby="src-h">
                      <h2 id="src-h" className="pad-x">Lead sources</h2>
                      <p className="muted small pad-x">Leads that arrived in this period, and how far they have got since.</p>
                      {r.sources.length === 0 ? <p className="muted pad-x">No new leads in this period.</p> : (
                        <div className="table-wrap">
                          <table className="table">
                            <thead><tr><th>Source</th><th className="num right">Leads</th><th className="num right">Talked to</th><th className="num right">Interested</th><th className="num right">Visit</th><th className="num right">Booked</th></tr></thead>
                            <tbody>{r.sources.map((s) => (
                              <tr key={s.source}>
                                <td>{sourceName(s.source)}</td><td className="num right">{s.leads}</td>
                                <td className="num right">{rate(s.contacted, s.leads)}%</td><td className="num right">{rate(s.interested, s.leads)}%</td>
                                <td className="num right">{s.visits} <small className="muted">{rate(s.visits, s.leads)}%</small></td><td className="num right">{s.booked}</td>
                              </tr>
                            ))}</tbody>
                          </table>
                        </div>
                      )}
                    </section>
                    <section className="part panel flush-x" aria-labelledby="camp-h">
                      <h2 id="camp-h" className="pad-x">Campaigns</h2>
                      {r.campaigns.length === 0 ? <p className="muted pad-x">No campaign calls in this period.</p> : (
                        <div className="table-wrap">
                          <table className="table">
                            <thead><tr><th>Campaign</th><th className="num right">Calls</th><th className="num right">Answered</th><th className="num right">Qualified</th><th className="num right">Cost</th></tr></thead>
                            <tbody>{r.campaigns.map((c) => (
                              <tr key={c.campaign_id}>
                                <td><Link to={`/campaigns/${c.campaign_id}`} className="link">{c.name}</Link></td><td className="num right">{c.calls}</td>
                                <td className="num right">{rate(c.answered, c.calls)}%</td><td className="num right">{c.qualified}</td><td className="num right">{inr(c.cost)}</td>
                              </tr>
                            ))}</tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  </div>
                </>
              )}
            </div>
          )}
          <AdCosts period={period} />
        </>
      )}
    </div>
  )
}

/** Cost per lead, per qualified lead and per visit, by ad campaign, with spend from Meta and Google. */
function AdCosts({ period }: { period: Period }) {
  const ads = useAdReport(period.from, period.to)
  const rows = ads.data ?? []
  const total = rows.reduce((t, r) => ({ spend: t.spend + r.spend_inr, leads: t.leads + r.leads, q: t.q + r.qualified, v: t.v + r.visits }), { spend: 0, leads: 0, q: 0, v: 0 })
  const money = (n: number | null) => (n === null ? <span className="muted">—</span> : inr(n))
  return (
    <section className="part panel flush-x" aria-labelledby="ads-h">
      <div className="pad-x">
        <h2 id="ads-h">Ad campaigns</h2>
        <p className="muted">Spend comes from Meta and Google Ads (hourly, once their keys are on Integrations). Qualified leads, booked visits, visits and bookings are sent back to the platforms as conversions.</p>
      </div>
      {ads.isPending ? <Loading rows={2} /> : ads.isError ? <Failed what="the ad numbers" retry={() => ads.refetch()} /> : rows.length === 0 ? <p className="muted pad-x">No leads from ads and no ad spend in this period.</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr>
              <th>Campaign</th><th className="num right">Spend</th><th className="num right">Leads</th><th className="num right">Per lead</th>
              <th className="num right">Qualified</th><th className="num right">Per qualified</th><th className="num right">Visits</th><th className="num right">Per visit</th><th className="num right">Booked</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.platform}:${r.campaign_id}`}>
                  <td><span className="who"><b>{r.name}</b><small className="muted">{PLATFORM_NAME[r.platform] ?? r.platform}{r.project ? ` · ${r.project}` : ''}{r.conversions_sent ? ` · ${r.conversions_sent} conversions sent` : ''}</small></span></td>
                  <td className="num right">{money(r.spend_inr || null)}</td><td className="num right">{r.leads}</td><td className="num right">{money(costPer(r.spend_inr, r.leads))}</td>
                  <td className="num right">{r.qualified}</td><td className="num right">{money(costPer(r.spend_inr, r.qualified))}</td>
                  <td className="num right">{r.visits}</td><td className="num right">{money(costPer(r.spend_inr, r.visits))}</td><td className="num right">{r.bookings}</td>
                </tr>
              ))}
            </tbody>
            {rows.length > 1 && (
              <tfoot><tr>
                <th>All campaigns</th><td className="num right">{money(total.spend || null)}</td><td className="num right">{total.leads}</td><td className="num right">{money(costPer(total.spend, total.leads))}</td>
                <td className="num right">{total.q}</td><td className="num right">{money(costPer(total.spend, total.q))}</td><td className="num right">{total.v}</td><td className="num right">{money(costPer(total.spend, total.v))}</td><td />
              </tr></tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  )
}
