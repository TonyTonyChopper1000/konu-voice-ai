import { PageHead, ResultMark, ScoreMark } from '../components/ui'
import { ANSWERED, SCORES } from '../data/day'
import { useFocus } from '../lib/focus'
import { Link } from '../lib/router'

const OPEN = ANSWERED.filter((c) => c.next !== 'No more calls')
const GROUPS = SCORES.map((s) => ({ ...s, leads: OPEN.filter((c) => c.score === s.name) }))

export function Leads() {
  const focus = useFocus()
  return (
    <>
      <PageHead title="Leads">{OPEN.length} people to follow up, the ones closest to buying first.</PageHead>
      <section className="sheet leads">
        <table>
          <thead><tr><th scope="col">Name</th><th scope="col">Looking for</th><th scope="col">Budget</th><th scope="col">Last call</th><th scope="col">What happens next</th></tr></thead>
          {GROUPS.map((g) => (
            <tbody key={g.name}>
              <tr className="lead-band"><th colSpan={5} scope="rowgroup"><ScoreMark score={g.name} /><span>{g.means}</span></th></tr>
              {g.leads.map((c) => (
                <tr key={c.name} data-lit={focus?.has(c.name)}>
                  <th scope="row" className="c-name">{c.talk ? <Link to={`/calls/${c.talk}`}>{c.name}</Link> : c.name}</th>
                  <td className="c-wants">{c.wants}</td>
                  <td className="c-budget">{c.budget}</td>
                  <td className="c-result"><ResultMark result={c.result} /></td>
                  <td className="c-next">{c.next}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </section>
    </>
  )
}
