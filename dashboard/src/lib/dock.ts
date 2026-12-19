import { useSyncExternalStore } from 'react'
import { ask, type Answer } from './ask'
import { focusOn } from './focus'
import { linesNow } from './live'
import { accessToken } from './supabase'

export type Said = { id: number; question: string; answer: Answer | null }
type State = { open: boolean; said: Said[] }
let state: State = { open: false, said: [] }
const listeners = new Set<() => void>()
const set = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

let count = 0
let helper: 'unknown' | 'ready' | 'off' = 'unknown'

/** Questions the counting cannot place go to Claude, if the site owner has switched that on. */
async function askClaude(question: string): Promise<Answer | null> {
  if (helper === 'off') return null
  try {
    const token = await accessToken()
    if (!token) return null
    const res = await fetch('/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ question }) })
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) { if (res.status !== 429 && res.status !== 401) helper = 'off'; return null }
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
  set({ open: true, said: [...state.said, { id, question: q, answer: null }] })
  if (answer.unsure && helper !== 'off') void askClaude(q).then((a) => finish(a ?? answer))
  else setTimeout(() => finish(answer), 60)
}

export const openDock = () => set({ open: true })
/** The calls an answer marked stay marked after the panel closes, so they can be seen on a phone too. */
export const closeDock = () => set({ open: false })
export const clearDock = () => { set({ said: [] }); focusOn(null) }
export const useDock = () => useSyncExternalStore(subscribe, () => state)
