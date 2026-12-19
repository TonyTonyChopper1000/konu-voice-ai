import { ArrowLeft, Eye, EyeOff } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { signInWithPassword, useAuth } from '../lib/auth'
import { ADMIN_EMAIL } from '../lib/env'
import '../landing/landing.css'

/** Voice waves for the sign-in panel: a few layered sine lines, drawn on a canvas. */
function VoiceWaves() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    const size = () => { const r = canvas.getBoundingClientRect(); canvas.width = r.width * devicePixelRatio; canvas.height = r.height * devicePixelRatio }
    size()
    const ro = new ResizeObserver(size); ro.observe(canvas)
    const lines = [
      { amp: 0.32, freq: 1.6, speed: 0.0011, alpha: 0.95, width: 3 },
      { amp: 0.22, freq: 2.3, speed: -0.0015, alpha: 0.55, width: 2 },
      { amp: 0.42, freq: 1.1, speed: 0.0008, alpha: 0.3, width: 2 },
      { amp: 0.14, freq: 3.4, speed: 0.0021, alpha: 0.4, width: 1.5 },
    ]
    const draw = (t: number) => {
      const { width: w, height: h } = canvas
      ctx.clearRect(0, 0, w, h)
      const talk = 0.55 + 0.45 * Math.abs(Math.sin(t / 900)) * Math.abs(Math.sin(t / 370))
      for (const l of lines) {
        ctx.beginPath()
        for (let x = 0; x <= w; x += 4) {
          const p = x / w
          const env = Math.sin(p * Math.PI) ** 1.6
          const y = h / 2 + Math.sin(p * Math.PI * 2 * l.freq + t * l.speed * 6) * Math.sin(p * 7 + t * l.speed * 2) * l.amp * h * env * (still ? 0.8 : talk)
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
        }
        ctx.strokeStyle = `rgba(255,255,255,${l.alpha})`
        ctx.lineWidth = l.width * devicePixelRatio
        ctx.lineCap = 'round'
        ctx.stroke()
      }
      if (!still) raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [])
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
      <aside className="si-brand">
        <img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="92" height="22" alt="KONU" className="vt-logo" />
        <VoiceWaves />
        <p lang="te">నమస్కారం<small lang="en">KONU Voice: the console for KONU’s AI calling agents.</small></p>
      </aside>
      <main className="si-main">
        {onBack && <button type="button" className="si-back" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />Back</button>}
        <div className="si-form">
          <h1 id="signin-title">Sign in</h1>
          <p>Use the KONU admin email and password.</p>

          {auth.status === 'unconfigured' && <p className="si-msg" role="alert">The database connection is not set up. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>, then rebuild.</p>}
          {auth.status === 'error' && <p className="si-msg is-bad" role="alert">{auth.message}<button type="button" onClick={retry}>Try again</button></p>}
          {refused && <p className="si-msg is-bad" role="alert">That account cannot use KONU Voice, so it has been signed out.</p>}

          {auth.status === 'loading' ? <p className="si-msg" role="status">Checking your sign-in…</p>
            : auth.status !== 'unconfigured' && (
              <form onSubmit={send} noValidate className="si-form">
                <label htmlFor="signin-email">Email</label>
                <input id="signin-email" type="email" autoComplete="username" inputMode="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
                <label htmlFor="signin-password">Password</label>
                <div className="si-pass">
                  <input id="signin-password" type={show ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>{show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
                </div>
                <button type="submit" className="lp-btn" disabled={busy || !email.trim() || !password}>{busy ? 'Signing in…' : 'Sign in'}</button>
              </form>
            )}
          {problem && <p className="si-msg is-bad" role="alert">{problem}</p>}
          <p className="si-help">Forgot the password? Set a new one in Supabase → Authentication → Users.</p>
        </div>
      </main>
    </div>
  )
}

export function SignIn() {
  return <SignInScreen />
}
