import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { ask, type Answer } from './ask'
import { focusOn } from './focus'
import { linesNow } from './live'
import { still } from './motion'

export type Said = { id: number; question: string; answer: Answer | null }
type State = { open: boolean; said: Said[] }
let state: State = { open: false, said: [] }
const listeners = new Set<() => void>()
const set = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** The page makes room for the dock, so opening it is one smooth change of the whole page. */
const swing = (change: () => void) => {
  if (document.startViewTransition && !still()) document.startViewTransition(() => flushSync(change))
  else change()
}

let count = 0
let helper: 'unknown' | 'ready' | 'off' = 'unknown'

/** Questions the counting cannot place go to Claude, if the site owner has switched that on. */
async function askClaude(question: string): Promise<Answer | null> {
  if (helper === 'off') return null
  try {
    const res = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question }) })
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) { if (res.status !== 429) helper = 'off'; return null }
    const { text, names } = (await res.json()) as { text: string; names: string[] }
    helper = 'ready'
    return { text, focus: names, more: [] }
  } catch { return null }
}

export function askNow(question: string) {
  const q = question.trim().slice(0, 300)
  if (!q) return
  const id = ++count
  const answer = ask(q, linesNow())
  const finish = (a: Answer) => {
    set({ said: state.said.map((s) => (s.id === id ? { ...s, answer: a } : s)) })
    if (id === count) focusOn(a.focus ?? null)
  }
  set({ said: [...state.said, { id, question: q, answer: null }] }) // first, so an answer never arrives before its question
  if (!state.open) swing(() => set({ open: true }))
  if (answer.unsure && helper !== 'off') void askClaude(q).then((a) => finish(a ?? answer))
  else setTimeout(() => finish(answer), 60)
}

export const openDock = () => swing(() => set({ open: true }))
/** The calls an answer lit up stay lit after the dock closes, so they can be seen on a phone too. */
export const closeDock = () => swing(() => set({ open: false }))
export const clearDock = () => { set({ said: [] }); focusOn(null) }
export const useDock = () => useSyncExternalStore(subscribe, () => state)
