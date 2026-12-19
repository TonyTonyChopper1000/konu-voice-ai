// Test call: rings your own phone with the agent's working copy, and follows the call live.
import { Check, Loader2, Phone, PhoneOff, X } from 'lucide-react'
import { useState } from 'react'
import { updateAgent, useAgentRefresh, type AgentFull } from '../lib/agents'
import { dispatch, useLiveCall } from '../lib/calls'
import { duration } from '../lib/format'
import { showPhone, toE164 } from '../lib/phone'
import { Drawer, Field } from './ui'

const STEPS = [
  { id: 'queued', name: 'Sent to the calling engine' },
  { id: 'ringing', name: 'Ringing' },
  { id: 'in_progress', name: 'Talking' },
  { id: 'completed', name: 'Ended' },
] as const
const ENDED_BADLY: Record<string, string> = { no_answer: 'Not answered', busy: 'Busy', failed: 'Failed', canceled: 'Cancelled' }

export function TestCall({ agent, onClose }: { agent: Pick<AgentFull, 'id' | 'name' | 'config'>; onClose: () => void }) {
  const refresh = useAgentRefresh()
  const [phone, setPhone] = useState(agent.config?.test_phone ?? '')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [callId, setCallId] = useState<string | null>(null)
  const call = useLiveCall(callId)
  const c = call.data

  const start = async () => {
    const e164 = toE164(phone)
    if (!e164) { setError('Enter your mobile number, e.g. 98xxxxxxxx.'); return }
    setSending(true); setError('')
    if (e164 !== agent.config?.test_phone) void updateAgent(agent.id, { config: { ...agent.config, test_phone: e164 } }).then(() => refresh(agent.id))
    const r = await dispatch('test_call', { agent_id: agent.id, phone: e164 })
    setSending(false)
    if (!r.ok || !r.call_id) { setError(r.error ?? 'The call could not be started.'); return }
    setCallId(r.call_id)
  }

  const reached = c ? Math.max(0, STEPS.findIndex((s) => s.id === c.status)) : -1
  const bad = c && ENDED_BADLY[c.status]

  return (
    <Drawer title={`Test call: ${agent.name}`} onClose={onClose}>
      <p className="muted small">Rings your phone with the agent's current draft, not the published version. Test calls are marked as tests and never count in the numbers. They still use one of the 4 lines.</p>
      {!callId ? (
        <form className="stack gap" onSubmit={(e) => { e.preventDefault(); void start() }}>
          <Field label="Your phone">{(id) => <input id={id} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98xxxxxxxx" />}</Field>
          {error && <p className="notice-line bad" role="alert"><X size={15} aria-hidden="true" /> {error}</p>}
          <button type="submit" className="btn btn-primary" disabled={sending}>
            {sending ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Phone size={16} aria-hidden="true" />}{sending ? 'Calling…' : 'Call me'}
          </button>
        </form>
      ) : (
        <section aria-live="polite" className="stack gap">
          <p>Calling <b>{showPhone(c?.to_e164 ?? toE164(phone))}</b>{c?.line_id ? ` on line ${c.line_id}` : ''}.</p>
          <ol className="call-steps">
            {STEPS.map((s, i) => (
              <li key={s.id} data-done={(!bad && i < reached) || (c?.status === 'completed' && i <= reached) || undefined} data-now={!bad && i === reached && c?.status !== 'completed' ? true : undefined}>
                <span aria-hidden="true">{(!bad && i < reached) || (c?.status === 'completed') ? <Check size={14} /> : i + 1}</span>{s.name}
              </li>
            ))}
          </ol>
          {bad && <p className="notice-line bad"><PhoneOff size={15} aria-hidden="true" /> {bad}{c?.end_reason ? `: ${c.end_reason}` : ''}</p>}
          {c?.status === 'completed' && <p className="notice-line good"><Check size={15} aria-hidden="true" /> Finished{c.duration_s != null ? ` after ${duration(c.duration_s)}` : ''}{c.outcome ? ` · ${c.outcome.replace(/_/g, ' ')}` : ''}</p>}
          {c?.summary && <><h3>Summary</h3><p>{c.summary}</p></>}
          {c && Object.keys(c.extracted ?? {}).length > 0 && (
            <dl className="kv">{Object.entries(c.extracted).map(([k, v]) => <div key={k}><dt>{k.replace(/_/g, ' ')}</dt><dd>{String(v)}</dd></div>)}</dl>
          )}
          {c && !bad && c.status !== 'completed' && <p className="muted small">The steps update as the call goes on.</p>}
          <div className="row">
            <button type="button" className="btn" onClick={() => { setCallId(null); setError('') }}>Call again</button>
            <button type="button" className="btn" onClick={onClose}>Close</button>
          </div>
        </section>
      )}
    </Drawer>
  )
}
