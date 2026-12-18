import { ArrowUpRight, Pause, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ANSWERED, CONVERSATIONS, DAY, LEADS, NOW, count, resultName } from '../data/day'
import { onNow, useLines } from '../lib/live'
import { setPaused, usePaused } from '../lib/motion'
import { seek, toggle, usePlayer } from '../lib/player'
import { Link } from '../lib/router'
import { clock, length } from '../lib/time'
import { startWaves } from '../lib/voicewave'
import { MotionButton } from './Live'
import { kindOf } from './ui'

const SPEED = 1.15
const HOLD = 4 // seconds the outcome stays up before the next call
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const STEPS = [
  { name: 'People called', n: DAY.length, note: 'since 10 am' },
  { name: 'Picked up', n: ANSWERED.length, note: `${Math.round((ANSWERED.length / DAY.length) * 100)}% of called` },
  { name: 'Still interested', n: LEADS.length, note: `${Math.round((LEADS.length / ANSWERED.length) * 100)}% of picked up` },
  { name: 'Visits booked', n: count('visit'), note: `${Math.round((count('visit') / ANSWERED.length) * 100)}% of picked up` },
]
const rowOf = (id: string) => DAY.find((d) => d.talk === id)!
const turnAt = (turns: { from: number; to: number }[], t: number) => turns.findIndex((x) => t >= x.from && t < x.to)
const lastStarted = (turns: { from: number }[], t: number) => turns.findLastIndex((x) => t >= x.from)

/** The AI on the phone: real sample calls replayed as moving voice waves and a live transcript. */
export function Theatre() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const waves = useRef<ReturnType<typeof startWaves>>(null)
  const [idx, setIdx] = useState(0)
  const [view, setView] = useState({ turn: -1, part: 0, done: false })
  const [counts, setCounts] = useState(still() ? STEPS.map((s) => s.n) : STEPS.map(() => 0))
  const time = useRef(0)
  const idxRef = useRef(0)
  const paused = usePaused()
  const conv = CONVERSATIONS[idx]
  const player = usePlayer(conv.id)
  const playerRef = useRef(player)
  playerRef.current = player
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const on = onNow(useLines()).length

  const choose = (i: number) => {
    if (playerRef.current.playing) toggle(CONVERSATIONS[idxRef.current].id)
    idxRef.current = i; time.current = 0; setIdx(i)
  }

  // the clock that drives the words and the waves
  useEffect(() => {
    if (still()) { setPaused(true); time.current = CONVERSATIONS[0].turns[3].to - 0.01 }
    let raf = 0, last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now
      const c = CONVERSATIONS[idxRef.current]
      const p = playerRef.current
      if (p.playing) time.current = p.time
      else if (!pausedRef.current) {
        time.current += dt * SPEED
        // skip the pauses between lines
        const next = c.turns.find((x) => x.from > time.current)
        if (turnAt(c.turns, time.current) < 0 && next && next.from - time.current > 0.35) time.current = next.from - 0.2
        if (time.current > c.seconds + HOLD) { const n = (idxRef.current + 1) % CONVERSATIONS.length; idxRef.current = n; time.current = 0; setIdx(n) }
      }
      const t = time.current
      const i = lastStarted(c.turns, t)
      const part = i < 0 ? 0 : Math.min(1, (t - c.turns[i].from) / Math.max(0.3, c.turns[i].to - c.turns[i].from))
      const done = t > c.seconds
      setView((v) => (v.turn === i && v.done === done && Math.abs(v.part - part) < 0.04 && !(part === 1 && v.part !== 1) ? v : { turn: i, part, done }))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  // the waves read the same clock
  useEffect(() => {
    const w = startWaves(canvas.current!, () => {
      const c = CONVERSATIONS[idxRef.current]
      const t = time.current
      const i = turnAt(c.turns, t)
      if (i < 0) return { level: pausedRef.current && !playerRef.current.playing ? 0.35 : 0.06, who: null }
      const loud = c.loud[Math.min(c.loud.length - 1, Math.floor((t / c.seconds) * c.loud.length))] / 100
      return { level: Math.min(1, 0.25 + loud ** 1.3 * 0.9), who: c.turns[i].who }
    })
    waves.current = w
    w.begin(still())
    return () => w.end()
  }, [])
  useEffect(() => { waves.current?.motion(!paused || player.playing) }, [paused, player.playing])

  // count the numbers up once
  useEffect(() => {
    if (still()) return
    const from = performance.now()
    let raf = 0
    const step = (now: number) => {
      const p = Math.min(1, (now - from) / 1600), e = 1 - (1 - p) ** 3
      setCounts(STEPS.map((s) => Math.round(s.n * e)))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [])

  const row = rowOf(conv.id)
  const shown = conv.turns.slice(Math.max(0, view.turn - 2), view.turn + 1)
  const first = Math.max(0, view.turn - 2)
  const speaking = view.turn >= 0 && !view.done && time.current < conv.turns[view.turn].to ? conv.turns[view.turn].who : null
  const listen = () => (player.playing ? toggle(conv.id) : seek(conv.id, Math.max(0, time.current - 0.2), true))
  const cut = (text: string, part: number) => { const words = text.split(' '); return words.slice(0, Math.max(1, Math.ceil(words.length * part))).join(' ') }

  return (
    <section className="hero rh vt" aria-labelledby="hero-title">
      <header className="rh-head">
        <div>
          <p className="rh-live"><i aria-hidden="true" />Live · {clock(NOW)} · {on} of 4 lines on a call</p>
          <h2 id="hero-title">Hear the AI at work</h2>
        </div>
        <div className="rh-tools">
          <button type="button" className="rh-btn" onClick={listen} aria-pressed={player.playing}>
            {player.playing ? <Pause size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}{player.playing ? 'Pause sound' : 'Listen with sound'}
          </button>
          <MotionButton />
        </div>
      </header>

      <div className="vt-stage">
        <div className="vt-waves" data-who={speaking ?? 'none'}>
          <div className="vt-who">
            <span data-on={speaking === 'agent'}><b>{conv.agent}</b><small>KONU AI · {conv.language}</small></span>
            <span data-on={speaking === 'client'}><b>{conv.client}</b><small>{conv.wants}</small></span>
          </div>
          <canvas ref={canvas} aria-hidden="true" />
          <div className="vt-meta">
            <span className="vt-time">{length(Math.min(time.current, conv.seconds))} <small>/ {length(conv.seconds)}</small></span>
            <span className="vt-progress" aria-hidden="true"><i style={{ width: `${Math.min(100, (time.current / conv.seconds) * 100)}%` }} /></span>
          </div>
          <div className="vt-calls" role="group" aria-label="Choose a call">
            {CONVERSATIONS.map((c, i) => (
              <button key={c.id} type="button" aria-pressed={i === idx} onClick={() => choose(i)}>
                <i data-kind={kindOf(rowOf(c.id).result)} />{c.client}<small>{resultName(rowOf(c.id).result)}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="vt-talk">
          <p className="vt-label">What is being said <span>{conv.language}, with English</span></p>
          <ol className="vt-bubbles" aria-live="off">
            {shown.map((t, k) => {
              const n = first + k
              const live = n === view.turn && !view.done
              const part = live ? view.part : 1
              return (
                <li key={`${conv.id}-${n}`} data-who={t.who} data-live={live && part < 1}>
                  <span className="vt-by">{t.who === 'agent' ? `${conv.agent} · AI` : conv.client}</span>
                  <p lang={conv.code}>{cut(t.text, part)}{live && part < 1 && <i className="vt-caret" aria-hidden="true" />}</p>
                  <p className="vt-en">{cut(t.en, part)}</p>
                </li>
              )
            })}
          </ol>
          {view.done && (
            <div className="vt-outcome" data-kind={kindOf(row.result)}>
              <p><b>{resultName(row.result)}</b>{row.visit ? ` · ${row.visit[0]}, ${row.visit[1]}` : ''}</p>
              <p>{conv.summary.next_step}</p>
              <Link to={`/calls/${row.id}`} className="vt-open">Open the call<ArrowUpRight size={14} aria-hidden="true" /></Link>
            </div>
          )}
        </div>
      </div>

      <ol className="rh-funnel vt-funnel">
        {STEPS.map((s, i) => (
          <li key={s.name} data-step={i}>
            <p className="rh-name">{s.name}</p>
            <p className="rh-n">{counts[i]}</p>
            <p className="rh-note">{s.note}</p>
            <span className="rh-bar" aria-hidden="true"><i style={{ width: `${(counts[i] / STEPS[0].n) * 100}%` }} /></span>
          </li>
        ))}
      </ol>
    </section>
  )
}
