// How much the console moves. "system" follows the device: a device set to reduce motion gets the gentle
// mode (slower, smaller, no bursts), not a frozen screen. "off" stops animation entirely.
// The level is written to <html data-motion="full|reduced|off">; CSS and the canvases read it.
import { useSyncExternalStore } from 'react'

export type MotionPref = 'system' | 'full' | 'reduced' | 'off'
export type MotionLevel = 'full' | 'reduced' | 'off'

const KEY = 'konu-motion'
const listeners = new Set<() => void>()
const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null

export function motionPref(): MotionPref {
  try { const v = localStorage.getItem(KEY); return v === 'full' || v === 'reduced' || v === 'off' ? v : 'system' } catch { return 'system' }
}

export function motionLevel(): MotionLevel {
  const p = motionPref()
  if (p !== 'system') return p
  return query?.matches ? 'reduced' : 'full'
}

function apply() {
  if (typeof document !== 'undefined') document.documentElement.dataset.motion = motionLevel()
  for (const l of listeners) l()
}

export function setMotionPref(p: MotionPref) {
  try { if (p === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, p) } catch { /* private mode */ }
  apply()
}

/** Call once at start-up. */
export function initMotion() {
  apply()
  query?.addEventListener('change', apply)
}

const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l) }
export const useMotionLevel = () => useSyncExternalStore(subscribe, motionLevel, () => 'full' as MotionLevel)
export const useMotionPref = () => useSyncExternalStore(subscribe, motionPref, () => 'system' as MotionPref)

/** Speed and size for canvas animations at each level. */
export const CANVAS: Record<MotionLevel, { speed: number; amplitude: number; bursts: boolean; still: boolean }> = {
  full: { speed: 1, amplitude: 1, bursts: true, still: false },
  reduced: { speed: 0.25, amplitude: 0.6, bursts: false, still: false },
  off: { speed: 0, amplitude: 0.6, bursts: false, still: true },
}
