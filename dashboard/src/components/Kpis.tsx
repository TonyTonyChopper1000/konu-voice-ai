import { useState } from 'react'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { WEEK, type Day } from '../data/week'
import { spoken } from '../lib/time'

type Tile = { name: string; value: (d: Day) => number; show: (v: number) => string; unit?: string; delta: (a: number, b: number) => string }

const rate = (d: Day) => d.up / d.called
const conv = (d: Day) => d.visits / d.called
const pts = (a: number, b: number) => `${Math.abs(Math.round((a - b) * 100))} pts`
const diff = (a: number, b: number) => String(Math.abs(Math.round(a - b)))

const TILES: Tile[] = [
  { name: 'Calls made', value: (d) => d.called, show: String, delta: diff },
  { name: 'Pick-up rate', value: rate, show: (v) => `${Math.round(v * 100)}%`, delta: pts },
  { name: 'Visits booked', value: (d) => d.visits, show: String, delta: diff },
  { name: 'Call to visit', value: conv, show: (v) => `${(v * 100).toFixed(1)}%`, delta: pts },
  { name: 'Average talk', value: (d) => d.talk, show: (v) => spoken(v), delta: (a, b) => `${Math.abs(Math.round(a - b))} s` },
  { name: 'Hot leads', value: (d) => d.hot, show: String, delta: diff },
]

function Spark({ values }: { values: number[] }) {
  const lo = Math.min(...values), hi = Math.max(...values)
  const y = (v: number) => 26 - ((v - lo) / (hi - lo || 1)) * 22
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${(i / (values.length - 1)) * 100} ${y(v).toFixed(1)}`).join('')
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path d={`${d}L100 30L0 30Z`} className="spark-fill" />
      <path d={d} className="spark-line" />
      <circle cx="100" cy={y(values[values.length - 1])} r="2.6" />
    </svg>
  )
}

/** Today against the last week, one tile each. */
export function Kpis() {
  const [outcomes, setOutcomes] = useState(false)
  const today = WEEK[WEEK.length - 1], before = WEEK[WEEK.length - 2]
  return (
    <section className="metrics">
    <div className="metric-head"><h2>Daily snapshot</h2>
      <div role="group" aria-label="Metrics">
        <button aria-pressed={!outcomes} onClick={() => setOutcomes(false)}>Calls</button>
        <button aria-pressed={outcomes} onClick={() => setOutcomes(true)}>Outcomes</button>
      </div>
    </div>
    <ul className="kpis"  aria-label="Today against yesterday">
      {TILES.filter(t => ['Visits booked', 'Hot leads', 'Call to visit'].includes(t.name) === outcomes).map((t) => {
        const a = t.value(today), b = t.value(before)
        const up = a > b + 1e-9, down = a < b - 1e-9
        const Icon = up ? ArrowUpRight : down ? ArrowDownRight : Minus
        return (
          <li key={t.name}>
            <p className="kpi-name">{t.name}</p>
            <p className="kpi-v">{t.show(a)}</p>
            <p className="kpi-d" data-way={up ? 'up' : down ? 'down' : 'same'}>
              <Icon size={14} aria-hidden="true" /><span className="sr">{up ? 'Up' : down ? 'Down' : 'Level'}</span>{up || down ? t.delta(a, b) : 'Level'} <span>vs yesterday</span>
            </p>
            <Spark values={WEEK.map(t.value)} />
          </li>
        )
      })}
    </ul>
    </section>
  )
}
