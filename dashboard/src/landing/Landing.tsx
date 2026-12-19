// The public page at / for anyone not signed in: a showcase of KONU Voice with one action,
// Sign in (still only the KONU admin account gets in). Motion respects reduced motion.
import { AnimatePresence, LayoutGroup, motion, useInView, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { CalendarCheck, Mic, MapPin, PhoneCall, PhoneIncoming, Megaphone, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SignInCard } from '../app/SignIn'
import { Ticker } from '../app/Ticker'
import { useAuth } from '../lib/auth'
import './landing.css'

const fadeUp = { hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const } } }
const stagger = { hidden: {}, show: { transition: { staggerChildren: 0.08 } } }

function Section({ id, title, kicker, children }: { id: string; title: string; kicker: string; children: ReactNode }) {
  return (
    <motion.section id={id} className="lp-section" aria-labelledby={`${id}-h`} variants={stagger} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.25 }}>
      <motion.p className="lp-kicker" variants={fadeUp}>{kicker}</motion.p>
      <motion.h2 id={`${id}-h`} variants={fadeUp}>{title}</motion.h2>
      {children}
    </motion.section>
  )
}

// ---------------------------------------------------------------- hero

const LINES = [
  { lang: 'en', label: 'English', text: 'Hi Ravi, this is Preeti from KONU. You asked about IRA Moonglade. Shall I book a site visit this Saturday?' },
  { lang: 'te', label: 'తెలుగు', text: 'నమస్కారం రవి గారు, KONU నుంచి ప్రీతి. ఈ శనివారం site visit book చేయమంటారా?' },
  { lang: 'hi', label: 'हिंदी', text: 'नमस्ते रवि जी, KONU से प्रीति बोल रही हूँ। क्या इस शनिवार site visit book कर दूँ?' },
]

function Waveform() {
  const ref = useRef<SVGSVGElement>(null)
  const still = useReducedMotion()
  useEffect(() => {
    const bars = Array.from(ref.current?.querySelectorAll('rect') ?? [])
    let frame = 0
    const draw = (t: number) => {
      bars.forEach((b, i) => {
        const x = i / bars.length
        const level = still ? 0.35 + 0.25 * Math.sin(x * 9) : 0.18 + 0.5 * Math.abs(Math.sin(t / 420 + x * 7)) * (0.55 + 0.45 * Math.sin(t / 900 + x * 13)) + 0.12 * Math.sin(t / 130 + i)
        const h = Math.max(4, Math.min(1, Math.abs(level)) * 120)
        b.setAttribute('height', String(h))
        b.setAttribute('y', String(70 - h / 2))
      })
      if (!still) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [still])
  return (
    <svg ref={ref} className="lp-wave" viewBox="0 0 480 140" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 48 }, (_, i) => <rect key={i} x={i * 10 + 2} y={60} width={5} height={20} rx={2.5} />)}
    </svg>
  )
}

function Transcript() {
  const still = useReducedMotion()
  const [i, setI] = useState(0)
  const [n, setN] = useState(still ? LINES[0].text.length : 0)
  useEffect(() => {
    const line = LINES[i].text
    if (still) { setN(line.length); const t = setTimeout(() => setI((i + 1) % LINES.length), 3500); return () => clearTimeout(t) }
    if (n < line.length) { const t = setTimeout(() => setN(n + 1), 28); return () => clearTimeout(t) }
    const t = setTimeout(() => { setI((i + 1) % LINES.length); setN(0) }, 2200)
    return () => clearTimeout(t)
  }, [i, n, still])
  const line = LINES[i]
  return (
    <div className="lp-bubble" aria-live="off">
      <span className="lp-bubble-lang">{line.label}</span>
      <p lang={line.lang}>{line.text.slice(0, still ? undefined : n)}<span className="lp-caret" aria-hidden="true" /></p>
    </div>
  )
}

function Magnetic({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const sx = useSpring(x, { stiffness: 300, damping: 20 })
  const sy = useSpring(y, { stiffness: 300, damping: 20 })
  const still = useReducedMotion()
  return (
    <motion.button type="button" className="lp-cta" style={still ? undefined : { x: sx, y: sy }} onClick={onClick}
      onPointerMove={(e) => { if (still) return; const r = e.currentTarget.getBoundingClientRect(); x.set((e.clientX - r.left - r.width / 2) * 0.25); y.set((e.clientY - r.top - r.height / 2) * 0.3) }}
      onPointerLeave={() => { x.set(0); y.set(0) }} whileTap={{ scale: 0.97 }}>
      {children}
    </motion.button>
  )
}

function Hero({ onSignIn }: { onSignIn: () => void }) {
  const ref = useRef<HTMLElement>(null)
  return (
    <header ref={ref} className="lp-hero" onPointerMove={(e) => {
      const r = e.currentTarget.getBoundingClientRect()
      e.currentTarget.style.setProperty('--gx', `${e.clientX - r.left}px`)
      e.currentTarget.style.setProperty('--gy', `${e.clientY - r.top}px`)
    }}>
      <div className="lp-glow" aria-hidden="true" />
      <div className="lp-hero-text">
        <motion.p className="lp-kicker" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>KONU Voice · AI calling for real estate</motion.p>
        <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05, duration: 0.6 }}>Every lead.<br />Called in seconds.</motion.h1>
        <motion.p className="lp-sub" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12, duration: 0.6 }}>
          KONU's voice agents call every new enquiry within a minute, answer every incoming call, and work through campaign lists, in Telugu, Hindi and English, and book the site visit.
        </motion.p>
        <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.6 }}>
          <Magnetic onClick={onSignIn}>Sign in</Magnetic>
        </motion.div>
      </div>
      <div className="lp-stage" aria-hidden="true">
        <Waveform />
        <div className="lp-phone">
          <span className="lp-ring" /><span className="lp-ring r2" />
          <div className="lp-phone-screen">
            <PhoneCall size={22} />
            <b>KONU · IRA Moonglade</b>
            <span>Calling Ravi…</span>
          </div>
        </div>
        <Transcript />
      </div>
    </header>
  )
}

// ---------------------------------------------------------------- how it works

function How() {
  const ref = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 80%', 'end 40%'] })
  const draw = useSpring(scrollYProgress, { stiffness: 120, damping: 30 })
  const [step, setStep] = useState(0)
  useEffect(() => draw.on('change', (v) => setStep(v > 0.78 ? 3 : v > 0.42 ? 2 : v > 0.05 ? 1 : 0)), [draw])
  return (
    <Section id="how" kicker="How it works" title="From enquiry to site visit, without a missed call">
      <div ref={ref} className="lp-how">
        <svg className="lp-path" viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
          <path d="M60 60 C 260 0, 340 120, 500 60 S 760 0, 940 60" className="lp-path-bg" />
          <motion.path d="M60 60 C 260 0, 340 120, 500 60 S 760 0, 940 60" className="lp-path-fg" style={{ pathLength: draw }} />
        </svg>
        <ol className="lp-steps">
          <li data-on={step >= 1 || undefined}>
            <div className="lp-icon-stack" aria-hidden="true">
              {['f', 'G', 'www'].map((t, i) => <motion.span key={t} className="lp-src" animate={step >= 1 ? { x: 0, y: 0, opacity: 1 } : { x: -40 + i * 10, y: -30, opacity: 0 }} transition={{ delay: i * 0.08 }}>{t}</motion.span>)}
            </div>
            <h3>Lead lands</h3><p>A Meta or Google form, the website, a portal or WhatsApp. It reaches KONU in a second.</p>
          </li>
          <li data-on={step >= 2 || undefined}>
            <div className="lp-icon-stack" aria-hidden="true"><span className="lp-ripple" /><PhoneCall size={28} /></div>
            <h3>Agent calls</h3><p>Within a minute, in the caller's language. It answers questions from the project facts and qualifies the budget.</p>
          </li>
          <li data-on={step >= 3 || undefined}>
            <div className="lp-icon-stack" aria-hidden="true">
              <motion.span className="lp-cal" animate={step >= 3 ? { rotateY: 0 } : { rotateY: 90 }} transition={{ duration: 0.5 }}><CalendarCheck size={26} /><small>Sat 11:00</small></motion.span>
              <motion.span className="lp-pin" animate={step >= 3 ? { y: 0, opacity: 1 } : { y: -30, opacity: 0 }} transition={{ delay: 0.3, type: 'spring', stiffness: 400, damping: 14 }}><MapPin size={20} /></motion.span>
            </div>
            <h3>Visit booked</h3><p>A slot from the sales team's calendar, and the location pin on WhatsApp. The rep gets an alert.</p>
          </li>
        </ol>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- console preview

function Preview() {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.3 })
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'center center'] })
  const rotate = useTransform(scrollYProgress, [0, 1], [24, 0])
  const scale = useTransform(scrollYProgress, [0, 1], [0.9, 1])
  const still = useReducedMotion()
  const [lit, setLit] = useState(0)
  useEffect(() => {
    if (!inView) return
    if (still) { setLit(3); return }
    const t = setInterval(() => setLit((n) => (n >= 3 ? n : n + 1)), 450)
    return () => clearInterval(t)
  }, [inView, still])
  const lines = [['Ravi Kumar', 'Talking', 'Preeti'], ['Sita Rao', 'Ringing', 'Rohit'], ['+91 98444 44444', 'Talking', 'Ira'], ['', 'Idle', '']]
  return (
    <Section id="console" kicker="The console" title="Everything the agents do, live">
      <div ref={ref} className="lp-preview-wrap">
        <motion.div className="lp-preview" style={still ? undefined : { rotateX: rotate, scale }} aria-label="A preview of the KONU Voice console with example numbers" role="img">
          <div className="lp-pv-top"><b>Today</b><span className="lp-pv-pill"><i />{lit} on calls · 4 lines</span></div>
          <div className="lp-pv-tiles">
            {[['Calls today', '126'], ['Answered', '61%'], ['Qualified', '18'], ['Visits booked', '9']].map(([k, v]) => (
              <div key={k}><span>{k}</span><b>{inView ? <Ticker value={v} /> : v}</b></div>
            ))}
          </div>
          <ol className="lp-pv-lines">
            {lines.map(([who, state, agent], i) => {
              const on = i < lit && state !== 'Idle'
              return <li key={i} data-on={on || undefined}><span>Line {i + 1}</span><span className="lp-dot" />{on ? <><b>{who}</b><span>{state} · {agent}</span></> : <span className="muted">Idle</span>}</li>
            })}
          </ol>
        </motion.div>
        <p className="lp-note">Example numbers.</p>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- inbound vs outbound

function InOut() {
  const [mode, setMode] = useState<'in' | 'out'>('in')
  return (
    <Section id="inout" kicker="Both directions" title="Answers every call. Calls every lead.">
      <div className="lp-toggle" role="radiogroup" aria-label="Show">
        <LayoutGroup id="inout">
          {(['in', 'out'] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}>
              {mode === m && <motion.span layoutId="lp-toggle-bg" className="lp-toggle-bg" transition={{ type: 'spring', stiffness: 500, damping: 35 }} />}
              <span>{m === 'in' ? <><PhoneIncoming size={16} aria-hidden="true" /> Incoming</> : <><Megaphone size={16} aria-hidden="true" /> Campaigns</>}</span>
            </button>
          ))}
        </LayoutGroup>
      </div>
      <LayoutGroup id="inout-art">
        <div className="lp-inout" data-mode={mode}>
          <AnimatePresence mode="popLayout" initial={false}>
            {mode === 'in' ? (
              <motion.div key="in" className="lp-art" initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 30 }}>
                <motion.div layoutId="lp-hub" className="lp-hub"><PhoneIncoming size={26} aria-hidden="true" /><b>040 1234 5678</b><span>KONU main line</span></motion.div>
                <div className="lp-arrow" aria-hidden="true" />
                <div className="lp-cards"><div><b>Ira · receptionist</b><span>Answers in Telugu, remembers last time's call, books the visit</span></div><div><b>Missed? Called back</b><span>Nobody who rings is left without a reply</span></div></div>
              </motion.div>
            ) : (
              <motion.div key="out" className="lp-art" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }}>
                <div className="lp-cards">{['Kokapet old enquiries · 120', 'Launch EOI list · 340', 'Visit reminders · 18'].map((t) => <div key={t}><b>{t.split(' · ')[0]}</b><span>{t.split(' · ')[1]} people</span></div>)}</div>
                <div className="lp-arrow" aria-hidden="true" />
                <motion.div layoutId="lp-hub" className="lp-hub"><Megaphone size={26} aria-hidden="true" /><b>2 of 4 lines</b><span>Within 10:00–19:00 IST, retries by plan, DNC skipped</span></motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </LayoutGroup>
    </Section>
  )
}

// ---------------------------------------------------------------- funnel

function Funnel() {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { once: true, amount: 0.4 })
  const rows: [string, number][] = [['Dialled', 1000], ['Connected', 620], ['Interested', 240], ['Visit booked', 85]]
  return (
    <Section id="funnel" kicker="What it leads to" title="Fewer leads lost between the ad and the site">
      <div ref={ref} className="lp-funnel">
        {rows.map(([k, v], i) => (
          <div key={k} className="lp-fn-row">
            <span>{k}</span>
            <span className="lp-fn-track"><motion.i initial={{ width: 0 }} animate={{ width: inView ? `${(v / rows[0][1]) * 100}%` : 0 }} transition={{ duration: 0.9, delay: i * 0.15, ease: [0.22, 1, 0.36, 1] }} /></span>
            <b className="num">{inView ? <Ticker value={v.toLocaleString('en-IN')} /> : 0}</b>
          </div>
        ))}
        <p className="lp-note">An example campaign, not a promise.</p>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- languages

const SAMPLES: Record<string, { src?: string; from?: number; to?: number; say?: string; label: string; lang: string }> = {
  te: { src: 'audio/suresh.mp3', from: 17.96, to: 20.65, label: 'తెలుగు', lang: 'te' },
  hi: { src: 'audio/pooja.mp3', from: 29.59, to: 34.74, label: 'हिंदी', lang: 'hi' },
  en: { say: 'Hello, this is KONU. Shall I book your site visit for Saturday at eleven?', label: 'EN', lang: 'en' },
}

function Languages() {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const stop = () => { audio.current?.pause(); if ('speechSynthesis' in window) window.speechSynthesis.cancel(); setPlaying(null) }
  const play = (k: string) => {
    stop()
    const s = SAMPLES[k]
    if (s.say) {
      if (!('speechSynthesis' in window)) return
      const u = new SpeechSynthesisUtterance(s.say); u.lang = 'en-IN'; u.onend = () => setPlaying(null)
      window.speechSynthesis.speak(u); setPlaying(k); return
    }
    const a = audio.current ?? (audio.current = new Audio())
    a.src = `${import.meta.env.BASE_URL}${s.src}`
    a.currentTime = s.from ?? 0
    const end = () => { if (a.currentTime >= (s.to ?? Infinity)) { a.pause(); setPlaying(null); a.removeEventListener('timeupdate', end) } }
    a.addEventListener('timeupdate', end)
    void a.play().then(() => setPlaying(k)).catch(() => setPlaying(null))
  }
  useEffect(() => () => stop(), [])
  return (
    <Section id="languages" kicker="Languages" title="Speaks the way Hyderabad speaks">
      <div className="lp-orbit-wrap">
        <div className="lp-orbit">
          <span className="lp-mic" aria-hidden="true"><Mic size={30} /></span>
          {Object.entries(SAMPLES).map(([k, s], i) => (
            <button key={k} type="button" className="lp-chip" style={{ ['--i' as string]: i }} data-on={playing === k || undefined} lang={s.lang}
              onPointerEnter={() => play(k)} onPointerLeave={stop} onFocus={() => play(k)} onBlur={stop} onClick={() => (playing === k ? stop() : play(k))}
              aria-label={`Play a ${k === 'te' ? 'Telugu' : k === 'hi' ? 'Hindi' : 'English'} sample`}>
              <span>{s.label}</span>
            </button>
          ))}
        </div>
        <p className="lp-note">Hover or tap a language to hear a line from a sample call. Agents switch language mid-call when the caller does. (English is read by your browser's voice.)</p>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- projects marquee

const CARDS = [
  { name: 'IRA Moonglade', place: 'Kokapet, Hyderabad', note: 'IRA Realty · now calling' },
  { name: 'Kokapet', place: 'Financial District', note: 'Apartments and villas' },
  { name: 'Tellapur', place: 'West Hyderabad', note: 'Villas and gated plots' },
  { name: 'Shadnagar', place: 'South Hyderabad', note: 'Open plots' },
  { name: 'Miyapur', place: 'North-west Hyderabad', note: '2 and 3 BHK' },
  { name: 'Narsingi', place: 'Outer Ring Road', note: 'High-rise living' },
]

function Marquee() {
  const row = [...CARDS, ...CARDS]
  return (
    <Section id="projects" kicker="Projects" title="Calling for KONU's projects across Hyderabad">
      <div className="lp-marquee" aria-label="KONU projects and areas">
        <ul className="lp-marquee-track">
          {row.map((c, i) => (
            <li key={i} className="lp-card" aria-hidden={i >= CARDS.length || undefined}><b>{c.name}</b><span>{c.place}</span><small>{c.note}</small></li>
          ))}
        </ul>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- page

export function Landing() {
  const { auth } = useAuth()
  const needsCard = (auth.status === 'signed_out' && auth.refused) || auth.status === 'error' || auth.status === 'unconfigured'
  const [open, setOpen] = useState(needsCard || /[?&#](code|token|error)=/.test(window.location.href))
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (needsCard) setOpen(true) }, [needsCard])
  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  useEffect(() => { document.title = 'KONU Voice: AI calling for real estate' }, [])

  return (
    <div className="lp" id="main">
      <nav className="lp-nav" aria-label="KONU Voice">
        <img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="88" height="21" alt="KONU" className="vt-logo" />
        <span className="lp-nav-name">Voice</span>
        <button type="button" className="lp-nav-signin" onClick={() => setOpen(true)}>Sign in</button>
      </nav>
      <Hero onSignIn={() => setOpen(true)} />
      <How />
      <Preview />
      <InOut />
      <Funnel />
      <Languages />
      <Marquee />
      <footer className="lp-footer">
        <div>
          <img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="88" height="21" alt="KONU" />
          <p>KONU (Kokku Proptech) · Real-estate sales and marketing · Hyderabad</p>
          <p className="lp-note">KONU Voice is KONU's own console, for KONU staff. There is no sign-up.</p>
        </div>
        <button type="button" className="lp-cta" onClick={() => setOpen(true)}>Sign in</button>
      </footer>
      <dialog ref={dialog} className="lp-dialog" aria-labelledby="lp-signin-title" onClose={() => setOpen(false)} onClick={(e) => { if (e.target === e.currentTarget) setOpen(false) }}>
        <button type="button" className="icon-btn lp-dialog-x" aria-label="Close" onClick={() => setOpen(false)}><X size={18} /></button>
        {open && <SignInCard titleId="lp-signin-title" />}
      </dialog>
    </div>
  )
}
