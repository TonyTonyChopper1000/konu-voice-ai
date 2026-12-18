import { ArrowLeft, Download } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CallDetail } from '../components/CallDetail'
import { Find } from '../components/charts'
import { ResultMark, ScoreMark } from '../components/ui'
import { PlayButton } from '../components/Wave'
import { callById, conversation, DAY, LANGS, PLACES, resultName, type Call } from '../data/day'
import { useFocus } from '../lib/focus'
import { Link } from '../lib/router'
import { clock, length, spoken } from '../lib/time'

const FILTERS: { name: string; keep: (c: Call) => boolean }[] = [
  { name: 'All', keep: () => true },
  { name: 'Recorded', keep: (c) => Boolean(c.talk) },
  { name: 'Picked up', keep: (c) => c.result !== 'none' },
  { name: 'Visit booked', keep: (c) => c.result === 'visit' },
  { name: 'No answer', keep: (c) => c.result === 'none' },
]

function csv(rows: Call[]) {
  const cell = (v: unknown) => `"${String(v ?? '').replace(/\u00a0/g, ' ').replace(/"/g, '""')}"`
  const head = ['Time', 'Name', 'Looking for', 'AI voice', 'Language', 'Seconds', 'Result', 'Score', 'Budget', 'Held back by', 'Next']
  const body = rows.map((c) => [clock(c.at), c.name, c.wants, c.agent, c.lang, c.seconds, resultName(c.result), c.score, c.budget, c.held, c.next].map(cell).join(','))
  const url = URL.createObjectURL(new Blob([[head.map(cell).join(','), ...body].join('\n')], { type: 'text/csv' }))
  const a = document.createElement('a')
  a.href = url; a.download = 'konu-calls.csv'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** The whole day on the left, one call on the right. */
export function Calls({ open }: { open?: Call }) {
  const [filter, setFilter] = useState(FILTERS[0])
  const [find, setFind] = useState('')
  const focus = useFocus()
  const shown = open ?? callById('suresh')!
  const [place, setPlace] = useState('')
  const [voice, setVoice] = useState('')
  const [score, setScore] = useState('')
  const [lang, setLang] = useState('')
  const rows = DAY.filter((c) => filter.keep(c) && c.name.toLowerCase().includes(find.trim().toLowerCase())
    && (!place || c.wants === place) && (!voice || c.agent === voice) && (!score || c.score === score) && (!lang || c.lang === lang))
  const up = rows.filter((c) => c.result !== 'none')
  const talk = up.reduce((n, c) => n + c.seconds, 0)
  const any = place || voice || score || lang
  const side = useRef<HTMLDivElement>(null)
  useEffect(() => { side.current?.scrollTo(0, 0) }, [shown])

  return (
    <div className="split calls-page" data-one={Boolean(open)}>
      <div className="sheet">
        <div className="bar">
          <h1>Calls</h1>
          <div className="filters" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button key={f.name} type="button" aria-pressed={f === filter} onClick={() => setFilter(f)}>{f.name} <span>{DAY.filter(f.keep).length}</span></button>
            ))}
          </div>
          <Find value={find} onChange={setFind} />
          <div className="selects">
            <label><span className="sr">Property</span><select value={place} onChange={(e) => setPlace(e.target.value)}><option value="">All properties</option>{PLACES.map((p) => <option key={p}>{p}</option>)}</select></label>
            <label><span className="sr">AI voice</span><select value={voice} onChange={(e) => setVoice(e.target.value)}><option value="">Both voices</option><option>Preeti</option><option>Rohit</option></select></label>
            <label><span className="sr">Score</span><select value={score} onChange={(e) => setScore(e.target.value)}><option value="">Any score</option>{['Hot', 'Warm', 'Normal', 'Cold'].map((s) => <option key={s}>{s}</option>)}</select></label>
            <label><span className="sr">Language</span><select value={lang} onChange={(e) => setLang(e.target.value)}><option value="">Any language</option>{LANGS.map((l) => <option key={l}>{l}</option>)}</select></label>
            {any && <button type="button" className="quiet" onClick={() => { setPlace(''); setVoice(''); setScore(''); setLang('') }}>Clear</button>}
            <button type="button" className="ghost csv" onClick={() => csv(rows)}><Download size={15} aria-hidden="true" />Export CSV</button>
          </div>
        </div>
        <p className="summary-line"><b>{rows.length}</b> calls · <b>{up.length}</b> picked up · <b>{rows.filter((c) => c.result === 'visit').length}</b> visits booked · <b>{talk ? spoken(talk) : '0 s'}</b> of talk</p>
        <table className="calls">
          <thead><tr><th scope="col">Time</th><th scope="col">Name</th><th scope="col">Looking for</th><th scope="col">Voice</th><th scope="col">Language</th><th scope="col">Length</th><th scope="col">Result</th><th scope="col">Score</th><th scope="col"><span className="sr">Recording</span></th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} data-missed={c.result === 'none'} data-lit={focus?.has(c.name)} data-open={c === shown}>
                <td className="c-time">{clock(c.at)}</td>
                <th scope="row" className="c-name"><Link to={`/calls/${c.id}`} stay>{c.name}</Link></th>
                <td className="c-wants">{c.wants}</td>
                <td className="c-voice">{c.agent}</td>
                <td className="c-lang">{c.lang ?? '—'}</td>
                <td className="c-length">{c.seconds > 0 && length(c.seconds)}</td>
                <td className="c-result"><ResultMark result={c.result} /></td>
                <td className="c-score">{c.score && <ScoreMark score={c.score} />}</td>
                <td className="c-talk">{c.talk && <PlayButton call={conversation(c.talk)!} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="nothing">No call matches. Clear the name, or choose All.</p>}
      </div>
      <div className="side" ref={side} tabIndex={-1}>
        <Link to="/calls" className="back"><ArrowLeft size={16} aria-hidden="true" />All calls</Link>
        <h1 className="sr alone">Call with {shown.name}</h1>
        <CallDetail key={shown.id} call={shown} />
      </div>
    </div>
  )
}
