import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ADMIN_EMAIL, CONFIGURED, SKIP_AUTH } from './env'
import { supabase } from './supabase'

export type Auth =
  | { status: 'loading' }
  | { status: 'unconfigured' }
  | { status: 'signed_out'; refused?: boolean }
  | { status: 'error'; message: string }
  | { status: 'signed_in'; email: string; session: Session | null; preview?: boolean }

type Ctx = { auth: Auth; signOut: () => Promise<void>; retry: () => void }
const AuthContext = createContext<Ctx | null>(null)

/**
 * The route guard. Three locks stand behind it: the sign-up hook refuses other addresses,
 * the database rules return nothing to anyone else, and this signs them straight out.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<Auth>(() =>
    SKIP_AUTH ? { status: 'signed_in', email: ADMIN_EMAIL, session: null, preview: true } : CONFIGURED ? { status: 'loading' } : { status: 'unconfigured' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (SKIP_AUTH || !CONFIGURED) return
    let live = true
    const refuse = async () => { await supabase.auth.signOut(); if (live) setAuth({ status: 'signed_out', refused: true }) }

    const check = async (session: Session | null) => {
      if (!session) { if (live) setAuth((a) => (a.status === 'signed_out' ? a : { status: 'signed_out' })); return }
      const email = session.user.email?.toLowerCase() ?? ''
      if (email !== ADMIN_EMAIL || !session.user.email_confirmed_at) return refuse()
      const { data, error } = await supabase.rpc('am_i_admin')
      if (!live) return
      if (error) { setAuth({ status: 'error', message: 'Could not check your access with the server. Check the connection and try again.' }); return }
      if (data !== true) return refuse()
      // The KONU logo morphs from the sign-in screen into the sidebar.
      const go = () => setAuth({ status: 'signed_in', email, session })
      const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown }
      if (doc.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) doc.startViewTransition(() => flushSync(go))
      else go()
    }

    supabase.auth.getSession().then(({ data }) => check(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') void check(session)
      else if (event === 'TOKEN_REFRESHED' && session) setAuth((a) => (a.status === 'signed_in' ? { ...a, session } : a))
    })
    return () => { live = false; sub.subscription.unsubscribe() }
  }, [attempt])

  const signOut = useCallback(async () => {
    if (!SKIP_AUTH) await supabase.auth.signOut()
    setAuth({ status: 'signed_out' })
  }, [])
  const retry = useCallback(() => { setAuth({ status: 'loading' }); setAttempt((n) => n + 1) }, [])

  return <AuthContext.Provider value={{ auth, signOut, retry }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}

/** The signed-in admin; only call inside the signed-in app. */
export function useAdmin() {
  const { auth } = useAuth()
  if (auth.status !== 'signed_in') throw new Error('useAdmin while signed out')
  return auth
}

export async function sendMagicLink(email: string) {
  return supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: window.location.origin, shouldCreateUser: true } })
}
export async function signInWithGoogle() {
  return supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin, queryParams: { prompt: 'select_account' } } })
}
