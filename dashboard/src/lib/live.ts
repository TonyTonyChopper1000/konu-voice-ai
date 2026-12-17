import { useSyncExternalStore } from 'react'
import { NOW } from '../data/day'

// The lines as they would look in the middle of a working day. Made up, like the rest of the sample,
// but every part of the page (and the ask box) reads this one clock, so they always agree.
export type Live = { line: number; state: 'talking' | 'ringing' | 'free' | 'kept'; seconds: number; name?: string; wants?: string; agent?: string; about?: string }

type Booked = [name: string, wants: string, agent: string, seconds: number, about: string]
const QUEUE: Booked[][] = [
  [
    ['Sai Kumar', '3 BHK flat, Kokapet', 'Preeti', 146, 'Asking about the loan'],
    ['Madhavi', 'Plot, Shadnagar', 'Preeti', 118, 'Choosing a visit time'],
    ['Tarun', '2 BHK flat, Miyapur', 'Rohit', 97, 'Talking about the budget'],
  ],
  [
    ['Zoya', '2 BHK flat, Miyapur', 'Rohit', 121, 'Choosing a visit time'],
    ['Phani', 'Villa, Tellapur', 'Preeti', 134, 'Asking what is included'],
    ['Geetha', '3 BHK flat, Kokapet', 'Rohit', 88, 'Asking for the brochure'],
  ],
  [
    ['Manoj', 'Villa, Tellapur', 'Rohit', 109, 'Talking about the budget'],
    ['Aruna', 'Plot, Shadnagar', 'Preeti', 126, 'Asking about approvals'],
    ['Nikhil', '3 BHK flat, Kokapet', 'Preeti', 101, 'Asking about the parking'],
  ],
]
const EARLIER = [72, 31, 12] // seconds already gone on each line when the page opens
const RINGS = 6
const PAUSE = 5

export function linesAt(elapsed: number): Live[] {
  const busy = QUEUE.map((queue, i): Live => {
    const line = i + 1
    const round = queue.reduce((n, c) => n + c[3] + RINGS + PAUSE, 0)
    let t = (elapsed + EARLIER[i] + RINGS) % round
    for (const [name, wants, agent, seconds, about] of queue) {
      if (t < RINGS) return { line, state: 'ringing', seconds: t, name, wants, agent }
      if (t < RINGS + seconds) return { line, state: 'talking', seconds: t - RINGS, name, wants, agent, about }
      if (t < RINGS + seconds + PAUSE) return { line, state: 'free', seconds: 0 }
      t -= RINGS + seconds + PAUSE
    }
    return { line, state: 'free', seconds: 0 }
  })
  return [...busy, { line: 4, state: 'kept', seconds: 0 }]
}

const opened = Date.now()
let lines = linesAt(0)
let timer = 0
const listeners = new Set<() => void>()
const tick = () => { lines = linesAt(Math.floor((Date.now() - opened) / 1000)); listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => {
  if (!listeners.size) { tick(); timer = window.setInterval(tick, 1000) }
  listeners.add(l)
  return () => { listeners.delete(l); if (!listeners.size) clearInterval(timer) }
}

export const linesNow = () => lines
export const useLines = () => useSyncExternalStore(subscribe, linesNow)
export const onNow = (all: Live[]) => all.filter((l) => l.state === 'talking')
/** The sample clock, which keeps running while the page is open. */
export const clockNow = () => NOW + (Date.now() - opened) / 3_600_000
