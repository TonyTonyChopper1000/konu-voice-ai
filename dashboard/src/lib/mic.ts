// Speaking instead of typing, with the browser's own speech recognition.
import { useEffect, useRef, useState } from 'react'

type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
type Listener = { lang: string; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: Heard) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null }
const Speech = import.meta.env.MODE === 'preview' || typeof window === 'undefined' ? undefined // a preview runs in a frame that has no microphone
  : ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => Listener) | undefined

/** Browser speech-to-text. `can` is false where the browser has none (Firefox, previews). */
export function useMic(onWords: (words: string, done: boolean) => void, lang = 'en-IN') {
  const [on, setOn] = useState(false)
  const [problem, setProblem] = useState('')
  const ear = useRef<Listener | null>(null)
  const heard = useRef(onWords)
  heard.current = onWords
  useEffect(() => () => ear.current?.abort(), [])
  const toggle = () => {
    if (!Speech) return
    if (on) { ear.current?.stop(); return }
    const e = new Speech()
    ear.current = e
    e.lang = lang
    e.interimResults = true
    e.onresult = (r) => { const last = r.results[r.results.length - 1]; heard.current(Array.from(r.results, (x) => x[0].transcript).join(''), last.isFinal) }
    e.onend = () => setOn(false)
    e.onerror = (err) => { setOn(false); if (err.error !== 'aborted' && err.error !== 'no-speech') setProblem(err.error === 'not-allowed' ? 'The browser blocked the microphone. Allow it for this site, then try again.' : 'The microphone did not work. Type instead.') }
    setProblem('')
    setOn(true)
    e.start()
  }
  return { on, problem, toggle, can: Boolean(Speech) }
}

