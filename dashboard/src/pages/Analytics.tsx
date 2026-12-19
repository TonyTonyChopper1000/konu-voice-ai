import { Part, kindOf } from '../components/ui'
import { ANSWERED, DAY, HELD, LANGS, LEADS, moodOf, PLACES, RESULTS, type Call, type Mood } from '../data/day'
import { WEEK } from '../data/week'
import { Link } from '../lib/router'
import { clock, length, spoken } from '../lib/time'

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const visits = (l: Call[]) => l.filter((c) => c.result === 'visit').length
const up = (l: Call[]) => l.filter((c) => c.result !== 'none')

// ---------------------------------------------------------------- seven days
function Week() {
  const top = Math.max(...WEEK.map((d) => d.called))
  return (
    <ol className="week">
      {WEEK.map((d, i) => (
        <li key={d.date} data-today={i === WEEK.length - 1} tabIndex={0} aria-label={`${d.day} ${d.date}: ${d.called} called, ${d.up} picked up, ${d.visits} visits`}>
          <span className="wk-col" style={{ height: `${(d.called / top) * 100}%` }}>
            <b>{d.called}</b>
            <i className="wk-up" style={{ height: `${(d.up / d.called) * 100}%` }} />
            <i className="wk-visit" style={{ height: `${(d.visits / d.called) * 100}%` }} />
          </span>
          <span className="wk-name">{d.day}<small>{d.date}</small></span>
          <span className="wk-rate">{pct(d.visits, d.called)}%</span>
        </li>
      ))}
    </ol>
  )
}

// ---------------------------------------------------------------- languages
function Languages() {
  const rows = LANGS.map((l) => { const all = ANSWERED.filter((c) => c.lang === l); return { l, n: all.length, v: visits(all), talk: all.reduce((s, c) => s + c.seconds, 0) / (all.length || 1) } })
  const top = Math.max(...rows.map((r) => r.n))
  return (
    <table className="an-table">
      <thead><tr><th scope="col">Language</th><th scope="col">Calls</th><th scope="col">Visits</th><th scope="col">Avg talk</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.l}>
            <th scope="row">{r.l}</th>
            <td><span className="an-bar"><i style={{ width: `${(r.n / top) * 100}%` }} /></span><b>{r.n}</b> <small>{pct(r.n, ANSWERED.length)}%</small></td>
            <td><b>{r.v}</b> <small>{pct(r.v, r.n)}% of calls</small></td>
            <td>{spoken(r.talk)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ---------------------------------------------------------------- what held them back
function Held() {
  const top = HELD[0]?.n ?? 1
  return (
    <ul className="bars an-held">
      {HELD.map((h) => (
        <li key={h.name}>
          <span>{h.name}</span><i style={{ width: `${(h.n / top) * 100}%` }} /><b>{h.n}</b>
          <em className="an-who">{DAY.filter((c) => c.held === h.name).map((c) => <Link key={c.id} to={`/conversations/${c.id}`}>{c.name}</Link>)}</em>
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- mood
const MOODS: { name: Mood; means: string }[] = [
  { name: 'Keen', means: 'Booked, asked for a person, or hot' },
  { name: 'Open', means: 'Listening, still deciding' },
  { name: 'Cool', means: 'Said no or stop' },
]
function Moods() {
  const rows = MOODS.map((m) => ({ ...m, n: ANSWERED.filter((c) => moodOf(c) === m.name).length }))
  return (
    <>
      <div className="mood-bar" aria-hidden="true">
        {rows.map((m) => <i key={m.name} data-mood={m.name} style={{ flexGrow: m.n }}><b>{pct(m.n, ANSWERED.length)}%</b></i>)}
      </div>
      <ul className="mood-key">
        {rows.map((m) => <li key={m.name}><i data-mood={m.name} /><b>{m.name}</b> {m.n} <span>{m.means}</span></li>)}
      </ul>
      <div className="mood-voices">
        <h3>By AI voice</h3>
        <ul>
          {['Preeti', 'Rohit'].map((v) => {
            const mine = ANSWERED.filter((c) => c.agent === v)
            return (
              <li key={v}><span>{v}</span>
                <span className="mood-bar" aria-label={MOODS.map((m) => `${m.name} ${mine.filter((c) => moodOf(c) === m.name).length}`).join(', ')}>
                  {MOODS.map((m) => { const k = mine.filter((c) => moodOf(c) === m.name).length; return k ? <i key={m.name} data-mood={m.name} style={{ flexGrow: k }}>{k}</i> : null })}
                </span>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}

// ---------------------------------------------------------------- the two voices, in full
function Scorecard() {
  const sides = ['Preeti', 'Rohit'].map((name) => {
    const all = DAY.filter((c) => c.agent === name), u = up(all)
    return {
      name,
      rows: [
        ['Calls made', all.length],
        ['Picked up', `${pct(u.length, all.length)}%`],
        ['Still interested', LEADS.filter((c) => c.agent === name).length],
        ['Visits booked', visits(all)],
        ['Call to visit', `${pct(visits(all), all.length)}%`],
        ['Hot leads', u.filter((c) => c.score === 'Hot').length],
        ['Average talk', spoken(u.reduce((s, c) => s + c.seconds, 0) / (u.length || 1))],
        ['Telugu calls', u.filter((c) => c.lang === 'Telugu').length],
      ] as [string, string | number][],
    }
  })
  return (
    <table className="an-table score-table">
      <thead><tr><th scope="col"><span className="sr">Measure</span></th>{sides.map((s) => <th key={s.name} scope="col">{s.name}</th>)}</tr></thead>
      <tbody>
        {sides[0].rows.map(([k], i) => {
          const a = sides[0].rows[i][1], b = sides[1].rows[i][1]
          const na = parseFloat(String(a)), nb = parseFloat(String(b))
          return (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td data-best={na > nb}>{a}</td>
              <td data-best={nb > na}>{b}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// ---------------------------------------------------------------- each property as a funnel
function Funnels() {
  return (
    <ul className="pfun">
      {PLACES.map((p) => {
        const all = DAY.filter((c) => c.wants === p), u = up(all), keen = LEADS.filter((c) => c.wants === p), v = visits(all)
        const steps = [['Called', all.length], ['Picked up', u.length], ['Interested', keen.length], ['Visits', v]] as const
        return (
          <li key={p}>
            <h3>{p}<span>{pct(v, all.length)}% call to visit</span></h3>
            <div className="pfun-steps">
              {steps.map(([name, n], i) => (
                <span key={name} data-step={i}><small>{name}</small><b>{n}</b><u aria-hidden="true"><i style={{ width: `${(n / all.length) * 100}%` }} /></u></span>
              ))}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

// ---------------------------------------------------------------- talk length against how it ended
const TOP_S = 150
function TalkDots() {
  const groups = RESULTS.filter((r) => r.id !== 'none').map((r) => ({ ...r, calls: ANSWERED.filter((c) => c.result === r.id) })).filter((g) => g.calls.length)
  return (
    <div className="talkdots">
      {groups.map((g) => (
        <div key={g.id} className="td-row">
          <span className="td-name">{g.name}</span>
          <span className="td-track">
            {g.calls.map((c) => (
              <Link key={c.id} to={`/conversations/${c.id}`} className="dot">
                <i data-kind={kindOf(c.result)} style={{ left: `${(c.seconds / TOP_S) * 100}%` }}><em className="tip" data-edge={c.seconds > 100 ? 'right' : 'left'}><b>{c.name}</b><span>{length(c.seconds)}</span></em></i>
                <span className="sr">{c.name}, {length(c.seconds)}</span>
              </Link>
            ))}
          </span>
        </div>
      ))}
      <div className="td-row td-axis" aria-hidden="true"><span /><span className="td-track">{[0, 30, 60, 90, 120, 150].map((s) => <em key={s} style={{ left: `${(s / TOP_S) * 100}%` }}>{s ? length(s) : '0'}</em>)}</span></div>
    </div>
  )
}

// ---------------------------------------------------------------- best hours
function BestHours() {
  const rows = Array.from({ length: 8 }, (_, i) => { const all = DAY.filter((c) => Math.floor(c.at) === 10 + i); return { h: 10 + i, n: all.length, r: pct(up(all).length, all.length) } })
  const best = Math.max(...rows.map((r) => r.r))
  return (
    <ol className="best">
      {rows.map((r) => (
        <li key={r.h} data-best={r.r === best}>
          <span className="best-bar"><i style={{ height: `${r.r}%` }} /></span>
          <b>{r.r}%</b>
          <small>{clock(r.h).replace(':00', '')}</small>
        </li>
      ))}
    </ol>
  )
}

/** The same sample day, read more ways. */
export function Analytics() {
  return (
    <div className="sheet analytics">
      <div className="bar"><h1>Analytics</h1><p>Today’s {DAY.length} calls in depth, and the week so far</p></div>
      <div className="pair">
        <Part title="Last 7 days" aside={<ul className="key"><li><i data-kind="missed" />Called</li><li><i data-kind="spoke" />Picked up</li><li><i data-kind="visit" />Visits</li></ul>}><Week /></Part>
        <Part title="Pick-up rate by hour" aside={<p>Best hour in dark blue</p>}><BestHours /></Part>
      </div>
      <div className="pair">
        <Part title="Each property, call to visit"><Funnels /></Part>
        <Part title="Mood on the calls" aside={<p>{ANSWERED.length} picked up</p>}><Moods /></Part>
      </div>
      <div className="pair">
        <Part title="What held people back" aside={<p>From the calls, not counting visits</p>}><Held /></Part>
        <Part title="Preeti and Rohit, side by side" aside={<p>Better in blue</p>}><Scorecard /></Part>
      </div>
      <div className="pair">
        <Part title="Longer calls book visits" aside={<p>Each dot is one call, by how long it lasted</p>}><TalkDots /></Part>
        <Part title="Languages spoken"><Languages /></Part>
      </div>
    </div>
  )
}
