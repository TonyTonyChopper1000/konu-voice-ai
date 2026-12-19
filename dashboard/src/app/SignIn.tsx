import { ArrowLeft, Eye, EyeOff } from 'lucide-react'
import { AnimatePresence, motion, useAnimate, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { EASE, Greeting, Magnetic } from '../landing/motionkit'
import { signInWithPassword, useAuth } from '../lib/auth'
import { ADMIN_EMAIL } from '../lib/env'
import '../landing/landing.css'

type Pulse = { current: number }

/**
 * Voice ribbons for the sign-in panel, drawn on a canvas. They breathe on their own, swell for a moment
 * with each key you press (`pulse`), and keep swelling while `busy`. Both ends fade out.
 */
function VoiceWaves({ pulse, busy }: { pulse: Pulse; busy: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const busyRef = useRef(busy)
  busyRef.current = busy
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0, w = 0, h = 0, dpr = 1, energy = 0.5
    const size = () => { const r = canvas.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); w = r.width; h = r.height; canvas.width = w * dpr; canvas.height = h * dpr; if (still) draw(0) }
    const lines = [
      { amp: 0.36, k: 1.5, speed: 1.1, alpha: 0.95, width: 2.4, c: 0.5, s: 0.26 },
      { amp: 0.26, k: 2.2, speed: -1.5, alpha: 0.55, width: 1.6, c: 0.42, s: 0.22 },
      { amp: 0.44, k: 1.1, speed: 0.8, alpha: 0.3, width: 1.4, c: 0.58, s: 0.3 },
      { amp: 0.18, k: 3.3, speed: 2.1, alpha: 0.45, width: 1.2, c: 0.5, s: 0.18 },
      { amp: 0.3, k: 1.8, speed: -0.7, alpha: 0.2, width: 6, c: 0.5, s: 0.24 },
    ]
    const draw = (now: number) => {
      const t = now / 1000
      pulse.current *= 0.93
      const talk = 0.45 + 0.4 * Math.abs(Math.sin(t * 1.1)) * Math.abs(Math.sin(t * 2.7))
      const want = still ? 0.7 : Math.min(1.6, talk + pulse.current + (busyRef.current ? 0.7 + 0.3 * Math.sin(t * 9) : 0))
      energy += (want - energy) * 0.12
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      ctx.lineCap = 'round'
      for (const l of lines) {
        const centre = l.c + Math.sin(t * 0.4 + l.k) * 0.08
        ctx.beginPath()
        for (let x = 0; x <= w; x += 3) {
          const p = x / w
          const d = (p - centre) / l.s
          const env = Math.exp(-d * d)
          const y = h / 2 + Math.sin(p * Math.PI * 2 * l.k - t * l.speed * 2.2) * l.amp * h * env * energy
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
        }
        ctx.strokeStyle = `rgba(255,255,255,${l.alpha})`
        ctx.lineWidth = l.width
        ctx.stroke()
      }
      // fade both ends
      ctx.globalCompositeOperation = 'destination-in'
      const f = ctx.createLinearGradient(0, 0, w, 0)
      f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(0.18, '#000'); f.addColorStop(0.82, '#000'); f.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = f; ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'source-over'
      if (!still) raf = requestAnimationFrame(draw)
    }
    size()
    const ro = new ResizeObserver(size); ro.observe(canvas)
    if (!still) raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [pulse])
  return <canvas ref={ref} className="si-waves" aria-hidden="true" />
}

/** Sign in with the email and password set in Supabase. Only the KONU admin account gets in. */
export function SignInScreen({ onBack }: { onBack?: () => void }) {
  const { auth, retry } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const refused = auth.status === 'signed_out' && auth.refused
  const still = useReducedMotion()
  const pulse = useRef(0)
  const [formScope, animateForm] = useAnimate()
  const nudge = () => { pulse.current = Math.min(0.9, pulse.current + 0.35) }
  useEffect(() => {
    if (problem && !still && formScope.current) void animateForm(formScope.current, { x: [0, -12, 10, -7, 4, 0] }, { duration: 0.45 })
  }, [problem, still, animateForm, formScope])
  const stagger = (i: number) => (still ? {} : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.7, delay: 0.25 + i * 0.07, ease: EASE } })

  const send = async (e: FormEvent) => {
    e.preventDefault()
    setProblem('')
    if (email.trim().toLowerCase() !== ADMIN_EMAIL) { setProblem('That email cannot sign in. KONU Voice is for the KONU admin account only.'); return }
    setBusy(true)
    const { error } = await signInWithPassword(email, password)
    setBusy(false)
    if (!error) return
    if (/invalid login credentials/i.test(error.message)) setProblem('Wrong email or password.')
    else if (/not confirmed/i.test(error.message)) setProblem('This account is not confirmed yet. Confirm it in Supabase → Authentication → Users.')
    else if (/rate|too many/i.test(error.message)) setProblem('Too many attempts. Wait a minute and try again.')
    else setProblem(`Could not sign in: ${error.message}`)
  }

  return (
    <div className="si" id="main">
      <motion.aside className="si-brand" initial={still ? false : { clipPath: 'inset(0 100% 0 0)' }} animate={{ clipPath: 'inset(0 0% 0 0)' }} transition={{ duration: 1, ease: [0.76, 0, 0.24, 1] }}>
        <div className="lp-grain" aria-hidden="true" />
        <motion.img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="92" height="22" alt="KONU" className="vt-logo" {...stagger(2)} />
        <VoiceWaves pulse={pulse} busy={busy} />
        <div className="si-hello">
          <Greeting className="si-greet" every={2800} />
          <motion.small {...stagger(4)}>KONU Voice: the console for KONU’s AI calling agents.</motion.small>
        </div>
      </motion.aside>
      <main className="si-main">
        {onBack && <motion.button type="button" className="si-back" onClick={onBack} {...stagger(0)} whileHover={still ? undefined : { x: -4 }}><ArrowLeft size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />Back</motion.button>}
        <div className="si-form" ref={formScope}>
          <motion.h1 id="signin-title" {...stagger(1)}>Sign in</motion.h1>
          <motion.p {...stagger(2)}>Use the KONU admin email and password.</motion.p>

          {auth.status === 'unconfigured' && <p className="si-msg" role="alert">The database connection is not set up. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>, then rebuild.</p>}
          {auth.status === 'error' && <p className="si-msg is-bad" role="alert">{auth.message}<button type="button" onClick={retry}>Try again</button></p>}
          {refused && <p className="si-msg is-bad" role="alert">That account cannot use KONU Voice, so it has been signed out.</p>}

          {auth.status === 'loading' ? <p className="si-msg" role="status">Checking your sign-in…</p>
            : auth.status !== 'unconfigured' && (
              <form onSubmit={send} noValidate className="si-form">
                <motion.label htmlFor="signin-email" {...stagger(3)}>Email</motion.label>
                <motion.div className="si-field" {...stagger(4)}>
                  <input id="signin-email" type="email" autoComplete="username" inputMode="email" required autoFocus value={email} onChange={(e) => { setEmail(e.target.value); nudge() }} />
                </motion.div>
                <motion.label htmlFor="signin-password" {...stagger(5)}>Password</motion.label>
                <motion.div className="si-pass si-field" {...stagger(6)}>
                  <input id="signin-password" type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => { setPassword(e.target.value); nudge() }} />
                  <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span key={String(show)} initial={{ opacity: 0, rotate: -90, scale: 0.6 }} animate={{ opacity: 1, rotate: 0, scale: 1 }} exit={{ opacity: 0, rotate: 90, scale: 0.6 }} transition={{ duration: 0.2 }} style={{ display: 'grid' }}>
                        {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                      </motion.span>
                    </AnimatePresence>
                  </button>
                </motion.div>
                <motion.div {...stagger(7)}>
                  <Magnetic type="submit" className="lp-btn si-submit" disabled={busy || !email.trim() || !password} pull={0.2}>
                    {busy ? <><span className="si-busy" aria-hidden="true"><i /><i /><i /><i /></span>Signing in…</> : <>Sign in <span className="lp-arrow" aria-hidden="true">→</span></>}
                  </Magnetic>
                </motion.div>
              </form>
            )}
          <AnimatePresence>
            {problem && <motion.p key={problem} className="si-msg is-bad" role="alert" initial={{ opacity: 0, height: 0, y: -6 }} animate={{ opacity: 1, height: 'auto', y: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.3, ease: EASE }}>{problem}</motion.p>}
          </AnimatePresence>
          <motion.p className="si-help" {...stagger(8)}>Forgot the password? Set a new one in Supabase → Authentication → Users.</motion.p>
        </div>
      </main>
    </div>
  )
}

export function SignIn() {
  return <SignInScreen />
}
