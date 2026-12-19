import { useSyncExternalStore, type MouseEvent, type ReactNode } from 'react'
import { motionLevel } from './motionPref'
import { flushSync } from 'react-dom'

// A preview that is not served from the root of its own address keeps the page in the hash: #/agents/abc/script
const HASH = import.meta.env.MODE === 'preview'
const hashFor = (path: string) => path
const here = () => {
  if (!HASH) return window.location.pathname.replace(/\/+$/, '') || '/'
  const name = window.location.hash.slice(1).split(/[#?]/)[0]
  return name.startsWith('/') ? name.replace(/\/+$/, '') || '/' : '/'
}

/** '/agents/:id/:tab' against '/agents/abc/script' gives { id: 'abc', tab: 'script' }; no match gives null. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split('/').filter(Boolean)
  const got = path.split('/').filter(Boolean)
  if (want.length !== got.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < want.length; i++) {
    if (want[i].startsWith(':')) params[want[i].slice(1)] = decodeURIComponent(got[i])
    else if (want[i] !== got[i]) return null
  }
  return params
}

/** Swaps the address without adding to history, for old addresses that moved. */
export function replace(to: string) {
  if (HASH) window.location.replace(`#${to}`)
  else window.history.replaceState(null, '', to)
  emit()
}
const address = (to: string) => (HASH ? `#${hashFor(to.split('#')[0])}` : to)

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  window.addEventListener('popstate', l)
  window.addEventListener('hashchange', l)
  return () => { listeners.delete(l); window.removeEventListener('popstate', l); window.removeEventListener('hashchange', l) }
}

export const usePath = () => useSyncExternalStore(subscribe, here)

export function go(to: string, stay = false) {
  const [path, hash] = to.split('#')
  if (to === here()) { window.scrollTo({ top: 0 }); return }
  const move = () => {
    if (path !== here()) { if (HASH) window.location.hash = hashFor(path); else window.history.pushState(null, '', to) }
    flushSync(emit)
    if (stay) return // a side panel changed, the page did not
    const target = hash ? document.getElementById(hash) : null
    if (target) target.scrollIntoView()
    else window.scrollTo(0, 0)
  }
  const still = motionLevel() === 'off'
  if (document.startViewTransition && !still && !stay) document.startViewTransition(move)
  else move()
  if (!stay) document.getElementById('main')?.focus({ preventScroll: true })
}

type LinkProps = { to: string; className?: string; children: ReactNode; current?: boolean; stay?: boolean }

export function Link({ to, className, children, current, stay }: LinkProps) {
  const click = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    go(to, stay)
  }
  return <a href={address(to)} className={className} onClick={click} aria-current={current ? 'page' : undefined}>{children}</a>
}
