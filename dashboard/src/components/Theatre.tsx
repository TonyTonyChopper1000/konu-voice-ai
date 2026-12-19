// The Home hero: the greeting, today's title, and a voice wave that follows the real lines. With nobody on a
// call the wave rests; while a line rings it pulses; during a call it talks, turn by turn.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { useDisplayName } from '../lib/displayName'
import { duration, showDay } from '../lib/format'
import { CANVAS, useMotionLevel } from '../lib/motionPref'
import { useLines } from '../lib/queries'
import { startWaves, type Who } from '../lib/voicewave'

const ease = [0.22, 1, 0.36, 1] as const

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date()))
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

function useNow(on: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { if (!on) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [on])
  return now
}

export function Theatre() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const waves = useRef<ReturnType<typeof startWaves> | null>(null)
  const level = useMotionLevel()
  const tune = useRef(CANVAS[level])
  tune.current = CANVAS[level]
  const name = useDisplayName()
  const lines = useLines()
  const talking = (lines.data ?? []).filter((l) => l.state === 'talking')
  const ringing = (lines.data ?? []).some((l) => l.state === 'ringing' || l.state === 'reserved')
  const mode = useRef<'idle' | 'ringing' | 'talking'>('idle')
  mode.current = talking.length ? 'talking' : ringing ? 'ringing' : 'idle'
  const [who, setWho] = useState<Exclude<Who, null>>('agent')
  const now = useNow(talking.length > 0)

  useEffect(() => {
    const animation = startWaves(canvas.current!, (s) => {
      if (mode.current === 'idle') return { level: 0.1 + 0.04 * Math.sin(s * 0.8), who: 'agent' }
      if (mode.current === 'ringing') return { level: Math.sin(s * 5) > 0 ? 0.45 : 0.12, who: 'agent' }
      const turn = s % 9
      const w = turn < 5 ? 'agent' : 'client'
      const gap = (turn < 5 ? turn : turn - 5) < 0.5 ? 0.22 : 1
      return { level: (0.42 + 0.32 * Math.abs(Math.sin(s * 2.3)) + 0.22 * Math.abs(Math.sin(s * 5.1 + 1))) * gap, who: w }
    }, (w) => { if (w) setWho(w) }, () => tune.current)
    waves.current = animation
    return () => { animation.end(); waves.current = null }
  }, [])

  useEffect(() => { waves.current?.motion(!CANVAS[level].still) }, [level])

  const first = talking[0]
  const status = first
    ? `${first.agent?.name ?? 'An agent'} is on a call with ${first.lead?.name || 'a caller'}${first.since ? ` · ${duration((now - Date.parse(first.since)) / 1000)}` : ''}${talking.length > 1 ? ` · +${talking.length - 1} more` : ''}`
    : ringing ? 'A line is ringing…' : 'No live calls right now'
  const animate = level !== 'off'

  return (
    <section className="hero rh vt vt-only" aria-labelledby="hero-title" data-who={talking.length ? who : 'agent'} data-live={talking.length > 0}>
      <div className="vt-hero-text">
        <motion.p className="vt-hello" initial={animate ? { opacity: 0, y: 6 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease }}>
          {greeting()}{name ? `, ${name}` : ''} <span>· {showDay(new Date())}</span>
        </motion.p>
        <h2 id="hero-title" className="vt-title">
          <span className="vt-mask">
            <motion.span initial={animate ? { y: '110%' } : false} animate={{ y: 0 }} transition={{ duration: 0.8, delay: 0.08, ease }}>Today’s conversations</motion.span>
          </span>
        </h2>
        <p className="vt-speaker" data-live={talking.length > 0} aria-live="polite">
          <span className="vt-eq" aria-hidden="true"><i /><i /><i /><i /></span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={status.replace(/\d+:\d+/, '')} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25, ease }} className="num">
              {status}
            </motion.span>
          </AnimatePresence>
        </p>
      </div>
      <motion.canvas ref={canvas} aria-hidden="true" initial={animate ? { opacity: 0, clipPath: 'inset(0 50% 0 50%)' } : false} animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0%)' }} transition={{ duration: 1.1, delay: 0.1, ease }} />
    </section>
  )
}
