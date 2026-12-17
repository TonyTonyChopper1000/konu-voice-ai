import { Play, SkipForward } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ANSWERED, LEADS, resultName } from '../data/day'
import { startFlow, STEPS, type Spot } from '../lib/flow'
import { setPaused, usePaused } from '../lib/motion'
import { go } from '../lib/router'
import { clock } from '../lib/time'
import { MotionButton } from './Live'

const [CALLED, UP, KEEN, VISITS] = STEPS
const part = (n: number, of: number) => `${Math.round((n / of) * 100)}% of the ${of}`
const ROWS = [
  { name: 'People called', note: 'Since 10 am', lost: `${CALLED - ANSWERED.length} did not pick up` },
  { name: 'Picked up', note: `${part(UP, CALLED)} called`, lost: `${UP - LEADS.length} want no more calls` },
  { name: 'Still interested', note: part(KEEN, UP), lost: `${KEEN - VISITS} still deciding` },
  { name: 'Visits booked', note: part(VISITS, UP), lost: '' },
]
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Today's calls as one stream. Everybody in it is a real row of the day, and leaves where that call ended. */
export function Hero() {
  const list = useRef<HTMLOListElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const numbers = useRef<(HTMLSpanElement | null)[]>([])
  const flow = useRef<ReturnType<typeof startFlow>>(null)
  const [time, setTime] = useState<string | null>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const [ready, setReady] = useState(still)
  const paused = usePaused()

  useEffect(() => {
    const f = startFlow(list.current!, canvas.current!, {
      counts: (n) => n.forEach((x, i) => { const el = numbers.current[i]; if (el) el.textContent = String(x) }),
      clock: (at) => setTime(at === null ? null : clock(at)),
      ready: setReady,
      spot: setSpot,
    })
    flow.current = f
    if (still()) setPaused(true)
    document.fonts.load("600 13px 'Schibsted Grotesk Variable'").finally(() => f.begin(still()))
    return () => f.end()
  }, [])
  useEffect(() => { flow.current?.motion(!paused) }, [paused])

  const open = (e: MouseEvent) => { const c = flow.current?.at(e.clientX, e.clientY); if (c) go(`/calls/${c.id}`) }
  const c = spot?.call

  return (
    <section className="hero" aria-labelledby="hero-title">
      <header>
        <h2 id="hero-title">From call to visit</h2>
        <div className="hero-tools">
          {time
            ? <><span className="hero-clock">{time}</span><button type="button" className="quiet" onClick={() => flow.current?.finish()}><SkipForward size={14} aria-hidden="true" />Skip to now</button></>
            : <button type="button" className="quiet" onClick={() => { setPaused(false); flow.current?.replay() }}><Play size={14} aria-hidden="true" />Play the day</button>}
          <MotionButton />
        </div>
      </header>
      <ol className="funnel" ref={list} data-ready={ready}>
        {ROWS.map((r, i) => (
          <li key={r.name}>
            <p className="f-name">{r.name}</p>
            <p className="f-n"><span className="sr">{STEPS[i]}</span><span aria-hidden="true" ref={(el) => { numbers.current[i] = el }}>{STEPS[i]}</span></p>
            <p className="f-note">{r.note}</p>
            <div className="f-band" />
            <p className="f-lost">{r.lost}</p>
          </li>
        ))}
        <li className="f-stream" aria-hidden="true">
          <canvas ref={canvas} onClick={open} />
          {spot && c && (
            <span className="tip f-tip" style={{ left: spot.x, top: spot.y }}>
              <b>{c.name}</b>
              <span>{c.wants}</span>
              <span>{resultName(c.result)}{c.visit ? `, ${c.visit[0]} ${c.visit[1]}` : ''}</span>
            </span>
          )}
        </li>
      </ol>
    </section>
  )
}
