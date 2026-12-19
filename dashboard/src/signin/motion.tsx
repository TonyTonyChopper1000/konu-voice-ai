// Motion pieces for the sign-in screen. Every one holds still for reduced motion.
import { AnimatePresence, motion, useMotionValue, useSpring } from 'motion/react'
import { useMotionLevel } from '../lib/motionPref'
import { useEffect, useState, type ReactNode } from 'react'

export const EASE = [0.22, 1, 0.36, 1] as const

export const GREETINGS = [
  { text: 'నమస్కారం', lang: 'te' },
  { text: 'नमस्ते', lang: 'hi' },
  { text: 'Hello', lang: 'en' },
]

/** Namaskaram, Namaste, Hello in turn, each letter rising out of a blur. */
export function Greeting({ className, every = 2600 }: { className: string; every?: number }) {
  const still = useMotionLevel() === 'off'
  const [i, setI] = useState(0)
  useEffect(() => {
    if (still) return
    const t = setInterval(() => setI((n) => (n + 1) % GREETINGS.length), every)
    return () => clearInterval(t)
  }, [still, every])
  const g = GREETINGS[i]
  // Telugu and Devanagari letters join up, so those go as one piece; English goes letter by letter.
  const parts = g.lang === 'en' ? [...g.text] : [g.text]
  return (
    <p className={className}>
      <span className="sr-only">Namaskaram, Namaste, Hello</span>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={g.text} lang={g.lang} aria-hidden="true" className="mk-greet" exit={{ opacity: 0, y: '-0.2em', filter: 'blur(10px)', transition: { duration: 0.32, ease: EASE } }}>
          {parts.map((ch, k) => (
            <motion.span key={k} initial={{ opacity: 0, y: '0.45em', rotateX: -70, filter: 'blur(12px)' }} animate={{ opacity: 1, y: 0, rotateX: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.7, delay: k * 0.045, ease: EASE }}>{ch}</motion.span>
          ))}
        </motion.span>
      </AnimatePresence>
    </p>
  )
}

/** A button that leans towards the pointer, with its label leaning a little further. */
export function Magnetic({ children, className, onClick, type = 'button', disabled, pull = 0.35 }: { children: ReactNode; className: string; onClick?: () => void; type?: 'button' | 'submit'; disabled?: boolean; pull?: number }) {
  const still = useMotionLevel() === 'off'
  const x = useMotionValue(0), y = useMotionValue(0)
  const sx = useSpring(x, { stiffness: 220, damping: 16, mass: 0.4 }), sy = useSpring(y, { stiffness: 220, damping: 16, mass: 0.4 })
  const ix = useSpring(useMotionValue(0), { stiffness: 220, damping: 16 }), iy = useSpring(useMotionValue(0), { stiffness: 220, damping: 16 })
  const move = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (still || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
    x.set(dx * pull); y.set(dy * pull); ix.set(dx * pull * 0.4); iy.set(dy * pull * 0.4)
  }
  const leave = () => { x.set(0); y.set(0); ix.set(0); iy.set(0) }
  return (
    <motion.button type={type} className={`${className} mk-magnet`} onClick={onClick} disabled={disabled} style={{ x: sx, y: sy }} onPointerMove={move} onPointerLeave={leave} whileTap={still ? undefined : { scale: 0.96 }}>
      <motion.span className="mk-magnet-in" style={{ x: ix, y: iy }}>{children}</motion.span>
    </motion.button>
  )
}
