import { useState } from 'react'
import { PageHead, ResultMark, ScoreMark } from '../components/ui'
import { PlayButton } from '../components/Wave'
import { conversation, DAY, type Call } from '../data/day'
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

export function Calls() {
  const [filter, setFilter] = useState(FILTERS[0])
  const focus = useFocus()
  const rows = DAY.filter(filter.keep)
  return (
    <>
      <PageHead title="Calls">Every call of the day, with how it ended. Open a recorded one to hear it and read the summary.</PageHead>
      <section className="sheet log">
        <div className="filters" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.name} type="button" aria-pressed={f === filter} onClick={() => setFilter(f)}>{f.name} <span>{DAY.filter(f.keep).length}</span></button>
          ))}
        </div>
        <table>
          <thead><tr><th scope="col">Time</th><th scope="col">Name</th><th scope="col">Looking for</th><th scope="col">Voice</th><th scope="col">Length</th><th scope="col">Result</th><th scope="col">Score</th><th scope="col">Recording</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.name} data-missed={c.result === 'none'} data-lit={focus?.has(c.name)}>
                <td className="c-time">{clock(c.at)}</td>
                <th scope="row" className="c-name">{c.talk ? <Link to={`/calls/${c.talk}`}>{c.name}</Link> : c.name}</th>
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
      </section>
    </>
  )
}
