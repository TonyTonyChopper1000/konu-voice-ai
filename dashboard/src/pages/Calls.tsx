import { ArrowLeft } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CallDetail } from '../components/CallDetail'
import { Find } from '../components/charts'
import { ResultMark, ScoreMark } from '../components/ui'
import { PlayButton } from '../components/Wave'
import { callById, conversation, DAY, type Call } from '../data/day'
import { useFocus } from '../lib/focus'
import { Link } from '../lib/router'
import { clock, length } from '../lib/time'

const FILTERS: { name: string; keep: (c: Call) => boolean }[] = [
  { name: 'All', keep: () => true },
  { name: 'Recorded', keep: (c) => Boolean(c.talk) },
  { name: 'Picked up', keep: (c) => c.result !== 'none' },
  { name: 'Visit booked', keep: (c) => c.result === 'visit' },
  { name: 'No answer', keep: (c) => c.result === 'none' },
]

/** The whole day on the left, one call on the right. */
export function Calls({ open }: { open?: Call }) {
  const [filter, setFilter] = useState(FILTERS[0])
  const [find, setFind] = useState('')
  const focus = useFocus()
  const shown = open ?? callById('suresh')!
  const rows = DAY.filter((c) => filter.keep(c) && c.name.toLowerCase().includes(find.trim().toLowerCase()))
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
        </div>
        <table className="calls">
          <thead><tr><th scope="col">Time</th><th scope="col">Name</th><th scope="col">Looking for</th><th scope="col">Voice</th><th scope="col">Length</th><th scope="col">Result</th><th scope="col">Score</th><th scope="col"><span className="sr">Recording</span></th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} data-missed={c.result === 'none'} data-lit={focus?.has(c.name)} data-open={c === shown}>
                <td className="c-time">{clock(c.at)}</td>
                <th scope="row" className="c-name"><Link to={`/calls/${c.id}`} stay>{c.name}</Link></th>
                <td className="c-wants">{c.wants}</td>
                <td className="c-voice">{c.agent}</td>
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
