import { useSyncExternalStore } from 'react'
import { conversation } from '../data/day'

// One player for the whole site: a call started on one page keeps going on the next.
type State = { id: string | null; playing: boolean; time: number; failed: boolean }
let state: State = { id: null, playing: false, time: 0, failed: false }
const listeners = new Set<() => void>()
const set = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

let sound: HTMLAudioElement | null = null
let frame = 0
const follow = () => {
  cancelAnimationFrame(frame)
  if (!sound || sound.paused) return
  set({ time: sound.currentTime })
  frame = requestAnimationFrame(follow)
}

function open(id: string): HTMLAudioElement {
  if (!sound) {
    sound = new Audio()
    sound.addEventListener('play', () => { set({ playing: true }); follow() })
    sound.addEventListener('pause', () => set({ playing: false }))
    sound.addEventListener('ended', () => { sound!.currentTime = 0; set({ playing: false, time: 0 }) })
    sound.addEventListener('error', () => set({ playing: false, failed: true }))
  }
  if (state.id !== id) {
    sound.pause()
    sound.src = conversation(id)!.src
    set({ id, time: 0, failed: false })
  }
  return sound
}

const start = (el: HTMLAudioElement) => void el.play().catch((e: DOMException) => { if (e.name !== 'AbortError') set({ playing: false, failed: true }) })

export function toggle(id: string) {
  const el = open(id)
  if (el.paused) start(el)
  else el.pause()
}

export function seek(id: string, time: number, play = false) {
  const el = open(id)
  el.currentTime = time
  set({ time })
  if (play) start(el)
}

const idle: State = { id: null, playing: false, time: 0, failed: false }
/** What this call is doing in the player. Calls that are not loaded stay at the start. */
export const usePlayer = (id: string): State => useSyncExternalStore(subscribe, () => (state.id === id ? state : idle))
