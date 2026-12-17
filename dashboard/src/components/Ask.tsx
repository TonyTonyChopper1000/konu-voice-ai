import { ArrowUp, MessageCircleQuestion, Mic, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { resultName, type Call } from '../data/day'
import { STARTERS, type Answer, type Bar } from '../lib/ask'
import { askNow, clearDock, closeDock, openDock, useDock, type Said } from '../lib/dock'
import { onNow, useLines } from '../lib/live'
import { Link, usePath } from '../lib/router'
import { spoken } from '../lib/time'
import { LiveLines } from './Live'
import { Together } from './Together'
import { kindOf } from './ui'

// ---------------------------------------------------------------- speaking a question
type Heard = { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
type Listener = { lang: string; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: Heard) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null }
const Speech = import.meta.env.MODE === 'preview' ? undefined // a preview runs in a frame that has no microphone
  : ((window as unknown as Record<string, unknown>).SpeechRecognition ?? (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as (new () => Listener) | undefined

function useMic(onWords: (words: string, done: boolean) => void) {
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
    e.lang = 'en-IN'
    e.interimResults = true
    e.onresult = (r) => { const last = r.results[r.results.length - 1]; heard.current(Array.from(r.results, (x) => x[0].transcript).join(''), last.isFinal) }
    e.onend = () => setOn(false)
    e.onerror = (err) => { setOn(false); if (err.error !== 'aborted' && err.error !== 'no-speech') setProblem(err.error === 'not-allowed' ? 'The browser blocked the microphone. Allow it for this site, then try again.' : 'The microphone did not work. Type the question instead.') }
    setProblem('')
    setOn(true)
    e.start()
  }
  return { on, problem, toggle, can: Boolean(Speech) }
}

/** The question box. The line along its top is a phone line: still when idle, moving while it listens. */
export function AskBox({ autoFocus = false, name }: { autoFocus?: boolean; name: string }) {
  const [text, setText] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const mic = useMic((words, done) => { if (done) { setText(''); askNow(words) } else setText(words) })
  useEffect(() => { if (autoFocus) field.current?.focus({ preventScroll: true }) }, [autoFocus])
  const send = (e: FormEvent) => { e.preventDefault(); if (text.trim()) { askNow(text); setText('') } }
  return (
    <form className="ask-box" onSubmit={send} data-listening={mic.on}>
      <div className="ask-field">
        <label htmlFor={name} className="sr">Ask about the calls</label>
        <input id={name} ref={field} value={text} maxLength={300} autoComplete="off" enterKeyHint="send" onChange={(e) => setText(e.target.value)} placeholder={mic.on ? 'Listening' : 'Ask about the calls'} />
        {mic.can && <button type="button" className="ask-mic" aria-pressed={mic.on} aria-label={mic.on ? 'Stop listening' : 'Ask by voice'} onClick={mic.toggle}><Mic size={19} aria-hidden="true" /></button>}
        <button type="submit" className="ask-send" aria-label="Ask" disabled={!text.trim()}><ArrowUp size={20} strokeWidth={2.4} aria-hidden="true" /></button>
      </div>
      {mic.problem && <p className="ask-problem" role="alert">{mic.problem}</p>}
    </form>
  )
}

const Chips = ({ list }: { list: string[] }) => (
  <ul className="chips">{list.map((q) => <li key={q}><button type="button" onClick={() => askNow(q)}>{q}</button></li>)}</ul>
)

/** What sits under the headline on Today. */
export function AskHero() {
  const box = useRef<HTMLDivElement>(null)
  // on a phone the round Ask button waits until this box has scrolled away
  useEffect(() => {
    const app = box.current?.closest<HTMLElement>('.app')
    if (!app || !box.current) return
    const watch = new IntersectionObserver(([e]) => { app.dataset.asking = String(e.isIntersecting) })
    watch.observe(box.current)
    return () => { watch.disconnect(); delete app.dataset.asking }
  }, [])
  return <div className="ask-hero" ref={box}><AskBox name="ask-hero" /><Chips list={[STARTERS[0], STARTERS[1]]} /></div>
}

// ---------------------------------------------------------------- answers
function CallRows({ calls, by }: { calls: Call[]; by?: 'visit' | 'next' | 'length' | 'budget' }) {
  const [all, setAll] = useState(false)
  const shown = all ? calls : calls.slice(0, 6)
  const note = (c: Call) => (by === 'visit' && c.visit ? `${c.visit[0]}, ${c.visit[1]}` : by === 'length' ? spoken(c.seconds) : by === 'budget' ? c.budget : by === 'next' && c.next ? c.next : resultName(c.result))
  return (
    <>
      <ul className="ans-calls">
        {shown.map((c) => {
          const inside = <><i data-kind={kindOf(c.result)} /><span><b>{c.name}</b>{c.wants}</span><span>{note(c)}</span></>
          return <li key={c.name}>{c.talk ? <Link to={`/calls/${c.talk}`}>{inside}</Link> : <div>{inside}</div>}</li>
        })}
      </ul>
      {calls.length > shown.length && <button type="button" className="ans-all" onClick={() => setAll(true)}>Show all {calls.length}</button>}
    </>
  )
}

function Bars({ bars }: { bars: Bar[] }) {
  const most = Math.max(1, ...bars.map((b) => b.n))
  return (
    <ul className="ans-bars">
      {bars.map((b) => <li key={b.name}><span>{b.name}</span><i style={{ width: `${(b.n / most) * 100}%` }} data-none={!b.n || b.name === 'No answer'} data-visit={b.name === 'Visit booked'} /><b>{b.n}{b.note && <small> {b.note}</small>}</b></li>)}
    </ul>
  )
}

function Reply({ answer }: { answer: Answer }) {
  return (
    <div className="reply" data-unsure={Boolean(answer.unsure)}>
      {answer.figure && <p className="figure">{answer.figure}</p>}
      <p className="reply-text">{answer.text}</p>
      {answer.show && (
        <div className="reply-show">
          {answer.show.kind === 'calls' && <CallRows calls={answer.show.calls} by={answer.show.by} />}
          {answer.show.kind === 'bars' && <Bars bars={answer.show.bars} />}
          {answer.show.kind === 'lines' && <LiveLines brief />}
          {answer.show.kind === 'together' && <Together />}
        </div>
      )}
    </div>
  )
}

export function AskDock() {
  const { open, said } = useDock()
  const on = onNow(useLines()).length
  const list = useRef<HTMLDivElement>(null)
  const last: Said | undefined = said[said.length - 1]
  const done = Boolean(last?.answer)

  // where the dock lies on top of the page, following a link has to uncover it
  const path = usePath()
  const was = useRef(path)
  useEffect(() => {
    if (was.current !== path && window.matchMedia('(max-width: 1180px)').matches) closeDock()
    was.current = path
  }, [path])
  useEffect(() => {
    const el = list.current
    const turn = el?.querySelector<HTMLElement>('.turn:last-of-type')
    if (el && turn) el.scrollTo({ top: turn.offsetTop - 12, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [last?.id, done])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeDock() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open])

  return (
    <aside className="dock" data-open={open} aria-label="Ask" inert={!open}>
      <div className="dock-in">
        <header>
          <h2>Ask</h2>
          {said.length > 0 && <button type="button" className="dock-clear" onClick={clearDock}>Clear</button>}
          <button type="button" className="dock-close" aria-label="Close" onClick={closeDock}><X size={20} aria-hidden="true" /></button>
        </header>
        <div className="dock-list" ref={list} aria-live="polite">
          {said.length === 0 && (
            <div className="dock-empty">
              <p>Ask in your own words. The answer is counted from this dashboard, and the calls it is about light up on the page.</p>
              <p>{on === 1 ? '1 call is' : `${on} calls are`} on right now.</p>
            </div>
          )}
          {said.map((s) => (
            <section className="turn" key={s.id}>
              <h3>{s.question}</h3>
              {s.answer ? <Reply answer={s.answer} /> : <p className="thinking">Looking</p>}
              {s === last && s.answer && s.answer.more.length > 0 && <Chips list={s.answer.more} />}
            </section>
          ))}
          {said.length === 0 && <Chips list={STARTERS} />}
        </div>
        <AskBox key={String(open)} name="ask-dock" autoFocus={open && window.matchMedia('(hover: hover)').matches} />
      </div>
    </aside>
  )
}

export function AskButton({ className }: { className: string }) {
  const { open } = useDock()
  return <button type="button" className={className} aria-expanded={open} onClick={open ? closeDock : openDock}><MessageCircleQuestion size={19} strokeWidth={2} aria-hidden="true" /><span>Ask</span></button>
}
