import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DAY, resultName, type Call } from '../data/day'
import { go, Link } from '../lib/router'
import { clock } from '../lib/time'
import { kindOf } from './ui'

// One day, midnight to midnight, as one wave. It rises at 7 am and sets at 7 pm, when calling stops.
const wave = (h: number) => {
  const s = Math.sin(((h - 7) / 12) * Math.PI)
  return 0.64 * s + 0.36 * (Math.sqrt(s * s + 0.06) - 0.245) // tall by day, shallow by night, no kink at the horizon
}

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step)

const HOURS = [7, 10, 13, 16, 19]
const TALKS = DAY.filter((c) => c.talk)

/** Every call of the day, hung on the curve at the minute it was made. */
export function DayCurve() {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [near, setNear] = useState<Call | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  const small = width > 0 && width < 780
  const horizon = !small ? 392 : width < 560 ? 168 : 232
  const tall = !small ? 318 : width < 560 ? 142 : 200
  const height = horizon + (small ? 58 : 92)

  // the sky ends exactly at this horizon, whatever the heading above it does
  useLayoutEffect(() => {
    const app = box.current?.closest<HTMLElement>('.app')
    if (!app || !box.current || !width) return
    const fit = () => {
      if (!box.current) return
      const top = box.current.getBoundingClientRect().top - app.getBoundingClientRect().top
      app.style.setProperty('--sky-h', `${Math.round(top + horizon)}px`)
    }
    fit()
    void document.fonts?.ready.then(fit)
    return () => { app.style.removeProperty('--sky-h') }
  }, [width, horizon])

  const { x, y, before, day, after, calls } = useMemo(() => {
    // small screens zoom in on the calling hours, so the dots have room
    const [from, to] = small ? [5.5, 20.5] : [0, 24]
    const x = (h: number) => ((h - from) / (to - from)) * width
    const y = (h: number) => horizon - wave(h) * tall
    const path = (a: number, b: number) => range(a, b, 0.1).map((h, i) => `${i ? 'L' : 'M'}${x(h).toFixed(1)} ${y(h).toFixed(1)}`).join('')
    return { x, y, before: path(from, 7), day: path(7, 19), after: path(19, to), calls: path(10, 19) }
  }, [width, horizon, tall, small])

  const size = small ? (width < 560 ? 3 : 4) : 5

  return (
    <div className="day flat" ref={box} data-small={small} data-ready="true">
      {width > 0 && (
        <div className="day-plot" style={{ height }}>
          <svg width={width} height={height} aria-hidden="true">
            <line className="horizon" x1="0" x2={width} y1={horizon} y2={horizon} />
            <path className="curve night" d={before} />
            <path className="curve night" d={after} />
            <path className="curve light" d={day} pathLength={1} />
            <path className="curve calls" d={calls} pathLength={1} />
            <g className="dots" onPointerLeave={() => setNear(null)}>
              {DAY.map((c) => {
                const kind = kindOf(c.result)
                return (
                  <g key={c.name} data-kind={kind} data-near={near === c} data-talk={Boolean(c.talk)} onPointerEnter={() => setNear(c)} onClick={() => (c.talk ? go(`/calls/${c.talk}`) : setNear(c))}>
                    <circle className="reach" cx={x(c.at)} cy={y(c.at) + (c.line - 2) * (small ? 5 : 9)} r={small ? 7 : 10} />
                    <circle className="dot" cx={x(c.at)} cy={y(c.at) + (c.line - 2) * (small ? 5 : 9)} r={kind === 'visit' ? size + 2.5 : kind === 'missed' ? size - 1 : size} />
                  </g>
                )
              })}
            </g>
            {!small && TALKS.map((c) => {
              const right = c.at > 13
              const x1 = x(c.at) + 14
              return <path key={c.name} className="lead" d={`M${x1} ${y(c.at)}H${x1 + (right ? 18 : 26)}`} />
            })}
          </svg>

          {HOURS.map((h) => (
            <span key={h} className="hour" style={{ left: x(h) + (h === 7 ? 14 : h === 19 ? -14 : 0), top: horizon + 12 }}>{clock(h).replace(':00', '')}</span>
          ))}

          {!small && TALKS.map((c) => (
            <Link key={c.name} to={`/calls/${c.talk}`} className="talk" style={{ left: x(c.at) + (c.at > 13 ? 34 : 42), top: y(c.at) }}>
              <b>{c.name}</b>
              <span>{clock(c.at)}{(width > 980 || c.at > 13) && `, ${resultName(c.result).toLowerCase()}`}</span>
            </Link>
          ))}

          <p className="readout" data-on={Boolean(near)} style={{ left: x(13.3), top: horizon - (small ? 34 : 66) }}>
            {near ? <><b>{near.name}, {clock(near.at)}</b><span>{resultName(near.result)}</span></> : <span>Each dot is one call</span>}
          </p>
        </div>
      )}
      <Legend />
    </div>
  )
}

export function Legend() {
  return (
    <ul className="legend">
      <li><i data-kind="visit" />Visit booked</li>
      <li><i data-kind="spoke" />Picked up</li>
      <li><i data-kind="missed" />No answer</li>
    </ul>
  )
}
