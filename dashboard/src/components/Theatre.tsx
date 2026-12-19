import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { startWaves, type Who } from '../lib/voicewave'

const SPEAKER = {
  agent: { name: 'Preeti', role: 'AI agent' },
  client: { name: 'Ravi', role: 'Buyer' },
} as const

const ease = [0.22, 1, 0.36, 1] as const

/** The voice wave keeps moving all the time, except on a device set to reduce motion, where it holds still. */
export function Theatre() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const waves = useRef<ReturnType<typeof startWaves> | null>(null)
  const still = useReducedMotion()
  const [who, setWho] = useState<Exclude<Who, null>>('agent')

  useEffect(() => {
    const animation = startWaves(canvas.current!, s => {
      const turn = s % 9
      const who = turn < 5 ? 'agent' : 'client'
      const into = turn < 5 ? turn : turn - 5
      const gap = into < 0.5 ? 0.22 : 1
      const level = (0.42 + 0.32 * Math.abs(Math.sin(s * 2.3)) + 0.22 * Math.abs(Math.sin(s * 5.1 + 1))) * gap
      return { level, who }
    }, (w) => { if (w) setWho(w) })
    waves.current = animation
    return () => { animation.end(); waves.current = null }
  }, [])

  useEffect(() => { waves.current?.motion(!still) }, [still])

  const speaker = SPEAKER[who]
  return (
    <section className="hero rh vt vt-only" aria-labelledby="hero-title" data-who={who}>
      <div className="vt-hero-text">
        <motion.p className="rh-live" initial={still ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }}>
          <i aria-hidden="true" />KONU AI Voice Agent
        </motion.p>
        <h2 id="hero-title" className="vt-title">
          {['Today’s', 'conversations'].map((word, i) => (
            <span key={word} className="vt-mask">
              <motion.span initial={still ? false : { y: '110%' }} animate={{ y: 0 }} transition={{ duration: 0.9, delay: 0.1 + i * 0.09, ease }}>{word}</motion.span>
            </span>
          ))}
        </h2>
        <p className="vt-speaker" aria-live="off">
          <span className="vt-eq" aria-hidden="true"><i /><i /><i /><i /></span>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={who} initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -10, filter: 'blur(6px)' }} transition={{ duration: 0.35, ease }}>
              <b>{speaker.name}</b> · {speaker.role} speaking
            </motion.span>
          </AnimatePresence>
        </p>
      </div>
      <motion.canvas ref={canvas} aria-hidden="true" initial={still ? false : { opacity: 0, clipPath: 'inset(0 50% 0 50%)' }} animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0%)' }} transition={{ duration: 1.2, delay: 0.15, ease }} />
    </section>
  )
}
