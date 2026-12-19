// The name the console greets you by: the account's own name if it has one, otherwise the one set in
// Settings → Appearance. Never the email address.
import { useSyncExternalStore } from 'react'
import { useAuth } from './auth'

const KEY = 'konu-display-name'
const listeners = new Set<() => void>()
const read = () => { try { return localStorage.getItem(KEY) ?? '' } catch { return '' } }

export function setDisplayName(name: string) {
  try { if (name.trim()) localStorage.setItem(KEY, name.trim()); else localStorage.removeItem(KEY) } catch { /* private mode */ }
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l) }
export const useStoredName = () => useSyncExternalStore(subscribe, read, () => '')

export function useDisplayName(): string {
  const stored = useStoredName()
  const { auth } = useAuth()
  const meta = auth.status === 'signed_in' ? (auth.session?.user.user_metadata ?? {}) as Record<string, unknown> : {}
  const fromAccount = String(meta.full_name ?? meta.name ?? '').trim()
  return (stored || fromAccount).split(' ')[0] ?? ''
}

/** Full name for menus: account name, stored name, or nothing. */
export function useFullName(): string {
  const stored = useStoredName()
  const { auth } = useAuth()
  const meta = auth.status === 'signed_in' ? (auth.session?.user.user_metadata ?? {}) as Record<string, unknown> : {}
  return stored || String(meta.full_name ?? meta.name ?? '').trim()
}
