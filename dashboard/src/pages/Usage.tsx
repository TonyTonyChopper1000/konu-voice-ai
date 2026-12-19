// Usage & cost: minutes and spend, and what each lead, qualified lead and site visit cost. Nothing to buy here.
import { Bot, Megaphone, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Bars, ChartCard, Columns, Kpi } from '../app/charts'
import { Empty, Failed, Loading } from '../app/states'
import { Field, SaveBar, useAction, useDraft } from '../app/ui'
import { inr } from '../lib/format'
import { useOnline } from '../lib/queries'
import { delta, presetPeriod, saveRates, useReport, useReportRefresh, type Period, type Rates } from '../lib/reports'
import { PeriodPicker } from './Performance'

const mins = (s: number) => Math.round(s / 60)
const dayLabel = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const per = (cost: number, n: number) => (n ? inr(cost / n, true) : '—')

export function UsagePage() {
  const online = useOnline()
  const [period, setPeriod] = useState<Period>(() => presetPeriod('30d'))
  const report = useReport(period)
  const r = report.data
  const t = r?.totals
  const everyN = r ? Math.ceil(r.daily.length / 10) : 1
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Usage &amp; cost</h1>
          <p>Minutes on calls and what they cost in ₹. Where the calling provider reports a cost, that is used; otherwise the rates below.</p>
        </div>
      </header>
      {!online ? <section className="part"><Empty icon={Wallet} title="Not connected" text="Sign in to see usage." /></section> : (
        <>
          <PeriodPicker period={period} onChange={setPeriod} />
          {report.isPending ? <section className="part"><Loading rows={5} /></section> : report.isError ? <section className="part"><Failed what="the usage" retry={() => report.refetch()} /></section> : !r || !t ? null : (
            <div className="report" data-stale={report.isFetching || undefined}>
              <section className="part" aria-label={period.name}><div className="kpi-row">
                <Kpi label="Minutes on calls" value={mins(t.seconds).toLocaleString('en-IN')} change={delta(t.seconds, r.previous.seconds)} hint={`${t.calls} calls`} goodWhenUp />
                <Kpi label="Spend" value={inr(t.cost)} change={delta(t.cost, r.previous.cost)} goodWhenUp={false} hint={t.priced ? `${t.priced} of ${t.calls} from the provider` : 'from the rates'} />
                <Kpi label="Per new lead" value={per(t.cost, t.leads)} hint={`${t.leads} leads`} />
                <Kpi label="Per qualified lead" value={per(t.cost, t.qualified)} hint={`${t.qualified} qualified`} />
                <Kpi label="Per site visit" value={per(t.cost, t.visits)} hint={`${t.visits} visits`} />
                <Kpi label="Per call" value={per(t.cost, t.calls)} />
              </div></section>
              <section className="part chart-grid">
                <ChartCard title="Spend per day" columns={['Day', 'Minutes', 'Cost']} rows={r.daily.map((d) => [dayLabel(d.day), mins(d.seconds), inr(d.cost)])}>
                  <Columns data={r.daily.map((d) => ({ label: dayLabel(d.day), value: Number(d.cost), sub: `${mins(d.seconds)} min` }))} format={(n) => inr(n)} labelEvery={everyN} empty="No spend in this period" />
                </ChartCard>
                <ChartCard title="Minutes by agent" columns={['Agent', 'Minutes', 'Cost']} rows={r.agents.map((a) => [a.name, mins(a.seconds), inr(a.cost)])}>
                  {r.agents.length ? <Bars data={r.agents.map((a) => ({ label: a.name, value: mins(a.seconds), sub: inr(a.cost) }))} format={(n) => `${n} min`} /> : <Empty size="inline" icon={Bot} title="No calls in this period" text="Minutes per agent show here." />}
                </ChartCard>
                <ChartCard title="Minutes by campaign" columns={['Campaign', 'Minutes', 'Cost']} rows={r.campaigns.map((c) => [c.name, mins(c.seconds), inr(c.cost)])}>
                  {r.campaigns.length ? <Bars data={r.campaigns.map((c) => ({ label: c.name, value: mins(c.seconds), sub: inr(c.cost) }))} format={(n) => `${n} min`} /> : <Empty size="inline" icon={Megaphone} title="No campaign calls" text="Minutes per campaign show here." />}
                </ChartCard>
              </section>
              <RatesForm rates={r.rates} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

function RatesForm({ rates }: { rates: Rates }) {
  const refresh = useReportRefresh()
  const { busy, run } = useAction()
  const start = { telephony: String(rates.telephony_per_min_inr ?? 0), tts: String(rates.tts_per_min_inr ?? 0), llm: String(rates.llm_per_call_inr ?? 0) }
  const [d, setD, changed] = useDraft(start)
  const num = (v: string) => Math.max(0, Number(v) || 0)
  return (
    <section className="part" aria-labelledby="rates-h">
      <details className="advanced-box rates-box">
      <summary id="rates-h">Rates used when the provider doesn't report a cost</summary>
      <div className="form-grid rates-body">
      <p className="muted small is-wide">Changing them recalculates every period shown here.</p>
      <Field label="Telephony, ₹ per minute">{(id) => <input id={id} type="number" min={0} step="0.01" value={d.telephony} onChange={(e) => setD({ ...d, telephony: e.target.value })} />}</Field>
      <Field label="Voice (text to speech), ₹ per minute">{(id) => <input id={id} type="number" min={0} step="0.01" value={d.tts} onChange={(e) => setD({ ...d, tts: e.target.value })} />}</Field>
      <Field label="AI, ₹ per answered call" hint="The language model and the summary.">{(id) => <input id={id} type="number" min={0} step="0.01" value={d.llm} onChange={(e) => setD({ ...d, llm: e.target.value })} />}</Field>
      <SaveBar show={changed} busy={busy === 'save'} onReset={() => setD(start)} onSave={() => void run('save', async () => {
        await saveRates({ telephony_per_min_inr: num(d.telephony), tts_per_min_inr: num(d.tts), llm_per_call_inr: num(d.llm) }); refresh()
      }, 'Rates saved')} />
      </div>
      </details>
    </section>
  )
}
