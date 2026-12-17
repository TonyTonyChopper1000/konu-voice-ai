import { useSyncExternalStore } from 'react'

// One switch for everything that moves by itself: the clouds, the signals and the live lines.
let paused = false
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const setPaused = (p: boolean) => { paused = p; listeners.forEach((l) => l()) }
export const usePaused = () => useSyncExternalStore(subscribe, () => paused)

export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
