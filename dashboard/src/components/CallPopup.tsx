import { ArrowUp, Bot, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { conversation, resultName, type Call } from '../data/day'
import { clock, spoken } from '../lib/time'
import { CallDetail } from './CallDetail'

type Msg = { who: 'me' | 'ai'; text: string }
const STARTERS = ['Summarise this call', 'What is their budget?', 'Why this score?', 'What is the next step?', 'Draft a WhatsApp message']

/** Answers about one call, from what the call already holds. */
function answer(call: Call, q: string): string {
  const s = call.talk ? conversation(call.talk)?.summary : undefined
  const has = (...w: string[]) => w.some((x) => q.toLowerCase().includes(x))
  if (call.result === 'none' && !has('whatsapp', 'message')) return `${call.name} did not pick up at ${clock(call.at)}. ${call.agent} will try again later.`
  if (has('whatsapp', 'message', 'draft', 'sms'))
    return `Hi ${call.name}, this is Team KONU. Thank you for speaking with ${call.agent} about the ${call.wants}. ` +
      (call.visit ? `Your site visit is booked for ${call.visit[0]} at ${call.visit[1].replace('\u00a0', ' ')}. We will share the location shortly.` : 'Would you like to fix a time to see the site? Reply with a day that suits you.')
  if (has('budget', 'price', 'afford', 'lakh', 'crore')) return s?.budget || call.budget ? `Budget: ${s?.budget ?? call.budget}.` : 'They did not say a budget on this call.'
  if (has('why', 'score', 'hot', 'warm', 'cold')) return s ? `${s.score}, because: ${s.why.join('; ')}.` : `Scored ${call.score ?? 'not yet'}. Result: ${resultName(call.result)}.`
  if (has('next', 'follow', 'call back', 'callback', 'todo')) return s?.next_step ?? call.next ?? 'Nothing is planned yet.'
  if (has('visit', 'site', 'come')) return call.visit ? `Site visit booked: ${call.visit[0]}, ${call.visit[1]}.` : 'No site visit is booked yet.'
  if (has('loan', 'bank', 'emi')) return s?.loan ?? 'Loan did not come up on this call.'
  if (has('when', 'timing', 'move', 'possession')) return s?.timing ?? 'They did not say when they want to buy.'
  if (has('promise', 'committed', 'konu will')) return s?.promised ?? 'KONU did not promise anything specific.'
  if (has('long', 'length', 'duration', 'minutes')) return `${call.agent} talked with ${call.name} for ${spoken(call.seconds)}.`
  if (has('held', 'stop', 'objection', 'concern', 'worry')) return call.held ? `What held them back: ${call.held}.` : 'No clear objection came up.'
  if (has('summar', 'what happened', 'overview', 'tell me')) return s?.summary ?? `${call.name} is looking for a ${call.wants}. ${resultName(call.result)}. ${call.next ?? ''}`.trim()
  return `I can answer about this call's budget, score, next step, site visit, loan, timing or objections, or draft a WhatsApp message. ${s?.summary ?? ''}`.trim()
}

function CallChat({ call }: { call: Call }) {
  const [msgs, setMsgs] = useState<Msg[]>([{ who: 'ai', text: `Ask me anything about the call with ${call.name}.` }])
  const [text, setText] = useState('')
  const end = useRef<HTMLOListElement>(null)
  useEffect(() => { end.current?.lastElementChild?.scrollIntoView({ block: 'end' }) }, [msgs])
  const ask = (q: string) => { if (q.trim()) setMsgs((m) => [...m, { who: 'me', text: q }, { who: 'ai', text: answer(call, q) }]); setText('') }
  const send = (e: FormEvent) => { e.preventDefault(); ask(text) }
  return (
    <aside className="cp-chat" aria-label={`Ask about ${call.name}`}>
      <header><Bot size={18} aria-hidden="true" /><b>KONU AI</b><small>Ask about this call</small></header>
      <ol ref={end} className="cp-msgs" aria-live="polite">
        {msgs.map((m, i) => <li key={i} data-who={m.who}>{m.text}</li>)}
      </ol>
      <ul className="chips cp-chips">{STARTERS.map((q) => <li key={q}><button type="button" onClick={() => ask(q)}>{q}</button></li>)}</ul>
      <form className="cp-ask" onSubmit={send}>
        <label htmlFor="cp-q" className="sr">Ask about this call</label>
        <input id="cp-q" value={text} maxLength={300} autoComplete="off" onChange={(e) => setText(e.target.value)} placeholder="Ask about this call" />
        <button type="submit" aria-label="Ask" disabled={!text.trim()}><ArrowUp size={18} strokeWidth={2.4} aria-hidden="true" /></button>
      </form>
    </aside>
  )
}

/** One call as a full popup over the list: the call on the left, the AI chat on the right. */
export function CallPopup({ call, onClose }: { call: Call; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => { close.current?.focus() }, [call.id])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = '' }
  }, [onClose])
  return (
    <div className="cp-wrap" onClick={onClose}>
      <div className="cp" role="dialog" aria-modal="true" aria-label={`Call with ${call.name}`} onClick={(e) => e.stopPropagation()}>
        <button ref={close} type="button" className="cp-x" onClick={onClose} aria-label="Close"><X size={20} /></button>
        <div className="cp-main"><CallDetail key={call.id} call={call} /></div>
        <CallChat key={call.id} call={call} />
      </div>
    </div>
  )
}
