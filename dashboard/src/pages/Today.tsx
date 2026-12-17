import { AskHero } from '../components/Ask'
import { Day3D } from '../components/Day3D'
import { LiveLines } from '../components/Live'
import { Together } from '../components/Together'
import { ResultMark, Sheet } from '../components/ui'
import { PlayButton, Wave } from '../components/Wave'
import { ANSWERED, CALLBACKS, CONVERSATIONS, count, DAY, PEAK, RESULTS, VISITS } from '../data/day'
import { onNow, useLines } from '../lib/live'
import { Link } from '../lib/router'
import { length } from '../lib/time'

const ENDINGS = RESULTS.map((r) => ({ ...r, n: count(r.id) })).sort((a, b) => b.n - a.n)
const MOST = Math.max(...ENDINGS.map((e) => e.n))

function Now() {
  const on = onNow(useLines()).length
  return <p>{on === 0 ? 'Nobody is' : on === 1 ? '1 person is' : `${on} people are`} on the phone right now.<br />{ANSWERED.length} picked up earlier today.</p>
}

export function Today() {
  return (
    <>
      <div className="hero">
        <div className="today-head">
          <h1>{DAY.length} calls,<br />{count('visit')} visits booked</h1>
          <Now />
          <AskHero />
        </div>
        <Day3D />
      </div>

      <div className="today-grid">
        <Sheet title="On the phone now" className="live">
          <LiveLines />
        </Sheet>

        <Sheet title="Calls at the same time" className="most" aside={<p>{PEAK} at most</p>}>
          <Together />
        </Sheet>

        <Sheet title="Listen to a call" className="listen" aside={<Link to="/calls" className="more">All calls</Link>}>
          <ul>
            {CONVERSATIONS.map((c) => {
              const call = DAY.find((d) => d.talk === c.id)!
              return (
                <li key={c.id}>
                  <PlayButton call={c} />
                  <Link to={`/calls/${c.id}`} className="who"><b>{c.client}</b><span>{c.wants}</span></Link>
                  <Wave call={c} />
                  <span className="listen-end"><ResultMark result={call.result} /><span>{length(c.seconds)}</span></span>
                </li>
              )
            })}
          </ul>
        </Sheet>

        <Sheet title="How the calls ended" className="endings">
          <ul>
            {ENDINGS.map((e) => (
              <li key={e.id}>
                <span>{e.name}</span>
                <i data-kind={e.id} style={{ width: `${(e.n / MOST) * 100}%` }} />
                <b>{e.n}</b>
              </li>
            ))}
          </ul>
        </Sheet>

        <Sheet title="Site visits booked" className="visits">
          <div className="visit-days">
            {VISITS.map((v) => (
              <div key={v.day}>
                <h3>{v.day}</h3>
                <ul>
                  {v.calls.map((c) => <li key={c.name}><b>{c.visit![1]}</b><span>{c.name}<small>{c.wants}</small></span></li>)}
                </ul>
              </div>
            ))}
          </div>
        </Sheet>

        <Sheet title="Asked for a call back" className="backs" aside={<Link to="/leads" className="more">All leads</Link>}>
          <ul>
            {CALLBACKS.map((c) => <li key={c.name}><span><b>{c.name}</b>{c.wants}</span><span>{c.next!.replace('Call tomorrow', 'Tomorrow')}</span></li>)}
          </ul>
        </Sheet>
      </div>
    </>
  )
}
