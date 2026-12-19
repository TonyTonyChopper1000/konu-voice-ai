import { useSyncExternalStore } from 'react'
import { ask, type Answer } from './ask'
import type { Home } from './reports'
import { accessToken, supabase } from './supabase'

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
    const { text } = (await res.json()) as { text: string }
    helper = 'ready'
    return { text, more: [] }
  } catch { return null }
}

async function homeNow(): Promise<Home | null> {
  const { data, error } = await supabase.rpc('home_now')
  return error ? null : (data as Home)
}

export function askNow(question: string) {
  const q = question.trim().slice(0, 300)
  if (!q) return
  const id = ++count
  const finish = (a: Answer) => set({ said: state.said.map((s) => (s.id === id ? { ...s, answer: a } : s)) })
  set({ open: true, said: [...state.said, { id, question: q, answer: null }] })
  void homeNow().then(async (home) => {
    const answer = ask(q, home)
    finish(answer.unsure && helper !== 'off' ? (await askClaude(q)) ?? answer : answer)
  })
}

export const openDock = () => set({ open: true })
/** The calls an answer marked stay marked after the panel closes, so they can be seen on a phone too. */
export const closeDock = () => set({ open: false })
export const clearDock = () => set({ said: [] })
export const useDock = () => useSyncExternalStore(subscribe, () => state)
