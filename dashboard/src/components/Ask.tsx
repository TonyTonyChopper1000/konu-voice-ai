import { ArrowUp, MessageCircleQuestion, Mic, X } from 'lucide-react'
import { motionLevel } from '../lib/motionPref'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { STARTERS, type Answer } from '../lib/ask'
import { askNow, clearDock, closeDock, openDock, useDock, type Said } from '../lib/dock'
import { useMic } from '../lib/mic'
import { Link, usePath } from '../lib/router'

/** The question box. Pressing / anywhere puts the cursor in the one in the top bar. */
export function AskBox({ name, slash = false }: { name: string; slash?: boolean }) {
  const [text, setText] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const mic = useMic((words, done) => { if (done) { setText(''); askNow(words) } else setText(words) })
  useEffect(() => {
    if (!slash) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, textarea')) return
      e.preventDefault()
      field.current?.focus()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [slash])
  const send = (e: FormEvent) => { e.preventDefault(); if (text.trim()) { askNow(text); setText('') } }
  return (
    <form className="ask-box" onSubmit={send} data-listening={mic.on}>
      <div className="ask-field">
        <label htmlFor={name} className="sr">Ask about the calls</label>
        <input id={name} ref={field} value={text} maxLength={300} autoComplete="off" enterKeyHint="send" onChange={(e) => setText(e.target.value)} placeholder={mic.on ? 'Listening' : 'Ask about the calls'} />
        <button type="button" className="ask-mic" aria-pressed={mic.on} aria-label={mic.on ? 'Stop listening' : 'Ask by voice'} title={mic.can ? undefined : 'Voice input needs Chrome or Edge'} disabled={!mic.can} onClick={mic.toggle}><Mic size={19} aria-hidden="true" /></button>
        <button type="submit" className="ask-send" aria-label="Ask" disabled={!text.trim()}><ArrowUp size={20} strokeWidth={2.4} aria-hidden="true" /></button>
      </div>
      {mic.problem && <p className="ask-problem" role="alert">{mic.problem}</p>}
    </form>
  )
}

const Chips = ({ list }: { list: string[] }) => (
  <ul className="chips">{list.map((q) => <li key={q}><button type="button" onClick={() => askNow(q)}>{q}</button></li>)}</ul>
)

function Reply({ answer }: { answer: Answer }) {
  return (
    <div className="reply" data-unsure={Boolean(answer.unsure)}>
      {answer.figure && <p className="figure">{answer.figure}</p>}
      <p className="reply-text">{answer.text}</p>
      {answer.to && <Link to={answer.to} className="link small">{answer.link ?? 'Open'}</Link>}
    </div>
  )
}

export function AskDock() {
  const { open, said } = useDock()
  const list = useRef<HTMLDivElement>(null)
  const last: Said | undefined = said[said.length - 1]
  const done = Boolean(last?.answer)

  // where the panel lies on top of the page, following a link has to uncover it
  const path = usePath()
  const was = useRef(path)
  useEffect(() => {
    if (was.current !== path && window.matchMedia('(max-width: 1100px)').matches) closeDock()
    was.current = path
  }, [path])
  useEffect(() => {
    const el = list.current
    const turn = el?.querySelector<HTMLElement>('.turn:last-of-type')
    if (el && turn) el.scrollTo({ top: turn.offsetTop - 12, behavior: motionLevel() === 'full' ? 'smooth' : 'auto' })
  }, [last?.id, done])
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeDock() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open])

  return (
    <>
    <div className="dock-scrim" data-open={open} onClick={closeDock} aria-hidden="true" />
    <aside className="dock" data-open={open} aria-label="Ask KONU" inert={!open} role="dialog" aria-modal={open}>
      <header>
        <h2>Ask KONU</h2>
        {said.length > 0 && <button type="button" className="quiet" onClick={clearDock}>Clear</button>}
        <button type="button" className="dock-close" aria-label="Close" onClick={closeDock}><X size={19} aria-hidden="true" /></button>
      </header>
      <div className="dock-list" ref={list} aria-live="polite">
        {said.length === 0 && (
          <div className="dock-empty">
            <p>Ask in your own words, in English, Telugu or Hindi. Everyday questions are counted from today's live numbers; anything else is answered by the KONU assistant from the same numbers.</p>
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
      <AskBox name="ask-dock" />
    </aside>
    </>
  )
}

export function AskButton({ className }: { className: string }) {
  const { open } = useDock()
  return <button type="button" className={className} aria-expanded={open} aria-label="Ask KONU" onClick={open ? closeDock : openDock}><MessageCircleQuestion size={19} strokeWidth={2} aria-hidden="true" /><span>Ask</span></button>
}
