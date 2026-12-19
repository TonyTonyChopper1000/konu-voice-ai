// The only page a signed-out visitor sees. Email and password of the Supabase user; only the KONU admin
// account gets in. The brand panel shows what the console runs: an AI agent talking in three languages.
import { AlertTriangle, Eye, EyeOff, Languages, Loader2, Lock, Mail, PhoneCall, ShieldCheck, Timer } from 'lucide-react'
import { AnimatePresence, motion, useAnimate, useMotionValue, useSpring, useTransform } from 'motion/react'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { signInWithPassword, useAuth } from '../lib/auth'
import { ADMIN_EMAIL } from '../lib/env'
import { useMotionLevel } from '../lib/motionPref'
import { EASE, Greeting, Magnetic } from './motion'
import { VoiceField } from './VoiceField'
import './signin.css'

const logo = `${import.meta.env.BASE_URL}konu-logo.png`

const LINES = [
  { lang: 'te', said: 'నమస్తే రవి గారు, KONU నుండి ప్రీతి మాట్లాడుతున్నాను.', en: 'Namaste Ravi garu, Preeti from KONU here.', tongue: 'Telugu' },
  { lang: 'hi', said: 'शनिवार सुबह 11 बजे साइट विज़िट ठीक रहेगा?', en: 'Would a site visit on Saturday at 11 am suit you?', tongue: 'Hindi' },
  { lang: 'en', said: 'Done. Your visit to IRA Moonglade is booked.', en: 'Visit booked · Sat 11:00', tongue: 'English' },
]

/** A glass card with the call going on right now: who is talking, a live equaliser and the line they said. */
/** Letters, keeping Telugu and Devanagari syllables whole. */
const graphemes = (t: string) => typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(t)].map((g) => g.segment) : [...t]

function LiveCard() {
  const level = useMotionLevel()
  const still = level === 'off'
  const [i, setI] = useState(0)
  const [secs, setSecs] = useState(42)
  const [typed, setTyped] = useState(0)
  const line = LINES[i]
  const parts = graphemes(line.said)
  useEffect(() => {
    if (still) return
    const a = setInterval(() => setI((n) => (n + 1) % LINES.length), 4200)
    const b = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => { clearInterval(a); clearInterval(b) }
  }, [still])
  // the line types itself out (full motion); reduced and off show it whole
  useEffect(() => {
    if (level !== 'full') { setTyped(parts.length); return }
    setTyped(0)
    const t = setInterval(() => setTyped((n) => { if (n >= parts.length) { clearInterval(t); return n } return n + 1 }), 45)
    return () => clearInterval(t)
  }, [i, level, parts.length])
  return (
    <div className="si-card" aria-hidden="true">
      <div className="si-card-top">
        <span className="si-avatar">P<i /></span>
        <div><b>Preeti</b><small>AI agent · speaking {line.tongue}</small></div>
        <span className="si-card-eq"><i /><i /><i /><i /><i /></span>
        <time>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</time>
      </div>
      <div className="si-card-line">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={i} initial={{ opacity: 0, y: 12, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -10, filter: 'blur(6px)' }} transition={{ duration: 0.45, ease: EASE }}>
            <p lang={line.lang}>{parts.slice(0, typed).join('')}{typed < parts.length && <span className="si-caret" />}<span className="si-ghost">{parts.slice(typed).join('')}</span></p>
            <small>{line.en}</small>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

const FACTS = [
  { icon: PhoneCall, text: '4 lines live' },
  { icon: Languages, text: 'Telugu · Hindi · English' },
  { icon: Timer, text: 'New leads called in under a minute' },
]

/** Sign in with the email and password set in Supabase. Only the KONU admin account gets in. */
export function SignIn() {
  const { auth, retry } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [caps, setCaps] = useState(false)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const refused = auth.status === 'signed_out' && auth.refused
  const level = useMotionLevel()
  const still = level === 'off'
  const pulse = useRef(0)
  const [formScope, animateForm] = useAnimate()

  // the brand panel drifts a little with the pointer
  const px = useMotionValue(0), py = useMotionValue(0)
  const sx = useSpring(px, { stiffness: 60, damping: 18 }), sy = useSpring(py, { stiffness: 60, damping: 18 })
  const cardX = useTransform(sx, (v) => v * 18), cardY = useTransform(sy, (v) => v * 14)
  const blobX = useTransform(sx, (v) => v * -40), blobY = useTransform(sy, (v) => v * -30)
  const move = (e: React.PointerEvent) => {
    if (still || e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    px.set((e.clientX - r.left) / r.width - 0.5); py.set((e.clientY - r.top) / r.height - 0.5)
  }

  useEffect(() => { document.title = 'Sign in · KONU Voice' }, [])
  useEffect(() => {
    if (problem && level === 'full' && formScope.current) void animateForm(formScope.current, { x: [0, -12, 10, -7, 4, 0] }, { duration: 0.45 })
  }, [problem, level, animateForm, formScope])

  const nudge = () => { pulse.current = Math.min(0.9, pulse.current + 0.35) }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.('CapsLock') ?? false)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    setProblem('')
    if (!email.trim() || !password) { setProblem(!email.trim() && !password ? 'Enter your email and password.' : !email.trim() ? 'Enter your email.' : 'Enter your password.'); return }
    if (email.trim().toLowerCase() !== ADMIN_EMAIL) { setProblem('That email cannot sign in. KONU Voice is for the KONU admin account only.'); return }
    setBusy(true)
    const { error } = await signInWithPassword(email, password)
    setBusy(false)
    if (!error) return
    if (/invalid login credentials/i.test(error.message)) setProblem('Wrong email or password.')
    else if (/not confirmed/i.test(error.message)) setProblem('This account is not active yet. Contact your KONU admin.')
    else if (/rate|too many/i.test(error.message)) setProblem('Too many attempts. Wait a minute and try again.')
    else setProblem(`Could not sign in: ${error.message}`)
  }

  const step = (i: number) => (still ? {} : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.7, delay: 0.35 + i * 0.06, ease: EASE } })

  return (
    <div className="si" id="main">
      <motion.aside className="si-brand" onPointerMove={move} onPointerLeave={() => { px.set(0); py.set(0) }}
        initial={still ? false : { clipPath: 'inset(0 100% 0 0)' }} animate={{ clipPath: 'inset(0 0% 0 0)' }} transition={{ duration: 1.1, ease: [0.76, 0, 0.24, 1] }}>
        <motion.div className="si-blobs" style={{ x: blobX, y: blobY }} aria-hidden="true"><i /><i /><i /></motion.div>
        <div className="si-grain" aria-hidden="true" />

        <motion.header className="si-top" {...step(0)}>
          <img src={logo} width="96" height="23" alt="KONU" className="vt-logo" />
          <span className="si-tag"><i />Voice console</span>
        </motion.header>

        <div className="si-stage">
          <VoiceField pulse={pulse} busy={busy} />
          <motion.div className="si-card-wrap" style={{ x: cardX, y: cardY }}
            initial={still ? false : { opacity: 0, y: 40, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 80, damping: 16, delay: 0.7 }}>
            <LiveCard />
          </motion.div>
        </div>

        <div className="si-hello">
          <Greeting className="si-greet" every={2800} />
          <ul className="si-facts">
            {FACTS.map((f, i) => (
              <motion.li key={f.text} {...(still ? {} : { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.6, delay: 1 + i * 0.1, ease: EASE } })}>
                <f.icon size={15} aria-hidden="true" />{f.text}
              </motion.li>
            ))}
          </ul>
        </div>
      </motion.aside>

      <main className="si-main">
        <div className="si-dots" aria-hidden="true" />
        <div className="si-panel" ref={formScope}>
          <motion.p className="si-eyebrow" {...step(1)}><ShieldCheck size={15} aria-hidden="true" />Admin only</motion.p>
          <motion.h1 id="signin-title" {...step(2)}>Welcome back</motion.h1>
          <motion.p className="si-lead" {...step(3)}>Sign in to run KONU’s AI calling agents.</motion.p>

          {auth.status === 'unconfigured' && <p className="si-msg" role="alert">The database connection is not set up. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>, then rebuild.</p>}
          {auth.status === 'error' && <p className="si-msg is-bad" role="alert">{auth.message}<button type="button" onClick={retry}>Try again</button></p>}
          {refused && <p className="si-msg is-bad" role="alert">That account cannot use KONU Voice, so it has been signed out.</p>}

          {auth.status === 'loading' ? <p className="si-msg" role="status">Checking your sign-in…</p>
            : auth.status !== 'unconfigured' && (
              <form onSubmit={send} noValidate className="si-form">
                <motion.label htmlFor="signin-email" {...step(4)}>Email</motion.label>
                <motion.div className="si-input" {...step(5)}>
                  <Mail size={18} aria-hidden="true" />
                  <input id="signin-email" type="email" autoComplete="username" inputMode="email" required autoFocus placeholder="you@konu.in" aria-invalid={Boolean(problem) && !email.trim() || /email/i.test(problem) && !busy || undefined}
                    value={email} onChange={(e) => { setEmail(e.target.value); nudge() }} />
                </motion.div>
                <motion.label htmlFor="signin-password" {...step(6)}>Password</motion.label>
                <motion.div className="si-input" {...step(7)}>
                  <Lock size={18} aria-hidden="true" />
                  <input id="signin-password" type={show ? 'text' : 'password'} autoComplete="current-password" required aria-invalid={Boolean(problem) && !password || /password/i.test(problem) && !busy || undefined}
                    value={password} onChange={(e) => { setPassword(e.target.value); nudge() }} onKeyDown={keys} onKeyUp={keys} onBlur={() => setCaps(false)} aria-describedby={caps ? 'signin-caps' : undefined} />
                  <button type="button" className="si-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span key={String(show)} initial={{ opacity: 0, rotate: -90, scale: 0.6 }} animate={{ opacity: 1, rotate: 0, scale: 1 }} exit={{ opacity: 0, rotate: 90, scale: 0.6 }} transition={{ duration: 0.2 }}>
                        {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                      </motion.span>
                    </AnimatePresence>
                  </button>
                </motion.div>
                <AnimatePresence>
                  {caps && (
                    <motion.p id="signin-caps" className="si-caps" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }}>
                      <AlertTriangle size={14} aria-hidden="true" />Caps Lock is on
                    </motion.p>
                  )}
                </AnimatePresence>
                <motion.div {...step(8)}>
                  <Magnetic type="submit" className="si-submit" disabled={busy} pull={0.18}>
                    {busy ? <><Loader2 size={18} className="spin" aria-hidden="true" />Signing in…</> : <>Sign in <span className="si-arrow" aria-hidden="true">→</span></>}
                  </Magnetic>
                </motion.div>
              </form>
            )}
          <AnimatePresence>
            {problem && <motion.p key={problem} className="si-msg is-bad" role="alert" initial={{ opacity: 0, height: 0, y: -6 }} animate={{ opacity: 1, height: 'auto', y: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.3, ease: EASE }}>{problem}</motion.p>}
          </AnimatePresence>
          <motion.p className="si-help" {...step(9)}>Forgot your password? Contact your KONU admin.</motion.p>
        </div>
        <motion.footer className="si-foot" {...step(10)}>KONU Voice is for the KONU (Kokku Proptech) team, Hyderabad.</motion.footer>
      </main>
    </div>
  )
}
