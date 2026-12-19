import { Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { sendMagicLink, signInWithGoogle, useAuth } from '../lib/auth'
import { ADMIN_EMAIL } from '../lib/env'

function Google() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

/** The sign-in card: on its own page, or in the dialog the landing page opens. */
export function SignInCard({ titleId = 'signin-title' }: { titleId?: string }) {
  const { auth, retry } = useAuth()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const refused = auth.status === 'signed_out' && auth.refused

  const send = async (e: FormEvent) => {
    e.preventDefault()
    setProblem('')
    if (email.trim().toLowerCase() !== ADMIN_EMAIL) { setProblem('Not authorised. This console is for the KONU admin account only.'); return }
    setBusy(true)
    const { error } = await sendMagicLink(email)
    setBusy(false)
    if (error) setProblem(error.message.includes('authorised') ? 'Not authorised.' : 'Could not send the link. Try again in a minute.')
    else setSent(true)
  }
  const google = async () => {
    setProblem('')
    const { error } = await signInWithGoogle()
    if (error) setProblem('Google sign-in is not available right now. Use the email link instead.')
  }

  return (
      <div className="signin-card">
        <img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="104" height="25" alt="KONU" className="vt-logo" />
        <h1 id={titleId}>KONU Voice</h1>
        <p className="signin-lead">Every lead. Called in seconds.</p>

        {auth.status === 'unconfigured' && <p className="signin-msg" role="alert">The database connection is not set up. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>, then rebuild.</p>}
        {auth.status === 'error' && <p className="signin-msg" role="alert">{auth.message} <button type="button" className="link" onClick={retry}>Try again</button></p>}
        {refused && <p className="signin-msg is-bad" role="alert"><b>Not authorised.</b> That account cannot use this console, so it has been signed out.</p>}

        {auth.status === 'loading' ? <p className="signin-wait" role="status">Checking your sign-in…</p>
          : sent ? <p className="signin-msg is-good" role="status"><Mail size={16} aria-hidden="true" /> Check <b>{email}</b> for a sign-in link. It works once, for one hour.</p>
          : auth.status !== 'unconfigured' && (
            <>
              <button type="button" className="btn btn-block" onClick={google}><Google />Continue with Google</button>
              <p className="signin-or"><span>or</span></p>
              <form onSubmit={send} noValidate>
                <label htmlFor="signin-email">Email</label>
                <input id="signin-email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                <button type="submit" className="btn btn-primary btn-block" disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
              </form>
            </>
          )}
        {problem && <p className="signin-msg is-bad" role="alert">{problem}</p>}
        <p className="signin-foot">For KONU (Kokku Proptech) staff only.</p>
      </div>
  )
}

export function SignIn() {
  return <main className="signin" id="main"><SignInCard /></main>
}
