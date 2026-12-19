import { useState } from 'react'
import { Endings, Hours, Properties, Voices } from '../components/charts'
import { Kpis } from '../components/Kpis'
import { Theatre } from '../components/Theatre'
import { LiveLines } from '../components/Live'
import { Together } from '../components/Together'
import { Key, Part, ResultMark, ScoreMark } from '../components/ui'
import { PlayButton, Wave } from '../components/Wave'
import { CALLBACKS, conversation, CONVERSATIONS, DAY, PEAK, VISITS } from '../data/day'
import { useFocus } from '../lib/focus'
import { onNow, useLines } from '../lib/live'
import { Link } from '../lib/router'
import { clock, length } from '../lib/time'

const LATEST = [...DAY].reverse().slice(0, 6)

function OnNow() {
  const on = onNow(useLines()).length
  return <p>{on} of 4 lines</p>
}

export function Today() {
  const [view, setView] = useState("Follow-ups")
  const focus = useFocus()
  const lit = (name: string) => focus?.has(name)
  return (
    <>
    <h1 className="sr">Today</h1>
    <Theatre />
    <Kpis />
    <div className="views" role="group" aria-label="Today’s details">
      {['Follow-ups', 'Performance', 'Recordings'].map(name =>
        <button key={name} aria-pressed={name === view} onClick={() => setView(name)}>{name}</button>)}
    </div>
    {view === 'Performance' && <div className="split">
      <div className="sheet">
        <div className="pair">
          <Part title="Calls by the hour" aside={<Key />}><Hours /></Part>
          <Part title="How they ended"><Endings /></Part>
        </div>

        <div className="pair">
          <Part title="By property" aside={<p>Each dot is one person’s budget</p>}><Properties /></Part>
          <Part title="Preeti and Rohit"><Voices /></Part>
        </div>
      </div>

      <div className="side">
        <Part title="On the phone now" aside={<OnNow />}>
          <LiveLines />
        </Part>
        <Part title="Calls at the same time" aside={<p>{PEAK} at most</p>}><Together /></Part>
      </div>
    </div>}

    {view === 'Follow-ups' && <div className="pair coming">
      <Part title="Site visits booked" className="visits by-day">
        {VISITS.map((v) => (
          <div key={v.day}>
            <h3>{v.day}</h3>
            <ul>{v.calls.map((c) => <li key={c.id} data-lit={lit(c.name)}><Link to={`/conversations/${c.id}`}><span className="num">{c.visit![1]}</span><b>{c.name}</b><span>{c.wants}</span></Link></li>)}</ul>
          </div>
        ))}
      </Part>
      <Part title="Call back tomorrow" className="visits" aside={<Link to="/leads" className="more">All leads</Link>}>
        <ul>{CALLBACKS.map((c) => <li key={c.id} data-lit={lit(c.name)}><Link to={`/conversations/${c.id}`}><span className="num">{c.next!.replace('Call tomorrow, ', '')}</span><b>{c.name}</b><span>{c.wants}</span></Link></li>)}</ul>
      </Part>
    </div>}

    {view === 'Recordings' && <div className="pair lower">
        <Part title="Listen to a call" className="listen">
          <ul>
            {CONVERSATIONS.map((c) => (
              <li key={c.id} data-lit={lit(c.client)}>
                <PlayButton call={c} />
                <Link to={`/conversations/${c.id}`} className="who"><b>{c.client}</b><span>{c.wants}</span></Link>
                <Wave call={c} />
                <span className="num">{length(c.seconds)}</span>
                <ResultMark result={DAY.find((d) => d.talk === c.id)!.result} />
              </li>
            ))}
          </ul>
        </Part>

        <Part title="Latest calls" className="latest" aside={<Link to="/conversations" className="more">All {DAY.length} calls</Link>}>
          <table className="calls">
            <thead className="sr"><tr><th scope="col">Time</th><th scope="col">Name</th><th scope="col">Looking for</th><th scope="col">Length</th><th scope="col">Result</th><th scope="col">Score</th><th scope="col">Recording</th></tr></thead>
            <tbody>
              {LATEST.map((c) => (
                <tr key={c.id} data-missed={c.result === 'none'} data-lit={lit(c.name)}>
                  <td className="c-time">{clock(c.at)}</td>
                  <th scope="row" className="c-name"><Link to={`/conversations/${c.id}`}>{c.name}</Link></th>
                  <td className="c-wants">{c.wants}</td>
                  <td className="c-length">{c.seconds > 0 && length(c.seconds)}</td>
                  <td className="c-result"><ResultMark result={c.result} /></td>
                  <td className="c-score">{c.score && <ScoreMark score={c.score} />}</td>
                  <td className="c-talk">{c.talk && <PlayButton call={conversation(c.talk)!} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Part>
    </div>}
    </>
  )
}
