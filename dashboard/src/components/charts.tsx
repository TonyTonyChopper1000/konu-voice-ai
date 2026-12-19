import { useState } from 'react'
import { count, DAY, lakh, PLACES, RESULTS, type Call } from '../data/day'
import { useFocus } from '../lib/focus'
import { Link } from '../lib/router'
import { clock, spoken } from '../lib/time'
import { kindOf } from './ui'

// ---------------------------------------------------------------- calls by the hour
const HOURS = Array.from({ length: 8 }, (_, i) => {
  const calls = DAY.filter((c) => Math.floor(c.at) === 10 + i)
  const of = (k: string) => calls.filter((c) => kindOf(c.result) === k)
  return { hour: 10 + i, calls, visit: of('visit'), spoke: of('spoke'), missed: of('missed') }
})
const MOST = Math.max(...HOURS.map((h) => h.calls.length))
const short = (h: number) => clock(h).replace(':00', '')

export function Hours() {
  const focus = useFocus()
  return (
    <ol className="hours">
      {HOURS.map((h, i) => (
        <li key={h.hour} tabIndex={0} aria-label={`${short(h.hour)}: ${h.calls.length} calls, ${h.visit.length} visits booked, ${h.spoke.length} others picked up, ${h.missed.length} no answer`}>
          <span className="h-stack" style={{ height: `${(h.calls.length / MOST) * 100}%` }}>
            <b>{h.calls.length}</b>
            {(['missed', 'spoke', 'visit'] as const).map((k) => h[k].length > 0 && (
              <i key={k} data-kind={k} data-dim={Boolean(focus) && !h[k].some((c) => focus!.has(c.name))} style={{ flexGrow: h[k].length }} />
            ))}
          </span>
          <span className="h-name">{short(h.hour)}</span>
          <span className="tip" data-edge={i > 4 ? 'right' : 'left'} aria-hidden="true">
            <b>{short(h.hour)} to {short(h.hour + 1)}</b>
            <span><i data-kind="visit" />Visit booked<em>{h.visit.length}</em></span>
            <span><i data-kind="spoke" />Picked up<em>{h.spoke.length}</em></span>
            <span><i data-kind="missed" />No answer<em>{h.missed.length}</em></span>
          </span>
        </li>
      ))}
    </ol>
  )
}

// ---------------------------------------------------------------- how the calls ended
const ENDINGS = RESULTS.map((r) => ({ ...r, n: count(r.id) })).sort((a, b) => b.n - a.n)
export function Endings() {
  return (
    <ul className="bars">
      {ENDINGS.map((e) => (
        <li key={e.id}><span>{e.name}</span><i data-kind={kindOf(e.id)} style={{ width: `${(e.n / ENDINGS[0].n) * 100}%` }} /><b>{e.n}</b></li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- by property, with every budget on one scale
const TOP = 350 // lakh
const at = (c: Call) => `${(lakh(c.budget) / TOP) * 100}%`
/** Budgets that are nearly the same step above and below the line, so every dot can be seen. */
const NEAR = 22
function spread(calls: Call[]) {
  const last = [-Infinity, -Infinity, -Infinity]
  return [...calls].sort((a, b) => lakh(a.budget) - lakh(b.budget)).map((c) => {
    const x = lakh(c.budget)
    const lane = Math.max(0, last.findIndex((l) => x - l >= NEAR))
    last[lane] = x
    return { c, shift: [0, -13, 13][lane] }
  })
}
export function Properties() {
  const focus = useFocus()
  return (
    <table className="props">
      <thead><tr><th scope="col">Property</th><th scope="col">Calls</th><th scope="col">Picked up</th><th scope="col">Visits</th>
        <th scope="col" className="p-scale"><span className="sr">Budgets people gave</span><span aria-hidden="true">{[0, 1, 2, 3].map((c) => <em key={c} style={{ left: `${(c * 100 * 100) / TOP}%` }}>{c === 0 ? '0' : `${c} crore`}</em>)}</span></th></tr></thead>
      <tbody>
        {PLACES.map((p) => {
          const calls = DAY.filter((c) => c.wants === p)
          const up = calls.filter((c) => c.result !== 'none')
          return (
            <tr key={p}>
              <th scope="row">{p}</th>
              <td>{calls.length}</td>
              <td>{up.length}</td>
              <td>{up.filter((c) => c.result === 'visit').length}</td>
              <td className="p-dots">
                <span>
                  {[1, 2, 3].map((c) => <u key={c} style={{ left: `${(c * 100 * 100) / TOP}%` }} />)}
                  {spread(up.filter((c) => lakh(c.budget))).map(({ c, shift }) => (
                    <Link key={c.id} to={`/conversations/${c.id}`} className="dot">
                      <i data-kind={kindOf(c.result)} data-dim={Boolean(focus) && !focus!.has(c.name)} style={{ left: at(c), translate: `0 ${shift}px` }}><em className="tip" data-edge={lakh(c.budget) > 170 ? 'right' : 'left'}><b>{c.name}</b><span>{c.budget}</span></em></i>
                      <span className="sr">{c.name}, {c.budget}</span>
                    </Link>
                  ))}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// ---------------------------------------------------------------- the two voices
const SIDES = ['Preeti', 'Rohit'].map((name) => {
  const all = DAY.filter((c) => c.agent === name)
  const up = all.filter((c) => c.result !== 'none')
  return { name, all: all.length, up: up.length, rate: up.length / all.length, visits: up.filter((c) => c.result === 'visit').length, talk: up.reduce((n, c) => n + c.seconds, 0) / up.length }
})
export function Voices() {
  const rows: [string, (s: (typeof SIDES)[number]) => number, (s: (typeof SIDES)[number]) => string][] = [
    ['Calls made', (s) => s.all, (s) => String(s.all)],
    ['Picked up', (s) => s.rate, (s) => `${Math.round(s.rate * 100)}%`],
    ['Visits booked', (s) => s.visits, (s) => String(s.visits)],
    ['Average talk', (s) => s.talk, (s) => spoken(s.talk)],
  ]
  return (
    <table className="voices">
      <thead><tr><th scope="col">{SIDES[0].name}</th><td /><th scope="col">{SIDES[1].name}</th></tr></thead>
      <tbody>
        {rows.map(([name, v, show]) => {
          const top = Math.max(...SIDES.map(v))
          return (
            <tr key={name}>
              <td><b>{show(SIDES[0])}</b><i style={{ width: `${(v(SIDES[0]) / top) * 100}%` }} /></td>
              <th scope="row">{name}</th>
              <td><b>{show(SIDES[1])}</b><i style={{ width: `${(v(SIDES[1]) / top) * 100}%` }} /></td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** A name that opens its call. */
export function Find({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [id] = useState('find-call')
  return <><label htmlFor={id} className="sr">Find a name</label><input id={id} className="find" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Find a name" autoComplete="off" /></>
}
