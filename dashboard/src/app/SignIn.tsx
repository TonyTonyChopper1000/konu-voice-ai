import { ArrowLeft, Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { sendMagicLink, useAuth } from '../lib/auth'
import { ADMIN_EMAIL } from '../lib/env'
import '../landing/landing.css'

/** Sign in with a one-time email link. Only the KONU admin account gets in. */
export function SignInScreen({ onBack }: { onBack?: () => void }) {
  const { auth, retry } = useAuth()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const refused = auth.status === 'signed_out' && auth.refused

  const send = async (e: FormEvent) => {
    e.preventDefault()
    setProblem('')
    if (email.trim().toLowerCase() !== ADMIN_EMAIL) { setProblem('That email cannot sign in. KONU Voice is for the KONU admin account only.'); return }
    setBusy(true)
    const { error } = await sendMagicLink(email)
    setBusy(false)
    if (error) setProblem(error.message.includes('authorised') ? 'That email cannot sign in.' : 'The link could not be sent. Try again in a minute.')
    else setSent(true)
  }

  return (
    <div className="si" id="main">
      <aside className="si-brand">
        <img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="92" height="22" alt="KONU" className="vt-logo" />
        <p lang="te">నమస్కారం<small lang="en">KONU Voice: the console for KONU’s AI calling agents.</small></p>
      </aside>
      <main className="si-main">
        {onBack && <button type="button" className="si-back" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />Back</button>}
        <div className="si-form">
          <h1 id="signin-title">Sign in</h1>
          <p>We’ll email you a link that signs you in. It works once, for an hour.</p>

          {auth.status === 'unconfigured' && <p className="si-msg" role="alert">The database connection is not set up. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>, then rebuild.</p>}
          {auth.status === 'error' && <p className="si-msg is-bad" role="alert">{auth.message}<button type="button" onClick={retry}>Try again</button></p>}
          {refused && <p className="si-msg is-bad" role="alert">That account cannot use KONU Voice, so it has been signed out.</p>}

          {auth.status === 'loading' ? <p className="si-msg" role="status">Checking your sign-in…</p>
            : sent ? <p className="si-msg is-good" role="status"><Mail size={16} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />Link sent to <b>{email}</b>. Open it on this device.</p>
            : auth.status !== 'unconfigured' && (
              <form onSubmit={send} noValidate className="si-form">
                <label htmlFor="signin-email">Email</label>
                <input id="signin-email" type="email" autoComplete="email" inputMode="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
                <button type="submit" className="lp-btn" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
              </form>
            )}
          {problem && <p className="si-msg is-bad" role="alert">{problem}</p>}
        </div>
      </main>
    </div>
  )
}

export function SignIn() {
  return <SignInScreen />
}
