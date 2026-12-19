import { Check, Copy, MessageCircle, PhoneCall, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { conversation, intent, moodOf, resultName, type Call } from '../data/day'
import { Link } from '../lib/router'
import { clock, spoken } from '../lib/time'
import { ResultMark, ScoreMark } from './ui'

const NOTE = (id: string) => `konu-note-${id}`
const read = (id: string) => { try { return localStorage.getItem(NOTE(id)) ?? '' } catch { return '' } }

const whatsapp = (c: Call) =>
  `Hi ${c.name}, this is Team KONU. Thank you for speaking with ${c.agent} about the ${c.wants}. ` +
  (c.visit ? `Your site visit is booked for ${c.visit[0]} at ${c.visit[1].replace('\u00a0', ' ')}. We will share the location shortly.` : 'Would you like to fix a time to see the site? Reply with a day that suits you.')

/** Everything we know about one lead, in a panel over the page. */
export function LeadDrawer({ call, onClose }: { call: Call; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  const [note, setNote] = useState(() => read(call.id))
  const [copied, setCopied] = useState<string | null>(null)
  const talk = call.talk ? conversation(call.talk) : undefined
  const score = intent(call)

  useEffect(() => { close.current?.focus() }, [call.id])
  useEffect(() => { setNote(read(call.id)) }, [call.id])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const save = (v: string) => { setNote(v); try { localStorage.setItem(NOTE(call.id), v) } catch { /* private mode */ } }
  const copy = async (what: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(null), 1600) } catch { setCopied('fail') }
  }
  const details = [
    `${call.name} — ${call.wants}`, `Score: ${call.score ?? '—'} (${score}/100)`, `Budget: ${call.budget ?? '—'}`,
    `Result: ${resultName(call.result)}`, `Next: ${call.next ?? '—'}`, note && `Note: ${note}`,
  ].filter(Boolean).join('\n')

  const facts: [string, string | undefined][] = [
    ['Budget', call.budget], ['Looking for', call.wants], ['AI voice', call.agent], ['Language', talk?.language ?? call.lang],
    ['Mood', moodOf(call)], ['Held back by', call.held ?? (call.result === 'visit' ? 'Nothing, visit booked' : undefined)],
    ['Talked for', call.seconds ? spoken(call.seconds) : undefined], ['Called at', clock(call.at)],
  ]

  return (
    <div className="drawer-wrap" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title" onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <h2 id="drawer-title">{call.name}</h2>
            <p>{call.wants}</p>
          </div>
          <button ref={close} type="button" className="drawer-x" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>

        <div className="drawer-body">
          <div className="intent">
            <div><p>Chance of a visit</p><p className="intent-n">{score}<small>/100</small></p></div>
            <span className="intent-bar" aria-hidden="true"><i style={{ width: `${score}%` }} /></span>
            <p className="marks">{call.score && <ScoreMark score={call.score} />}<ResultMark result={call.result} /></p>
          </div>

          <dl className="facts drawer-facts">{facts.filter((f) => f[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>

          <div className="drawer-next"><b>Next step</b><p>{call.next ?? 'Nothing planned'}</p></div>

          <section>
            <h3>History</h3>
            <ol className="timeline">
              <li><b>{clock(call.at)}</b> {call.agent} called {call.name}.</li>
              <li><b>{call.seconds ? spoken(call.seconds) : 'Ringing'}</b> {resultName(call.result)}{call.held ? `. Held back by ${call.held.toLowerCase()}` : ''}.</li>
              {talk && <li><b>Summary</b> {talk.summary.summary}</li>}
              {call.visit && <li><b>{call.visit[0]}</b> Site visit at {call.visit[1]}.</li>}
              {call.next && !call.visit && <li><b>Next</b> {call.next}.</li>}
            </ol>
          </section>

          <section>
            <h3>Do next</h3>
            <div className="drawer-actions">
              <Link to={`/conversations/${call.id}`} className="button"><PhoneCall size={15} aria-hidden="true" />{talk ? 'Open call and recording' : 'Open call'}</Link>
              <button type="button" className="ghost" onClick={() => copy('wa', whatsapp(call))}>{copied === 'wa' ? <Check size={15} /> : <MessageCircle size={15} />}{copied === 'wa' ? 'Copied' : 'Copy WhatsApp message'}</button>
              <button type="button" className="ghost" onClick={() => copy('lead', details)}>{copied === 'lead' ? <Check size={15} /> : <Copy size={15} />}{copied === 'lead' ? 'Copied' : 'Copy lead details'}</button>
            </div>
            {copied === 'fail' && <p className="hint">This browser did not allow copying.</p>}
          </section>

          <section>
            <h3><label htmlFor="lead-note">Your note</label></h3>
            <textarea id="lead-note" value={note} onChange={(e) => save(e.target.value)} placeholder="Anything the sales team should know" rows={3} />
            <p className="hint">Saved in this browser only.</p>
          </section>
        </div>
      </aside>
    </div>
  )
}
