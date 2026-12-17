import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { DAY, NOW, resultName, type Call } from '../data/day'
import { focusOn, useFocus } from '../lib/focus'
import { clockNow, onNow, useLines } from '../lib/live'
import { still, usePaused } from '../lib/motion'
import { go, Link } from '../lib/router'
import { clock } from '../lib/time'
import type { DayScene, Frame } from '../scene/day'
import { DayCurve, Legend } from './DayCurve'
import { kindOf } from './ui'

const HOURS = [7, 10, 13, 16, 19]
const TALKS = DAY.filter((c) => c.talk)
const BEADS = DAY.map((c) => ({ name: c.name, at: c.at, line: c.line, seconds: c.seconds, kind: kindOf(c.result) }))
const LABELS = TALKS.map((c) => ({ name: c.name, side: c.at > 13 ? 'out' as const : 'in' as const }))

/** The day's calls on KONU's phone lines, in 3D. Falls back to the flat curve where WebGL is missing. */
export function Day3D() {
  const [flat, setFlat] = useState(false)
  // two separate components, so the scene takes its measurements with it when it leaves
  return flat ? <DayCurve /> : <DayScene3D onFail={() => setFlat(true)} />
}

function DayScene3D({ onFail }: { onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<DayScene | null>(null)
  const talks = useRef<(HTMLAnchorElement | null)[]>([])
  const hours = useRef<(HTMLSpanElement | null)[]>([])
  const now = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(0)
  const [near, setNear] = useState<Call | null>(null)
  const [state, setState] = useState<'loading' | 'ready'>('loading')
  const fail = useRef(onFail)
  const focus = useFocus()
  const paused = usePaused()
  const lines = useLines()

  const small = width > 0 && width < 900
  const height = !small ? 468 : width < 560 ? 250 : 330

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setWidth(el.clientWidth)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  // the sky ends exactly at the horizon of the scene, whatever the heading above it does
  useLayoutEffect(() => {
    const app = box.current?.closest<HTMLElement>('.app')
    if (!app || !box.current || !width) return
    const fit = () => {
      if (!box.current) return
      const top = box.current.getBoundingClientRect().top - app.getBoundingClientRect().top
      app.style.setProperty('--sky-h', `${Math.round(top + height)}px`)
    }
    fit()
    void document.fonts?.ready.then(fit)
    return () => { app.style.removeProperty('--sky-h') }
  }, [width, height])

  useEffect(() => {
    let gone = false
    const put = (el: HTMLElement | null | undefined, x: number, y: number) => { if (el) el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` }
    const onFrame = (f: Frame) => {
      TALKS.forEach((c, i) => {
        const p = f.beads.get(c.name)
        const el = talks.current[i]
        const lead = f.leads.get(c.name) ?? 0
        if (!p || !el) return
        put(el, p.x + lead, p.y)
        el.style.setProperty('--lead', `${Math.round(lead)}px`)
      })
      f.hours.forEach((p, i) => put(hours.current[i], p.x, p.y))
      put(now.current, f.now.x, f.now.y)
    }
    import('../scene/day').then(({ createDay }) => {
      if (gone || !canvas.current) return
      scene.current = createDay(canvas.current, { beads: BEADS, labels: LABELS, now: NOW, hours: HOURS, still: still(), onFrame })
      setState('ready')
    }).catch(() => { if (!gone) fail.current() })
    return () => { gone = true; scene.current?.dispose(); scene.current = null }
  }, [])

  useEffect(() => {
    if (state !== 'ready' || !width) return
    scene.current?.resize(width, height, small ? 0.1 : 0.36, small ? 0.9 : 0.87, Math.min(window.devicePixelRatio || 1, 2))
  }, [state, width, height, small])
  useEffect(() => { scene.current?.setFocus(focus) }, [focus, state])
  useEffect(() => { scene.current?.setPaused(paused) }, [paused, state])
  useEffect(() => { scene.current?.setNear(near?.name ?? null) }, [near, state])
  const talking = lines.slice(0, 3).map((l) => l.state === 'talking')
  const key = talking.join()
  useEffect(() => { scene.current?.setTalking(key.split(',').map((k) => k === 'true')) }, [key, state])

  const find = (e: PointerEvent<HTMLDivElement>, reach: number) => {
    const r = e.currentTarget.getBoundingClientRect()
    const name = scene.current?.pick(e.clientX - r.left, e.clientY - r.top, reach)
    return DAY.find((c) => c.name === name) ?? null
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    if (!still()) scene.current?.lookAt(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1)
    const c = find(e, 20)
    if (c !== near) setNear(c)
  }
  const on = onNow(lines).length

  return (
    <div className="day" ref={box} data-small={small} data-ready={state === 'ready'}>
      <div
        className="day-plot" style={{ height: height + 44 }} data-talk={Boolean(near?.talk)}
        onPointerMove={move} onPointerLeave={() => { scene.current?.lookAt(0, 0); setNear(null) }}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a, button')) return
          const c = find(e as unknown as PointerEvent<HTMLDivElement>, 26)
          setNear(c)
          if (c?.talk) go(`/calls/${c.talk}`)
        }}
      >
        <canvas ref={canvas} style={{ width, height }} aria-hidden="true" />
        <p className="sr">A picture of the day: every call as a bead on one of three phone lines. The Calls page lists the same calls.</p>
        {HOURS.map((h, i) => <span key={h} className="hour" ref={(el) => { hours.current[i] = el }}><span>{clock(h).replace(':00', '')}</span></span>)}
        {!small && TALKS.map((c, i) => (
          <Link key={c.name} to={`/calls/${c.talk}`} className="talk" side={c.at > 13 ? 'right' : 'in'} hold={(el) => { talks.current[i] = el }}>
            <b>{c.name}</b>
            <span>{clock(c.at)}, {resultName(c.result).toLowerCase()}</span>
          </Link>
        ))}
        <span className="now" ref={now} data-in={width < 560}><span><b>{on}</b> on now<small>{clock(clockNow())}</small></span></span>
        <div className="readout">
          {near ? <><b>{near.name}, {clock(near.at)}</b><span>{resultName(near.result)}, line {near.line}</span></> : focus ? <><span>Showing {focus.size} {focus.size === 1 ? 'call' : 'calls'}</span><button type="button" onClick={() => focusOn(null)}>Show all calls</button></>
            : <span>Three phone lines. Each bead is a call.</span>}
        </div>
      </div>
      <Legend />
    </div>
  )
}
