import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
const KEY = 'konu-theme'
const listeners = new Set<() => void>()

const stored = (): Theme | null => { try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : null } catch { return null } }
const system = (): Theme => (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
export const currentTheme = (): Theme => (document.documentElement.dataset.theme as Theme) || stored() || system()

export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t
  try { localStorage.setItem(KEY, t) } catch { /* private mode */ }
  listeners.forEach((l) => l())
}
export const toggleTheme = () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark')
export const useTheme = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, currentTheme)
