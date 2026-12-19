// The public page at / for anyone not signed in: what KONU Voice does, and one action, Sign in
// (still only the KONU admin account gets in). One orchestrated moment on load; reduced motion is still.
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from 'motion/react'
import { Pause, Play } from 'lucide-react'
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
    const t = setInterval(() => setI((n) => (n + 1) % GREETINGS.length), 2600)
    return () => clearInterval(t)
  }, [still])
  const g = GREETINGS[i]
  return (
    <p className="lp-greeting" aria-label="Namaskaram, Namaste, Hello">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={g.text} lang={g.lang} aria-hidden="true"
          initial={{ opacity: 0, y: '0.25em' }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: '-0.2em' }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}>{g.text}</motion.span>
      </AnimatePresence>
    </p>
  )
}

const CALL = [
  { at: '0:00', who: 'Preeti', agent: true, text: 'Namaste Ravi garu, this is Preeti from KONU, about IRA Moonglade. Is this a good time?' },
  { at: '0:06', who: 'Ravi', text: 'Haan, cheppandi. I filled the form for a 3 BHK.' },
  { at: '0:11', who: 'Preeti', agent: true, text: 'The 3 BHKs start at 1,850 sq ft. Would Saturday at 11 work for a site visit?' },
  { at: '0:19', who: 'Ravi', text: 'Saturday 11 is fine.' },
  { at: '0:22', who: 'Preeti', agent: true, text: 'Booked. I’m sending the location to your WhatsApp now.' },
]

function Wave() {
  const ref = useRef<SVGSVGElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    const bars = Array.from(ref.current?.querySelectorAll('rect') ?? [])
    let raf = 0
    const draw = (t: number) => {
      bars.forEach((b, i) => {
        const x = i / bars.length
        const v = still ? 0.3 + 0.2 * Math.sin(x * 11) : 0.15 + 0.6 * Math.abs(Math.sin(t / 380 + x * 8)) * (0.5 + 0.5 * Math.sin(t / 1100 + x * 15))
        const h = Math.max(2, v * 22)
        b.setAttribute('y', String(12 - h / 2)); b.setAttribute('height', String(h))
      })
      if (!still) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [still])
  return (
    <svg ref={ref} className="lp-wave" viewBox="0 0 120 24" aria-hidden="true" preserveAspectRatio="none">
      {Array.from({ length: 30 }, (_, i) => <rect key={i} x={i * 4} y="11" width="2" height="2" rx="1" />)}
    </svg>
  )
}

function CallSheet() {
  const still = useReducedMotion()
  return (
    <figure className="lp-call" aria-label="An example call">
      <header>
        <div><b>Outgoing call to Ravi</b><span>Meta ad lead, called 38 s after the form</span></div>
        <Wave />
      </header>
      <ol>
        {CALL.map((l, i) => (
          <motion.li key={i} data-agent={l.agent || undefined}
            initial={still ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 + i * 0.55, duration: 0.4 }}>
            <time>{l.at}</time><b>{l.who}</b><p>{l.text}</p>
          </motion.li>
        ))}
      </ol>
      <motion.figcaption initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 + CALL.length * 0.55 }}>
        Outcome: site visit, Saturday 11:00. Saved to the lead with budget and BHK.
      </motion.figcaption>
    </figure>
  )
}

function Hero({ onSignIn }: { onSignIn: () => void }) {
  return (
    <section className="lp-hero" aria-labelledby="lp-title">
      <div className="lp-hero-text">
        <Greeting />
        <h1 id="lp-title">KONU’s voice agents call every property enquiry within a minute, in Telugu, Hindi or English, and book the site visit.</h1>
        <p className="lp-sub">They also answer every call to KONU’s numbers and work through campaign lists. This console is where the team sets them up and sees every call, lead and result.</p>
        <button type="button" className="lp-btn" onClick={onSignIn}>Sign in</button>
      </div>
      <CallSheet />
    </section>
  )
}

// ---------------------------------------------------------------- what happens to an enquiry

const STEPS = [
  { at: '0 s', title: 'An enquiry arrives', text: 'From a Meta or Google lead form, the website, a property portal or WhatsApp.' },
  { at: '38 s', title: 'KONU calls', text: 'In the caller’s language, with the project’s facts, prices and visit slots.' },
  { at: '3 min', title: 'The visit is booked', text: 'Into a free slot on the sales team’s calendar, with the location on WhatsApp.' },
  { at: '3 min', title: 'The rep is told', text: 'With the summary, budget and BHK, so nobody asks the buyer twice.' },
]

function Timeline() {
  const ref = useRef<HTMLOListElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 85%', 'end 55%'] })
  const scale = useTransform(scrollYProgress, [0, 1], [0, 1])
  return (
    <section className="lp-section" aria-labelledby="lp-steps">
      <h2 id="lp-steps">What happens to an enquiry</h2>
      <ol className="lp-steps" ref={ref}>
        <motion.span className="lp-steps-line" style={{ scaleX: scale }} aria-hidden="true" />
        {STEPS.map((s, i) => (
          <li key={i}><time>{s.at}</time><h3>{s.title}</h3><p>{s.text}</p></li>
        ))}
      </ol>
      <p className="lp-fine">Times from a typical call. The first ring depends on how quickly the lead source sends the form.</p>
    </section>
  )
}

// ---------------------------------------------------------------- the console

const LINES = [
  { n: 1, state: 'Talking', who: 'Ravi Kumar', agent: 'Preeti', on: true },
  { n: 2, state: 'Ringing', who: 'Sita Rao', agent: 'Arjun', on: true },
  { n: 3, state: 'Talking', who: '+91 98444 44444', agent: 'Ira', on: true },
  { n: 4, state: 'Free', who: '', agent: '', on: false },
]

function Console() {
  return (
    <section className="lp-section lp-console-sec" aria-labelledby="lp-console">
      <div className="lp-console-text">
        <h2 id="lp-console">One screen for every call</h2>
        <p>Who is on each of the four lines right now, today’s calls against yesterday, the leads waiting for a callback, and every conversation with its recording, transcript and summary.</p>
      </div>
      <div className="lp-console" aria-label="The console, with example numbers">
        <div className="lp-console-bar"><img src={logo} width="62" height="15" alt="" /><span>Today</span></div>
        <dl className="lp-kpis">
          {[['Calls', '126'], ['Answered', '61%'], ['Qualified', '18'], ['Visits booked', '9']].map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd><Ticker value={v} /></dd></div>
          ))}
        </dl>
        <ul className="lp-lines">
          {LINES.map((l) => (
            <li key={l.n} data-on={l.on || undefined}><span>Line {l.n}</span><i aria-hidden="true" /><b>{l.who || 'Free'}</b><em>{l.on ? `${l.state} with ${l.agent}` : ''}</em></li>
          ))}
        </ul>
        <p className="lp-fine">Example numbers</p>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- incoming and outgoing

function Directions() {
  return (
    <section className="lp-section" aria-labelledby="lp-dir">
      <h2 id="lp-dir">Answers calls and makes them</h2>
      <div className="lp-dir">
        <div>
          <h3>Incoming</h3>
          <p>Every call to KONU’s numbers is answered, evenings and Sundays too. The agent remembers a returning caller, answers from the project’s facts and books the visit. A missed call is called back.</p>
        </div>
        <div>
          <h3>Outgoing</h3>
          <p>New enquiries are called within a minute. Campaigns work through an uploaded list inside calling hours, retry the ones who did not pick up, never use more than four lines, and skip anyone on the do-not-call list.</p>
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- hear it

const SAMPLES = [
  { key: 'te', name: 'Telugu', native: 'తెలుగు', src: 'audio/suresh.mp3', from: 17.96, to: 20.65 },
  { key: 'hi', name: 'Hindi', native: 'हिंदी', src: 'audio/pooja.mp3', from: 29.59, to: 34.74 },
]

function Hear() {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const stop = () => { audio.current?.pause(); setPlaying(null) }
  const play = (s: (typeof SAMPLES)[number]) => {
    if (playing === s.key) { stop(); return }
    const a = audio.current ?? (audio.current = new Audio())
    a.pause()
    a.src = `${import.meta.env.BASE_URL}${s.src}`
    a.currentTime = s.from
    a.ontimeupdate = () => { if (a.currentTime >= s.to) stop() }
    void a.play().then(() => setPlaying(s.key)).catch(() => setPlaying(null))
  }
  useEffect(() => () => audio.current?.pause(), [])
  return (
    <section className="lp-section" aria-labelledby="lp-hear">
      <h2 id="lp-hear">Hear an agent</h2>
      <p className="lp-lead">Agents switch language mid-call when the caller does. These are lines from sample calls.</p>
      <div className="lp-hear">
        {SAMPLES.map((s) => (
          <button key={s.key} type="button" className="lp-play" aria-pressed={playing === s.key} onClick={() => play(s)}>
            {playing === s.key ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
            <span lang={s.key}>{s.native}</span><small>{s.name}</small>
          </button>
        ))}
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
      <nav className="lp-nav" aria-label="KONU Voice">
        <img src={logo} width="92" height="22" alt="KONU" className="vt-logo" />
        <span>Voice</span>
        <button type="button" className="lp-btn lp-btn-quiet" onClick={open}>Sign in</button>
      </nav>
      <Hero onSignIn={open} />
      <Timeline />
      <Console />
      <Directions />
      <Hear />
      <footer className="lp-footer">
        <img src={logo} width="92" height="22" alt="KONU" />
        <p>KONU Voice is KONU’s own console, for the team at KONU (Kokku Proptech), Hyderabad. There is no sign-up.</p>
        <button type="button" className="lp-btn lp-btn-light" onClick={open}>Sign in</button>
      </footer>
    </div>
  )
}
