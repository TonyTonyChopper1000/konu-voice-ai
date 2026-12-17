import { useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

// A preview that is not served from the root of its own address keeps the page in the hash: #calls-suresh
const HASH = import.meta.env.MODE === 'preview'
const hashFor = (path: string) => path.slice(1).replace('/', '-') || 'today'
const here = () => {
  if (!HASH) return window.location.pathname.replace(/\/+$/, '') || '/'
  const name = window.location.hash.slice(1)
  return !name || name === 'today' ? '/' : `/${name.replace('-', '/')}`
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

export function go(to: string) {
  const [path, hash] = to.split('#')
  if (to === here()) { window.scrollTo({ top: 0 }); return }
  const move = () => {
    if (path !== here()) { if (HASH) window.location.hash = hashFor(path); else window.history.pushState(null, '', to) }
    flushSync(emit)
    const target = hash ? document.getElementById(hash) : null
    if (target) target.scrollIntoView()
    else window.scrollTo(0, 0)
  }
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (document.startViewTransition && !still) document.startViewTransition(move)
  else move()
  document.getElementById('main')?.focus({ preventScroll: true })
}

type LinkProps = { to: string; className?: string; children: ReactNode; current?: boolean; style?: CSSProperties; side?: string; hold?: (el: HTMLAnchorElement | null) => void }

export function Link({ to, className, children, current, style, side, hold }: LinkProps) {
  const click = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    go(to)
  }
  return <a href={address(to)} ref={hold} className={className} style={style} data-side={side} onClick={click} aria-current={current ? 'page' : undefined}>{children}</a>
}
