import { useState } from 'react'
import { Find } from '../components/charts'
import { LeadDrawer } from '../components/LeadDrawer'
import { ResultMark, ScoreMark } from '../components/ui'
import { intent, lakh, LEADS, PLACES, SCORES, type Call } from '../data/day'
import { useFocus } from '../lib/focus'

const SORTS: { name: string; by: (a: Call, b: Call) => number }[] = [
  { name: 'Closest to a visit', by: (a, b) => intent(b) - intent(a) },
  { name: 'Biggest budget', by: (a, b) => lakh(b.budget) - lakh(a.budget) },
  { name: 'Latest call', by: (a, b) => b.at - a.at },
]

/** People to follow up, in four columns from hot to cold. Choose one to see everything about them. */
export function Leads() {
  const focus = useFocus()
  const [find, setFind] = useState('')
  const [place, setPlace] = useState('')
  const [voice, setVoice] = useState('')
  const [sort, setSort] = useState(SORTS[0].name)
  const [open, setOpen] = useState<Call | null>(null)

  const q = find.trim().toLowerCase()
  const list = LEADS.filter((c) => (!q || c.name.toLowerCase().includes(q)) && (!place || c.wants === place) && (!voice || c.agent === voice))
    .sort(SORTS.find((s) => s.name === sort)!.by)
  const groups = SCORES.map((s) => ({ ...s, leads: list.filter((c) => c.score === s.name) }))

  return (
    <div className="sheet">
      <div className="bar">
        <h1>Leads</h1>
        <p>{list.length} of {LEADS.length} people to follow up</p>
        <div className="selects">
          <label><span className="sr">Property</span><select value={place} onChange={(e) => setPlace(e.target.value)}><option value="">All properties</option>{PLACES.map((p) => <option key={p}>{p}</option>)}</select></label>
          <label><span className="sr">AI voice</span><select value={voice} onChange={(e) => setVoice(e.target.value)}><option value="">Both voices</option><option>Preeti</option><option>Rohit</option></select></label>
          <label><span className="sr">Sort</span><select value={sort} onChange={(e) => setSort(e.target.value)}>{SORTS.map((s) => <option key={s.name}>{s.name}</option>)}</select></label>
        </div>
        <Find value={find} onChange={setFind} />
      </div>
      <div className="board">
        {groups.map((g) => (
          <section key={g.name}>
            <header><h2><ScoreMark score={g.name} /></h2><span className="num">{g.leads.length}</span><p>{g.means}</p></header>
            <ul>
              {g.leads.map((c) => (
                <li key={c.id} data-lit={focus?.has(c.name)}>
                  <button type="button" onClick={() => setOpen(c)} aria-haspopup="dialog">
                    <span className="lead-top"><b>{c.name}</b><span>{c.budget}</span></span>
                    <span className="lead-wants">{c.wants} · {c.agent}</span>
                    <ResultMark result={c.result} />
                    <span className="lead-intent" aria-label={`Chance of a visit ${intent(c)} out of 100`}><i style={{ width: `${intent(c)}%` }} /><em>{intent(c)}</em></span>
                    <span className="lead-next">{c.next}</span>
                  </button>
                </li>
              ))}
              {g.leads.length === 0 && <li className="none">Nobody here</li>}
            </ul>
          </section>
        ))}
      </div>
      {open && <LeadDrawer call={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
