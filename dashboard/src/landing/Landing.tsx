// The public page at / for anyone not signed in: what KONU Voice does, and one action, Sign in
// (still only the KONU admin account gets in). Reduced motion keeps everything still.
import { AnimatePresence, motion, useMotionTemplate, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform, useVelocity, useAnimationFrame, type MotionValue } from 'motion/react'
import { CalendarCheck, MessageCircle, Pause, PhoneCall, Play, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { SignInScreen } from '../app/SignIn'
import { Ticker } from '../app/Ticker'
import { useAuth } from '../lib/auth'
import { EASE, Greeting, Magnetic, Reveal, Rise, Wave } from './motionkit'
import './landing.css'

const logo = `${import.meta.env.BASE_URL}konu-logo.png`

// ---------------------------------------------------------------- the opening curtain

/** A red curtain with the logo and a voice pulse, lifting off the page once per visit. */
function Curtain() {
  const still = useReducedMotion()
  const [up, setUp] = useState(() => still || sessionStorage.getItem('lp-curtain') === '1')
  useEffect(() => {
    if (up) return
    const t = setTimeout(() => { setUp(true); sessionStorage.setItem('lp-curtain', '1') }, 1150)
    return () => clearTimeout(t)
  }, [up])
  return (
    <AnimatePresence>
      {!up && (
        <motion.div className="lp-curtain" aria-hidden="true" exit={{ clipPath: 'inset(0 0 100% 0)' }} transition={{ duration: 0.9, ease: [0.76, 0, 0.24, 1] }}>
          <motion.img src={logo} width="140" height="34" alt="" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -24 }} transition={{ duration: 0.6, ease: EASE }} />
          <span className="lp-curtain-eq"><i /><i /><i /><i /><i /></span>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ---------------------------------------------------------------- hero

const CALL = [
  { who: 'agent', text: 'Namaste Ravi garu! Preeti from KONU, about IRA Moonglade.' },
  { who: 'lead', text: 'Haan, cheppandi. 3 BHK kosam form fill chesa.' },
  { who: 'agent', text: '3 BHKs start at 1,850 sq ft. Saturday 11 am site visit?' },
  { who: 'lead', text: 'Saturday is perfect.' },
]

function Phone({ tiltX, tiltY }: { tiltX: MotionValue<number>; tiltY: MotionValue<number> }) {
  const still = useReducedMotion()
  const [shown, setShown] = useState(still ? CALL.length + 1 : 0)
  const [secs, setSecs] = useState(still ? 24 : 0)
  const energy = useRef(1)
  useEffect(() => {
    if (still) return
    const step = setInterval(() => setShown((n) => (n > CALL.length + 2 ? 0 : n + 1)), 1700)
    const tick = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => { clearInterval(step); clearInterval(tick) }
  }, [still])
  useEffect(() => { if (shown === 0) setSecs(0) }, [shown])
  const next = CALL[shown]
  const speaking = next?.who ?? (shown <= CALL.length ? CALL[CALL.length - 1].who : null)
  useEffect(() => { energy.current = speaking ? 1 : 0.25 }, [speaking])
  return (
    <motion.div className="lp-phone-wrap" style={{ rotateX: tiltX, rotateY: tiltY }}
      initial={still ? false : { opacity: 0, y: 120, rotateZ: 6, scale: 0.9 }} animate={{ opacity: 1, y: 0, rotateZ: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 70, damping: 16, delay: 0.55 }}>
      <div className="lp-phone" aria-label="An example call between a KONU agent and a buyer" data-who={speaking ?? undefined}>
        <div className="lp-phone-top">
          <span className="lp-live"><i />Live call</span>
          <time>0:{String(secs).padStart(2, '0')}</time>
        </div>
        <div className="lp-phone-who">
          <span className="lp-avatar" aria-hidden="true">R</span>
          <div><b>Ravi Kumar</b><span>Meta lead · IRA Moonglade</span></div>
        </div>
        <Wave bars={32} className="lp-phone-wave" energy={energy} />
        <ol className="lp-bubbles">
          <AnimatePresence initial={false}>
            {CALL.slice(0, Math.min(shown, CALL.length)).map((l, i) => (
              <motion.li key={i} data-who={l.who} layout={!still}
                initial={{ opacity: 0, y: 16, scale: 0.9, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 380, damping: 30 }} style={{ transformOrigin: l.who === 'agent' ? '0% 100%' : '100% 100%' }}>{l.text}</motion.li>
            ))}
            {!still && next && (
              <motion.li key={`typing-${shown}`} className="lp-typing" data-who={next.who} layout initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.12 } }} aria-hidden="true">
                <i /><i /><i />
              </motion.li>
            )}
          </AnimatePresence>
        </ol>
        <AnimatePresence>
          {shown > CALL.length && (
            <motion.p className="lp-booked" initial={{ opacity: 0, y: 24, scale: 0.85, rotate: -3 }} animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }} exit={{ opacity: 0, y: 10 }}
              transition={{ type: 'spring', stiffness: 300, damping: 18 }}>
              <CalendarCheck size={18} aria-hidden="true" />Site visit booked · Sat 11:00
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  )
}

function Hero({ onSignIn }: { onSignIn: () => void }) {
  const still = useReducedMotion()
  const pointer = useRef<number | null>(null)
  const mx = useMotionValue(50), my = useMotionValue(40)
  const tx = useMotionValue(0), ty = useMotionValue(0)
  const tiltX = useSpring(ty, { stiffness: 120, damping: 18 }), tiltY = useSpring(tx, { stiffness: 120, damping: 18 })
  const spot = useMotionTemplate`radial-gradient(600px 600px at ${mx}% ${my}%, rgb(255 120 160 / 0.45), transparent 60%)`
  const ref = useRef<HTMLElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] })
  const lift = useTransform(scrollYProgress, [0, 1], [0, still ? 0 : -140])
  const fade = useTransform(scrollYProgress, [0, 0.8], [1, still ? 1 : 0.2])
  const move = (e: React.PointerEvent) => {
    if (still || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height
    mx.set(px * 100); my.set(py * 100); pointer.current = px
    tx.set((px - 0.5) * 14); ty.set(-(py - 0.5) * 10)
  }
  const leave = () => { pointer.current = null; tx.set(0); ty.set(0) }
  return (
    <section ref={ref} className="lp-hero" aria-labelledby="lp-title" onPointerMove={move} onPointerLeave={leave}>
      <motion.div className="lp-spot" style={{ background: spot }} aria-hidden="true" />
      <div className="lp-grain" aria-hidden="true" />
      <motion.nav className="lp-nav" aria-label="KONU Voice" initial={still ? false : { opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.3, ease: EASE }}>
        <img src={logo} width="100" height="24" alt="KONU" className="vt-logo" />
        <span>Voice</span>
        <Magnetic className="lp-btn lp-btn-ghost" onClick={onSignIn}>Sign in</Magnetic>
      </motion.nav>
      <motion.div className="lp-hero-body" style={{ y: lift, opacity: fade }}>
        <div className="lp-hero-text">
          <Greeting className="lp-greeting" />
          <Reveal as="h1" id="lp-title" text="Every lead, called in under a minute." onLoad delay={0.35} />
          <motion.p className="lp-sub" initial={still ? false : { opacity: 0, y: 20 }} animate={{ opacity: 0.88, y: 0 }} transition={{ duration: 0.9, delay: 0.75, ease: EASE }}>
            AI voice agents for KONU that speak Telugu, Hindi and English, and book the site visit.
          </motion.p>
          <motion.div initial={still ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, delay: 0.9, ease: EASE }}>
            <Magnetic className="lp-btn lp-btn-white" onClick={onSignIn}>Sign in to the console <span className="lp-arrow" aria-hidden="true">→</span></Magnetic>
          </motion.div>
        </div>
        <div className="lp-persp-phone"><Phone tiltX={tiltX} tiltY={tiltY} /></div>
      </motion.div>
      <Wave bars={96} className="lp-hero-wave" pointer={pointer} />
    </section>
  )
}

// ---------------------------------------------------------------- a ribbon of greetings that leans into the scroll

function Marquee() {
  const still = useReducedMotion()
  const x = useMotionValue(0)
  const { scrollY } = useScroll()
  const velocity = useSpring(useVelocity(scrollY), { damping: 50, stiffness: 400 })
  const skew = useTransform(velocity, [-2000, 0, 2000], still ? [0, 0, 0] : [8, 0, -8])
  const dir = useRef(1)
  const track = useRef<HTMLDivElement>(null)
  useAnimationFrame((_, delta) => {
    if (still || !track.current) return
    const v = velocity.get()
    if (v < -10) dir.current = -1; else if (v > 10) dir.current = 1
    const half = track.current.scrollWidth / 2
    let next = x.get() - dir.current * (delta / 1000) * (60 + Math.min(600, Math.abs(v) * 0.35))
    if (next <= -half) next += half
    if (next > 0) next -= half
    x.set(next)
  })
  const words = ['నమస్కారం', 'Every lead called', 'नमस्ते', 'Site visit booked', 'Hello', 'Under a minute']
  const row = [...words, ...words]
  return (
    <div className="lp-marquee" aria-hidden="true">
      <motion.div ref={track} className="lp-marquee-track" style={{ x, skewX: skew }}>
        {[...row, ...row].map((w, i) => <span key={i}>{w}<i>✦</i></span>)}
      </motion.div>
    </div>
  )
}

// ---------------------------------------------------------------- how it works

const STEPS = [
  { icon: Sparkles, at: '0 s', title: 'Lead comes in', text: 'Meta, Google, website, portal or WhatsApp' },
  { icon: PhoneCall, at: '38 s', title: 'Agent calls', text: 'In the buyer’s language' },
  { icon: CalendarCheck, at: '3 min', title: 'Visit booked', text: 'Straight onto the sales calendar' },
  { icon: MessageCircle, at: '3 min', title: 'Rep notified', text: 'Summary, budget and BHK on WhatsApp' },
]

function How() {
  const still = useReducedMotion()
  const ref = useRef<HTMLOListElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 85%', 'end 55%'] })
  const scale = useSpring(useTransform(scrollYProgress, [0, 1], [0, 1]), { stiffness: 120, damping: 24 })
  return (
    <section className="lp-dark" aria-labelledby="lp-how">
      <div className="lp-wrap">
        <Reveal id="lp-how" text="From enquiry to site visit in three minutes" />
        <ol className="lp-steps" ref={ref}>
          <motion.span className="lp-steps-line" style={{ scaleX: scale }} aria-hidden="true" />
          {STEPS.map((s, i) => (
            <motion.li key={s.title} initial={still ? false : { opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-10% 0px' }} transition={{ duration: 0.9, delay: i * 0.14, ease: EASE }}>
              <motion.span className="lp-step-icon" initial={still ? false : { scale: 0, rotate: -90 }} whileInView={{ scale: 1, rotate: 0 }} viewport={{ once: true }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.15 + i * 0.14 }}>
                <s.icon size={22} aria-hidden="true" />
              </motion.span>
              <time><Ticker value={s.at} ms={1200} /></time><h3>{s.title}</h3><p>{s.text}</p>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- the console

const LINES = [
  { n: 1, who: 'Ravi Kumar', state: 'Talking · Preeti', on: 'talk' },
  { n: 2, who: 'Sita Rao', state: 'Ringing · Arjun', on: 'ring' },
  { n: 3, who: '+91 98444 44444', state: 'Talking · Ira', on: 'talk' },
  { n: 4, who: 'Free', state: '', on: '' },
]

function Console() {
  const ref = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'center center'] })
  const rotateX = useSpring(useTransform(scrollYProgress, [0, 1], [still ? 0 : 28, 0]), { stiffness: 90, damping: 22 })
  const scale = useSpring(useTransform(scrollYProgress, [0, 1], [still ? 1 : 0.86, 1]), { stiffness: 90, damping: 22 })
  const y = useTransform(scrollYProgress, [0, 1], [still ? 0 : 80, 0])
  return (
    <section className="lp-light" aria-labelledby="lp-console">
      <div className="lp-wrap lp-center">
        <Reveal id="lp-console" text="Every call, live, on one screen" />
        <Rise><p className="lp-sub-dark">Four lines, today’s numbers, every recording and summary.</p></Rise>
        <div className="lp-persp" ref={ref}>
          <motion.div className="lp-console" style={{ rotateX, scale, y }}>
            <div className="lp-console-bar"><img src={logo} width="64" height="15" alt="" /><span>Today</span><span className="lp-live lp-live-dark"><i />3 on calls</span></div>
            <dl className="lp-kpis">
              {[['Calls', '126'], ['Answered', '61%'], ['Qualified', '18'], ['Visits booked', '9']].map(([k, v], i) => (
                <motion.div key={k} initial={still ? false : { opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.7, delay: 0.2 + i * 0.08, ease: EASE }}>
                  <dt>{k}</dt><dd><Ticker value={v} ms={1400} /></dd>
                </motion.div>
              ))}
            </dl>
            <ul className="lp-lines">
              {LINES.map((l, i) => (
                <motion.li key={l.n} data-on={l.on || undefined} initial={still ? false : { opacity: 0, x: -24 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ duration: 0.7, delay: 0.45 + i * 0.08, ease: EASE }}>
                  <span>Line {l.n}</span><i aria-hidden="true" /><b>{l.who}</b>
                  <em>{l.on === 'talk' && <span className="lp-mini-eq" aria-hidden="true"><s /><s /><s /></span>}{l.state}</em>
                </motion.li>
              ))}
            </ul>
          </motion.div>
        </div>
        <p className="lp-fine">Example numbers</p>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- languages

const SAMPLES = [
  { key: 'te', native: 'తెలుగు', name: 'Telugu', src: 'audio/suresh.mp3', from: 17.96, to: 20.65 },
  { key: 'hi', native: 'हिंदी', name: 'Hindi', src: 'audio/pooja.mp3', from: 29.59, to: 34.74 },
  { key: 'en', native: 'English', name: 'Browser voice', say: 'Hello, this is KONU. Shall I book your site visit for Saturday at eleven?' },
]

/** A card that tilts towards the pointer with a light that follows it. */
function TiltCard({ children, ...rest }: Omit<React.ComponentProps<typeof motion.button>, 'children'> & { children: React.ReactNode }) {
  const still = useReducedMotion()
  const rx = useSpring(0, { stiffness: 200, damping: 18 }), ry = useSpring(0, { stiffness: 200, damping: 18 })
  const lx = useMotionValue(50), ly = useMotionValue(50)
  const light = useMotionTemplate`radial-gradient(320px circle at ${lx}% ${ly}%, rgb(255 255 255 / 0.55), transparent 60%)`
  return (
    <motion.button {...rest} style={{ rotateX: rx, rotateY: ry }}
      onPointerMove={(e) => {
        if (still || e.pointerType !== 'mouse') return
        const r = e.currentTarget.getBoundingClientRect()
        const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height
        ry.set((px - 0.5) * 12); rx.set(-(py - 0.5) * 12); lx.set(px * 100); ly.set(py * 100)
      }}
      onPointerLeave={() => { rx.set(0); ry.set(0) }}>
      <motion.span className="lp-lang-light" style={{ background: light }} aria-hidden="true" />
      {children}
    </motion.button>
  )
}

function Languages() {
  const still = useReducedMotion()
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const stop = () => { audio.current?.pause(); if ('speechSynthesis' in window) window.speechSynthesis.cancel(); setPlaying(null) }
  const play = (s: (typeof SAMPLES)[number]) => {
    if (playing === s.key) { stop(); return }
    stop()
    if (s.say) {
      if (!('speechSynthesis' in window)) return
      const u = new SpeechSynthesisUtterance(s.say); u.lang = 'en-IN'; u.onend = () => setPlaying(null)
      window.speechSynthesis.speak(u); setPlaying(s.key); return
    }
    const a = audio.current ?? (audio.current = new Audio())
    a.src = `${import.meta.env.BASE_URL}${s.src}`
    a.currentTime = s.from ?? 0
    a.ontimeupdate = () => { if (a.currentTime >= (s.to ?? Infinity)) stop() }
    void a.play().then(() => setPlaying(s.key)).catch(() => setPlaying(null))
  }
  useEffect(() => () => stop(), []) // eslint-disable-line react-hooks/exhaustive-deps -- stop on unmount only
  return (
    <section className="lp-light lp-lang-sec" aria-labelledby="lp-lang">
      <div className="lp-wrap">
        <Reveal id="lp-lang" text="Speaks the way Hyderabad speaks" />
        <div className="lp-langs">
          {SAMPLES.map((s, i) => (
            <motion.div key={s.key} className="lp-lang-cell" initial={still ? false : { opacity: 0, y: 50 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-10% 0px' }} transition={{ duration: 0.9, delay: i * 0.12, ease: EASE }}>
              <TiltCard type="button" className="lp-lang" aria-pressed={playing === s.key} onClick={() => play(s)} aria-label={`Play a ${s.key === 'en' ? 'English' : s.name} sample`}>
                <span className="lp-lang-word" lang={s.key}>{s.native}</span>
                <span className="lp-lang-play">
                  <span className="lp-lang-icon">{playing === s.key ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}</span>
                  {playing === s.key ? 'Playing' : 'Hear it'}
                </span>
                <AnimatePresence>
                  {playing === s.key && (
                    <motion.span className="lp-lang-wave-box" initial={{ opacity: 0, scaleY: 0 }} animate={{ opacity: 1, scaleY: 1 }} exit={{ opacity: 0, scaleY: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                      <Wave bars={20} className="lp-lang-wave" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </TiltCard>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- page

function Progress() {
  const { scrollYProgress } = useScroll()
  const scaleX = useSpring(scrollYProgress, { stiffness: 200, damping: 30 })
  return <motion.div className="lp-progress" style={{ scaleX }} aria-hidden="true" />
}

export function Landing() {
  const { auth } = useAuth()
  const needsSignIn = (auth.status === 'signed_out' && auth.refused) || auth.status === 'error' || auth.status === 'unconfigured'
  const [signingIn, setSigningIn] = useState(needsSignIn || /[?&#](code|token|error)=/.test(window.location.href))
  useEffect(() => { if (needsSignIn) setSigningIn(true) }, [needsSignIn])
  useEffect(() => { document.title = signingIn ? 'Sign in · KONU Voice' : 'KONU Voice: AI calling for real estate' }, [signingIn])
  useEffect(() => { window.scrollTo(0, 0) }, [signingIn])

  if (signingIn) return <SignInScreen onBack={() => setSigningIn(false)} />
  const open = () => setSigningIn(true)
  return (
    <div className="lp" id="main">
      <Curtain />
      <Progress />
      <Hero onSignIn={open} />
      <Marquee />
      <How />
      <Console />
      <Languages />
      <footer className="lp-footer">
        <div className="lp-grain" aria-hidden="true" />
        <Reveal as="p" className="lp-footer-big" text="Ready when the next lead is." />
        <Rise delay={0.3}><Magnetic className="lp-btn lp-btn-white" onClick={open} pull={0.5}>Sign in <span className="lp-arrow" aria-hidden="true">→</span></Magnetic></Rise>
        <small>KONU Voice is for the KONU (Kokku Proptech) team, Hyderabad.</small>
      </footer>
    </div>
  )
}
