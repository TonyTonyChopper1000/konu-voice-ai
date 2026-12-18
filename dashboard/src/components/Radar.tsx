import { Play, SkipForward } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { DAY, NOW, resultName, type Call } from '../data/day'
import { onNow, useLines } from '../lib/live'
import { setPaused, usePaused } from '../lib/motion'
import { countsAt, startRadar, type Spot } from '../lib/radar'
import { go, Link } from '../lib/router'
import { clock } from '../lib/time'
import { MotionButton } from './Live'
import { kindOf } from './ui'

const FINAL = countsAt(NOW)
const STEPS = [
  { name: 'People called', note: () => 'since 10 am', lost: (n: number[]) => `${n[0] - n[1]} did not pick up` },
  { name: 'Picked up', note: (n: number[]) => `${pct(n[1], n[0])} of called`, lost: (n: number[]) => `${n[1] - n[2]} want no more calls` },
  { name: 'Still interested', note: (n: number[]) => `${pct(n[2], n[1])} of picked up`, lost: (n: number[]) => `${n[2] - n[3]} still deciding` },
  { name: 'Visits booked', note: (n: number[]) => `${pct(n[3], n[1])} of picked up`, lost: () => 'pink on the radar' },
]
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '0%')
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const LATEST = [...DAY].reverse().slice(0, 5)

/** The day as a radar: every call is a blip, and the closer to the core, the closer to a visit. */
export function Radar() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const radar = useRef<ReturnType<typeof startRadar>>(null)
  const [n, setN] = useState(still() ? FINAL : [0, 0, 0, 0])
  const [time, setTime] = useState<number | null>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const [feed, setFeed] = useState<Call[]>(still() ? LATEST : [])
  const paused = usePaused()
  const on = onNow(useLines()).length

  useEffect(() => {
    const r = startRadar(canvas.current!, {
      counts: setN,
      clock: setTime,
      spot: setSpot,
      event: (c) => setFeed((f) => [c, ...f].slice(0, 5)),
    })
    radar.current = r
    if (still()) setPaused(true)
    document.fonts.load("600 11px 'Schibsted Grotesk Variable'").finally(() => r.begin(still()))
    return () => r.end()
  }, [])
  useEffect(() => { radar.current?.motion(!paused) }, [paused])

  const move = (e: MouseEvent) => setSpot(radar.current?.at(e.clientX, e.clientY) ?? null)
  const open = (e: MouseEvent) => { const s = radar.current?.at(e.clientX, e.clientY); if (s) go(`/calls/${s.call.id}`) }
  const replay = () => { setPaused(false); setFeed([]); radar.current?.replay() }
  const c = spot?.call

  return (
    <section className="hero rh" aria-labelledby="hero-title">
      <header className="rh-head">
        <div>
          <p className="rh-live"><i aria-hidden="true" />Live · {time ? clock(time) : clock(NOW)} · {on} of 4 lines on a call</p>
          <h2 id="hero-title">From call to visit</h2>
        </div>
        <div className="rh-tools">
          {time
            ? <button type="button" className="rh-btn" onClick={() => radar.current?.finish()}><SkipForward size={14} aria-hidden="true" />Skip to now</button>
            : <button type="button" className="rh-btn" onClick={replay}><Play size={14} aria-hidden="true" />Play the day</button>}
          <MotionButton />
        </div>
      </header>

      <div className="rh-body">
        <div className="rh-radar">
          <canvas ref={canvas} aria-hidden="true" onMouseMove={move} onMouseLeave={() => { radar.current?.at(-999, -999); setSpot(null) }} onClick={open} style={{ cursor: spot ? 'pointer' : 'default' }} />
          {spot && c && (
            <span className="tip rh-tip" style={{ left: spot.x, top: spot.y }}>
              <b>{c.name}</b>
              <span>{c.wants}</span>
              <span><i data-kind={kindOf(c.result)} />{resultName(c.result)} · {clock(c.at)}{c.visit ? ` · ${c.visit[0]} ${c.visit[1]}` : ''}</span>
            </span>
          )}
          <ul className="rh-key" aria-hidden="true">
            <li><i data-kind="visit" />Visit booked</li>
            <li><i data-kind="spoke" />Picked up</li>
            <li><i data-kind="missed" />No answer</li>
            <li><i className="rh-k-live" />On a call now</li>
          </ul>
          <p className="sr">A radar of today's {DAY.length} calls. Each call sits at the time it was made, and closer to the middle the further it got.</p>
        </div>

        <div className="rh-panel">
          <ol className="rh-funnel">
            {STEPS.map((s, i) => (
              <li key={s.name} data-step={i}>
                <p className="rh-name">{s.name}</p>
                <p className="rh-n">{n[i]}</p>
                <p className="rh-note">{s.note(n)}</p>
                <span className="rh-bar" aria-hidden="true"><i style={{ width: `${(n[i] / FINAL[0]) * 100}%` }} /></span>
                <p className="rh-lost">{s.lost(n)}</p>
              </li>
            ))}
          </ol>
          <div className="rh-feed">
            <h3>{time ? 'As it happened' : 'Latest'}</h3>
            <ul aria-live="off">
              {feed.map((f) => (
                <li key={f.id}>
                  <Link to={`/calls/${f.id}`}>
                    <span className="rh-t">{clock(f.at)}</span>
                    <i data-kind={kindOf(f.result)} />
                    <b>{f.name}</b>
                    <span className="rh-r">{resultName(f.result)}{f.visit ? `, ${f.visit[0]}` : ''}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  )
}
