import { ResultMark, ScoreMark } from '../components/ui'
import { LEADS, SCORES } from '../data/day'
import { useFocus } from '../lib/focus'
import { Link } from '../lib/router'

const GROUPS = SCORES.map((s) => ({ ...s, leads: LEADS.filter((c) => c.score === s.name) }))

/** People to follow up, in four columns from hot to cold. */
export function Leads() {
  const focus = useFocus()
  return (
    <div className="sheet">
      <div className="bar"><h1>Leads</h1><p>{LEADS.length} people to follow up, the ones closest to buying first</p></div>
      <div className="board">
        {GROUPS.map((g) => (
          <section key={g.name}>
            <header><h2><ScoreMark score={g.name} /></h2><span className="num">{g.leads.length}</span><p>{g.means}</p></header>
            <ul>
              {g.leads.map((c) => (
                <li key={c.id} data-lit={focus?.has(c.name)}>
                  <Link to={`/calls/${c.id}`}>
                    <span className="lead-top"><b>{c.name}</b><span>{c.budget}</span></span>
                    <span className="lead-wants">{c.wants}</span>
                    <ResultMark result={c.result} />
                    <span className="lead-next">{c.next}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
