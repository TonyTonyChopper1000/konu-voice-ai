// Motion pieces shared by the landing page and the sign-in screen. Every one holds still for reduced motion.
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react'
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

export const EASE = [0.22, 1, 0.36, 1] as const

export const GREETINGS = [
  { text: 'నమస్కారం', lang: 'te' },
  { text: 'नमस्ते', lang: 'hi' },
  { text: 'Hello', lang: 'en' },
]

/** Namaskaram, Namaste, Hello in turn, each letter rising out of a blur. */
export function Greeting({ className, every = 2600 }: { className: string; every?: number }) {
  const still = useReducedMotion()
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
    <p className={className} aria-label="Namaskaram, Namaste, Hello">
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

/** Words rise out of a mask one after another, when they first come into view (or at once on load). */
export function Reveal({ text, as: Tag = 'h2', id, className, delay = 0, onLoad = false }: { text: string; as?: 'h1' | 'h2' | 'p'; id?: string; className?: string; delay?: number; onLoad?: boolean }) {
  const still = useReducedMotion()
  const words = text.split(' ')
  const show = { y: '0%', rotate: 0 }
  const Comp = motion[Tag]
  return (
    <Comp id={id} className={className} aria-label={text} initial={still ? false : 'hidden'} {...(onLoad ? { animate: 'shown' } : { whileInView: 'shown', viewport: { once: true, margin: '-12% 0px' } })}>
      {words.map((w, i) => (
        <Fragment key={i}>
          <span className="mk-mask" aria-hidden="true">
            <motion.span variants={{ hidden: { y: '115%', rotate: 4 }, shown: show }} transition={{ duration: 0.95, delay: delay + i * 0.07, ease: EASE }}>{w}</motion.span>
          </span>
          {i < words.length - 1 && ' '}
        </Fragment>
      ))}
    </Comp>
  )
}

/** Fades and lifts its child into view, once. */
export function Rise({ children, delay = 0, className, y = 28 }: { children: ReactNode; delay?: number; className?: string; y?: number }) {
  const still = useReducedMotion()
  return (
    <motion.div className={className} initial={still ? false : { opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-8% 0px' }} transition={{ duration: 0.9, delay, ease: EASE }}>
      {children}
    </motion.div>
  )
}

/** A button that leans towards the pointer, with its label leaning a little further. */
export function Magnetic({ children, className, onClick, type = 'button', disabled, pull = 0.35 }: { children: ReactNode; className: string; onClick?: () => void; type?: 'button' | 'submit'; disabled?: boolean; pull?: number }) {
  const still = useReducedMotion()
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

/**
 * Voice bars drawn every frame from a few sine waves. With `pointer`, bars near the pointer swell, as if
 * the voice leaned towards it. `who` changes their colour through CSS (data-who).
 */
export function Wave({ bars = 48, className, pointer, energy }: { bars?: number; className: string; pointer?: RefObject<number | null>; energy?: RefObject<number> }) {
  const ref = useRef<SVGSVGElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    const svg = ref.current
    if (!svg) return
    const rects = Array.from(svg.querySelectorAll('rect'))
    const boost = new Float32Array(rects.length)
    let raf = 0, on = true
    const io = new IntersectionObserver(([e]) => { const was = on; on = e.isIntersecting; if (on && !was && !still) raf = requestAnimationFrame(draw) })
    io.observe(svg)
    const draw = (t: number) => {
      const p = pointer?.current ?? null
      const loud = energy?.current ?? 1
      rects.forEach((r, i) => {
        const x = i / (rects.length - 1)
        const env = Math.sin(x * Math.PI) ** 0.8
        const near = p === null ? 0 : Math.exp(-(((x - p) / 0.07) ** 2))
        boost[i] += (near - boost[i]) * 0.12
        const v = still ? 0.2 + 0.35 * env
          : (0.1 + 0.9 * Math.abs(Math.sin(t / 340 + x * 9)) * (0.45 + 0.55 * Math.sin(t / 1300 + x * 17))) * (0.3 + 0.7 * env) * loud
        const hgt = Math.min(100, Math.max(6, Math.abs(v) * 100 + boost[i] * 55))
        r.setAttribute('y', String(50 - hgt / 2)); r.setAttribute('height', String(hgt))
        r.style.opacity = String(0.45 + 0.55 * Math.min(1, hgt / 70 + boost[i]))
      })
      if (!still && on) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); io.disconnect() }
  }, [still, pointer, energy])
  return (
    <svg ref={ref} className={className} viewBox={`0 0 ${bars * 10} 100`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => <rect key={i} x={i * 10 + 2} y="47" width="6" height="6" rx="3" />)}
    </svg>
  )
}
