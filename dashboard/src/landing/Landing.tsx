// The public page at / for anyone not signed in: what KONU Voice does, and one action, Sign in
// (still only the KONU admin account gets in). Reduced motion keeps everything still.
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from 'motion/react'
import { CalendarCheck, MessageCircle, Pause, PhoneCall, Play, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { SignInScreen } from '../app/SignIn'
import { Ticker } from '../app/Ticker'
import { useAuth } from '../lib/auth'
import './landing.css'

const logo = `${import.meta.env.BASE_URL}konu-logo.png`

// ---------------------------------------------------------------- hero

const GREETINGS = [
  { text: 'నమస్కారం', lang: 'te' },
  { text: 'नमस्ते', lang: 'hi' },
  { text: 'Hello', lang: 'en' },
]

function Greeting() {
  const still = useReducedMotion()
  const [i, setI] = useState(0)
  useEffect(() => {
    if (still) return
    const t = setInterval(() => setI((n) => (n + 1) % GREETINGS.length), 2400)
    return () => clearInterval(t)
  }, [still])
  const g = GREETINGS[i]
  return (
    <p className="lp-greeting" aria-label="Namaskaram, Namaste, Hello">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={g.text} lang={g.lang} aria-hidden="true"
          initial={{ opacity: 0, y: '0.3em', filter: 'blur(8px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: '-0.25em', filter: 'blur(8px)' }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>{g.text}</motion.span>
      </AnimatePresence>
    </p>
  )
}

/** Voice bars, drawn every frame from a few sine waves. */
function Wave({ bars = 48, className }: { bars?: number; className: string }) {
  const ref = useRef<SVGSVGElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    const rects = Array.from(ref.current?.querySelectorAll('rect') ?? [])
    let raf = 0
    const draw = (t: number) => {
      rects.forEach((r, i) => {
        const x = i / rects.length
        const env = Math.sin(x * Math.PI)
        const v = still ? 0.25 + 0.35 * env : (0.12 + 0.88 * Math.abs(Math.sin(t / 340 + x * 9)) * (0.45 + 0.55 * Math.sin(t / 1300 + x * 17))) * (0.35 + 0.65 * env)
        const h = Math.max(3, Math.abs(v) * 100)
        r.setAttribute('y', String(50 - h / 2)); r.setAttribute('height', String(h))
      })
      if (!still) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [still])
  return (
    <svg ref={ref} className={className} viewBox={`0 0 ${bars * 10} 100`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => <rect key={i} x={i * 10 + 2} y="48" width="6" height="4" rx="3" />)}
    </svg>
  )
}

const CALL = [
  { who: 'agent', text: 'Namaste Ravi garu! Preeti from KONU, about IRA Moonglade.' },
  { who: 'lead', text: 'Haan, cheppandi. 3 BHK kosam form fill chesa.' },
  { who: 'agent', text: '3 BHKs start at 1,850 sq ft. Saturday 11 am site visit?' },
  { who: 'lead', text: 'Saturday is perfect.' },
]

function Phone() {
  const still = useReducedMotion()
  const [shown, setShown] = useState(still ? CALL.length + 1 : 0)
  const [secs, setSecs] = useState(still ? 24 : 0)
  useEffect(() => {
    if (still) return
    const step = setInterval(() => setShown((n) => (n > CALL.length + 2 ? 0 : n + 1)), 1500)
    const tick = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => { clearInterval(step); clearInterval(tick) }
  }, [still])
  useEffect(() => { if (shown === 0) setSecs(0) }, [shown])
  return (
    <div className="lp-phone" aria-label="An example call between a KONU agent and a buyer">
      <div className="lp-phone-top">
        <span className="lp-live"><i />Live call</span>
        <time>0:{String(secs).padStart(2, '0')}</time>
      </div>
      <div className="lp-phone-who">
        <span className="lp-avatar" aria-hidden="true">R</span>
        <div><b>Ravi Kumar</b><span>Meta lead · IRA Moonglade</span></div>
      </div>
      <Wave bars={28} className="lp-phone-wave" />
      <ol className="lp-bubbles">
        <AnimatePresence initial={false}>
          {CALL.slice(0, Math.min(shown, CALL.length)).map((l, i) => (
            <motion.li key={i} data-who={l.who} layout={!still}
              initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}>{l.text}</motion.li>
          ))}
        </AnimatePresence>
      </ol>
      <AnimatePresence>
        {shown > CALL.length && (
          <motion.p className="lp-booked" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <CalendarCheck size={18} aria-hidden="true" />Site visit booked · Sat 11:00
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )
}

function Hero({ onSignIn }: { onSignIn: () => void }) {
  return (
    <section className="lp-hero" aria-labelledby="lp-title">
      <nav className="lp-nav" aria-label="KONU Voice">
        <img src={logo} width="100" height="24" alt="KONU" className="vt-logo" />
        <span>Voice</span>
        <button type="button" className="lp-btn lp-btn-ghost" onClick={onSignIn}>Sign in</button>
      </nav>
      <div className="lp-hero-body">
        <div className="lp-hero-text">
          <Greeting />
          <h1 id="lp-title">Every lead, called in under a minute.</h1>
          <p className="lp-sub">AI voice agents for KONU that speak Telugu, Hindi and English, and book the site visit.</p>
          <button type="button" className="lp-btn lp-btn-white" onClick={onSignIn}>Sign in to the console</button>
        </div>
        <Phone />
      </div>
      <Wave bars={90} className="lp-hero-wave" />
    </section>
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
  const ref = useRef<HTMLOListElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 80%', 'end 60%'] })
  const scale = useTransform(scrollYProgress, [0, 1], [0, 1])
  return (
    <section className="lp-dark" aria-labelledby="lp-how">
      <div className="lp-wrap">
        <h2 id="lp-how">From enquiry to site visit in three minutes</h2>
        <ol className="lp-steps" ref={ref}>
          <motion.span className="lp-steps-line" style={{ scaleX: scale }} aria-hidden="true" />
          {STEPS.map((s) => (
            <li key={s.title}>
              <span className="lp-step-icon"><s.icon size={22} aria-hidden="true" /></span>
              <time>{s.at}</time><h3>{s.title}</h3><p>{s.text}</p>
            </li>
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
  const rotateX = useTransform(scrollYProgress, [0, 1], [still ? 0 : 18, 0])
  const scale = useTransform(scrollYProgress, [0, 1], [still ? 1 : 0.92, 1])
  return (
    <section className="lp-light" aria-labelledby="lp-console">
      <div className="lp-wrap lp-center">
        <h2 id="lp-console">Every call, live, on one screen</h2>
        <p className="lp-sub-dark">Four lines, today’s numbers, every recording and summary.</p>
        <div className="lp-persp" ref={ref}>
          <motion.div className="lp-console" style={{ rotateX, scale }}>
            <div className="lp-console-bar"><img src={logo} width="64" height="15" alt="" /><span>Today</span><span className="lp-live lp-live-dark"><i />3 on calls</span></div>
            <dl className="lp-kpis">
              {[['Calls', '126'], ['Answered', '61%'], ['Qualified', '18'], ['Visits booked', '9']].map(([k, v]) => (
                <div key={k}><dt>{k}</dt><dd><Ticker value={v} /></dd></div>
              ))}
            </dl>
            <ul className="lp-lines">
              {LINES.map((l) => (
                <li key={l.n} data-on={l.on || undefined}><span>Line {l.n}</span><i aria-hidden="true" /><b>{l.who}</b><em>{l.state}</em></li>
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

function Languages() {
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
        <h2 id="lp-lang">Speaks the way Hyderabad speaks</h2>
        <div className="lp-langs">
          {SAMPLES.map((s) => (
            <button key={s.key} type="button" className="lp-lang" aria-pressed={playing === s.key} onClick={() => play(s)} aria-label={`Play a ${s.key === 'en' ? 'English' : s.name} sample`}>
              <span className="lp-lang-word" lang={s.key}>{s.native}</span>
              <span className="lp-lang-play">{playing === s.key ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}{playing === s.key ? 'Playing' : 'Hear it'}</span>
              {playing === s.key && <Wave bars={20} className="lp-lang-wave" />}
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- page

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
      <Hero onSignIn={open} />
      <How />
      <Console />
      <Languages />
      <footer className="lp-footer">
        <p className="lp-footer-big">Ready when the next lead is.</p>
        <button type="button" className="lp-btn lp-btn-white" onClick={open}>Sign in</button>
        <small>KONU Voice is for the KONU (Kokku Proptech) team, Hyderabad.</small>
      </footer>
    </div>
  )
}
