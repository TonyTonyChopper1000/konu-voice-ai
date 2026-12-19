// The working tabs of an agent: job, script, training, actions, outcomes, voice.
import { ArrowDown, ArrowUp, Camera, Lightbulb, MessageSquare, Mic, Plus, Sparkles, Trash2, Volume2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Field, SaveBar, Switch, TagInput, useAction, useDraft, useToast } from '../../app/ui'
import { agentAi, imageForClaude } from '../../lib/agentAi'
import {
  addKnowledge, deleteKnowledge, saveFields, updateAgent, updateKnowledge, updateScript, useAgentRefresh, useDefaultFields, useGlobalRules, useNumbers, useOutcomes,
  type AgentDetail, type KnowledgeItem,
} from '../../lib/agents'
import { showPhone } from '../../lib/phone'
import { Link } from '../../lib/router'
import { ago } from '../../lib/format'
import { useMic } from '../../lib/mic'
import { variablesOf } from '../../lib/templates'
import { PROVIDERS, speakPreview, VOICES } from '../../lib/voices'
import { LANGUAGE_NAME, type CaptureField, type FieldType, type Step } from '../../../supabase/functions/_shared/compile'

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SOURCES = [{ id: 'meta', name: 'Meta lead ads' }, { id: 'google', name: 'Google ads' }, { id: 'website', name: 'Website forms' }, { id: 'portal', name: 'Property portals' }, { id: 'manual', name: 'Added by hand' }]
const newId = () => Math.random().toString(36).slice(2, 10)

// ---------------------------------------------------------------- job

export function JobTab({ d }: { d: AgentDetail }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const numbers = useNumbers()
  const { busy, run } = useAction()
  const [jc, setJc, jcChanged] = useDraft(a.job_config ?? {})
  const [num, setNum, numChanged] = useDraft(a.number_id)
  const hours = jc.hours ?? { always: true }
  const save = () => run('save', async () => { await updateAgent(a.id, { job_config: jc, number_id: num }); refresh(a.id) }, 'Job saved')
  const reset = () => { setJc(a.job_config ?? {}); setNum(a.number_id) }

  return (
    <div className="stack">
      {a.job === 'inbound' && (
        <>
          <section className="part panel form-grid">
            <h2 className="is-wide">Number and hours</h2>
            <Field label="KONU number it answers" hint="Numbers are added on the Numbers page (phase 3).">{(id) => (
              <select id={id} value={num ?? ''} onChange={(e) => setNum(e.target.value || null)}>
                <option value="">No number yet</option>
                {(numbers.data ?? []).map((n) => <option key={n.id} value={n.id}>{n.label} · {showPhone(n.e164)}</option>)}
              </select>
            )}</Field>
            <Switch label="Answer at any time" checked={hours.always} onChange={(v) => setJc({ ...jc, hours: { ...hours, always: v } })} />
            {!hours.always && (
              <>
                <fieldset className="is-wide">
                  <legend>Days</legend>
                  <div className="choice-row">
                    {DAY_NAMES.map((n, i) => (
                      <label key={n} className="check"><input type="checkbox" checked={(hours.days ?? [1, 2, 3, 4, 5, 6]).includes(i)}
                        onChange={(e) => { const days = hours.days ?? [1, 2, 3, 4, 5, 6]; setJc({ ...jc, hours: { ...hours, days: e.target.checked ? [...days, i].sort() : days.filter((x) => x !== i) } }) }} />{n}</label>
                    ))}
                  </div>
                </fieldset>
                <Field label="From">{(id) => <input id={id} type="time" value={hours.start ?? '09:00'} onChange={(e) => setJc({ ...jc, hours: { ...hours, start: e.target.value } })} />}</Field>
                <Field label="To">{(id) => <input id={id} type="time" value={hours.end ?? '20:00'} onChange={(e) => setJc({ ...jc, hours: { ...hours, end: e.target.value } })} />}</Field>
              </>
            )}
          </section>
          <section className="part panel form-grid">
            <h2 className="is-wide">Missed calls and hand-over</h2>
            <Switch label="Call back missed callers" checked={jc.callback_missed?.enabled ?? false} onChange={(v) => setJc({ ...jc, callback_missed: { ...jc.callback_missed, enabled: v } })} />
            {jc.callback_missed?.enabled && <Field label="Within (hours)">{(id) => <input id={id} type="number" min={1} max={48} value={jc.callback_missed?.within_hours ?? 2} onChange={(e) => setJc({ ...jc, callback_missed: { enabled: true, within_hours: Number(e.target.value) } })} />}</Field>}
            <Switch label="Hand over to a person" hint="When the caller asks, or the agent cannot help." checked={jc.transfer?.enabled ?? false} onChange={(v) => setJc({ ...jc, transfer: { ...jc.transfer, enabled: v } })} />
            {jc.transfer?.enabled && (
              <>
                <Field label="Transfer to">{(id) => <input id={id} type="tel" value={jc.transfer?.number ?? ''} onChange={(e) => setJc({ ...jc, transfer: { ...jc.transfer, enabled: true, number: e.target.value } })} placeholder="+91 98xxxxxxxx" />}</Field>
                <Field label="When" wide>{(id) => <input id={id} value={jc.transfer?.when ?? ''} onChange={(e) => setJc({ ...jc, transfer: { ...jc.transfer, enabled: true, when: e.target.value } })} placeholder="The caller wants to negotiate price or is ready to book" />}</Field>
              </>
            )}
          </section>
        </>
      )}

      {a.job === 'instant' && (
        <section className="part panel form-grid">
          <h2 className="is-wide">New leads</h2>
          <fieldset className="is-wide">
            <legend>Call leads from</legend>
            <div className="choice-row">
              {SOURCES.map((s) => (
                <label key={s.id} className="check"><input type="checkbox" checked={(jc.sources ?? []).includes(s.id)} onChange={(e) => setJc({ ...jc, sources: e.target.checked ? [...(jc.sources ?? []), s.id] : (jc.sources ?? []).filter((x) => x !== s.id) })} />{s.name}</label>
              ))}
            </div>
          </fieldset>
          <Field label="Call within (seconds)" hint="If all 4 lines are busy, the lead waits in the queue.">{(id) => <input id={id} type="number" min={10} max={3600} value={jc.speed_target_s ?? 60} onChange={(e) => setJc({ ...jc, speed_target_s: Number(e.target.value) })} />}</Field>
          <Field label="Most attempts">{(id) => <input id={id} type="number" min={1} max={6} value={jc.max_attempts ?? 3} onChange={(e) => setJc({ ...jc, max_attempts: Number(e.target.value) })} />}</Field>
          <Field label="Retry after (minutes)" hint="One per retry, e.g. 10, 60, 240" wide>{(id) => (
            <TagInput id={id} value={(jc.retries_min ?? [10, 60, 240]).map(String)} onChange={(v) => setJc({ ...jc, retries_min: v.map(Number).filter((n) => n > 0) })} />
          )}</Field>
          <p className="muted is-wide">Instant calls still respect the calling window, DNC and the 4-line limit. The live queue arrives in phase 5.</p>
        </section>
      )}

      {a.job === 'campaign' && (
        <section className="part panel form-grid">
          <h2 className="is-wide">Campaigns</h2>
          <p className="muted is-wide">This agent works through calling lists. Campaigns that use it, with their schedule and progress, appear here once Campaigns arrive in phase 5.</p>
          <Field label="Most attempts per contact">{(id) => <input id={id} type="number" min={1} max={6} value={jc.max_attempts ?? 2} onChange={(e) => setJc({ ...jc, max_attempts: Number(e.target.value) })} />}</Field>
          <Field label="Retry after (minutes)" wide>{(id) => <TagInput id={id} value={(jc.retries_min ?? [120]).map(String)} onChange={(v) => setJc({ ...jc, retries_min: v.map(Number).filter((n) => n > 0) })} />}</Field>
        </section>
      )}
      <SaveBar show={jcChanged || numChanged} busy={busy === 'save'} onSave={() => void save()} onReset={reset} />
    </div>
  )
}

// ---------------------------------------------------------------- script

const EDIT_CHIPS = ['Make it shorter', 'Ask the budget earlier', 'Sound warmer and more local', 'Offer the brochure on WhatsApp', 'Handle "I am busy" politely', 'Push harder for a site visit']

export function ScriptTab({ d }: { d: AgentDetail }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const { busy, run } = useAction()
  const toast = useToast()
  const [s, setS, changed] = useDraft(d.script)
  const [ask, setAsk] = useState('')
  const [summary, setSummary] = useState('')
  const mic = useMic((w) => setAsk(w))
  const steps = s.steps
  const put = (i: number, patch: Partial<Step>) => setS({ ...s, steps: steps.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
  const move = (i: number, by: number) => { const xs = [...steps]; const [x] = xs.splice(i, 1); xs.splice(i + by, 0, x); setS({ ...s, steps: xs }) }
  const used = variablesOf([s.opening_line, s.end_rule, ...steps.flatMap((x) => [x.instruction, x.example ?? ''])])
  const unknown = used.filter((v) => !s.variables.includes(v))

  const save = () => run('save', async () => {
    await updateScript(a.id, { opening_line: s.opening_line, steps: s.steps, end_rule: s.end_rule, variables: [...new Set([...s.variables, ...used])], strictness: s.strictness })
    refresh(a.id)
  }, 'Script saved. Publish to make it live.')

  const edit = (instruction: string) => run('ai', async () => {
    const res = await agentAi('edit', { instruction, script: { opening_line: s.opening_line, steps: s.steps.map(({ name, instruction: ins, example }) => ({ name, instruction: ins, example: example ?? null })), end_rule: s.end_rule, variables: s.variables } })
    if (!res.ok) throw new Error(res.error)
    const n = res.data.script
    setS({ ...s, opening_line: n.opening_line, end_rule: n.end_rule, variables: n.variables, steps: n.steps.map((x, i) => ({ id: steps[i]?.id ?? newId(), name: x.name, instruction: x.instruction, ...(x.example ? { example: x.example } : {}) })) })
    setSummary(res.data.summary)
    setAsk('')
    toast('Changed by the KONU assistant. Check it, then save.')
  })

  return (
    <div className="stack">
      <section className="part panel ai-bar">
        <form className="with-mic" onSubmit={(e) => { e.preventDefault(); if (ask.trim()) void edit(ask.trim()) }}>
          <Sparkles size={18} aria-hidden="true" />
          <label htmlFor="ai-edit" className="sr-only">Tell the KONU assistant how to change the script</label>
          <input id="ai-edit" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Tell the assistant what to change, e.g. ask for the budget before the configuration" />
          {mic.can && <button type="button" className="icon-btn" aria-pressed={mic.on} aria-label={mic.on ? 'Stop listening' : 'Speak instead'} onClick={mic.toggle}><Mic size={18} /></button>}
          <button type="submit" className="btn btn-primary btn-small" disabled={busy !== null || !ask.trim()}>{busy === 'ai' ? 'Changing…' : 'Change'}</button>
        </form>
        <div className="chips-row">{EDIT_CHIPS.map((c) => <button key={c} type="button" className="chip" disabled={busy !== null} onClick={() => void edit(c)}>{c}</button>)}</div>
        {summary && <p className="notice-line good">{summary}</p>}
      </section>

      {a.config?.raw_prompt_mode && <p className="notice-line">This agent uses a hand-written prompt (Settings), so these steps are not used on calls.</p>}

      <section className="part panel form-grid">
        <Field label="Opening line" hint="The first thing callers hear. Use {name}, {project}, {agent_name}." wide>{(id) => <textarea id={id} rows={2} value={s.opening_line} onChange={(e) => setS({ ...s, opening_line: e.target.value })} />}</Field>
      </section>

      <section className="part panel">
        <h2>Steps</h2>
        <ol className="step-editor">
          {steps.map((st, i) => (
            <li key={st.id}>
              <span className="step-no">{i + 1}</span>
              <div className="step-fields">
                <input aria-label={`Step ${i + 1} name`} value={st.name} onChange={(e) => put(i, { name: e.target.value })} placeholder="Step name" />
                <textarea aria-label={`Step ${i + 1} instruction`} rows={2} value={st.instruction} onChange={(e) => put(i, { instruction: e.target.value })} placeholder="What the agent does" />
                <input aria-label={`Step ${i + 1} example line`} value={st.example ?? ''} onChange={(e) => put(i, { example: e.target.value || undefined })} placeholder="Example line (optional)" />
              </div>
              <div className="step-tools">
                <button type="button" className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                <button type="button" className="icon-btn" aria-label="Move down" disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                <button type="button" className="icon-btn" aria-label="Remove step" onClick={() => setS({ ...s, steps: steps.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="btn btn-small" onClick={() => setS({ ...s, steps: [...steps, { id: newId(), name: '', instruction: '' }] })}><Plus size={15} aria-hidden="true" />Add a step</button>
      </section>

      <section className="part panel form-grid">
        <Field label="Ends the call when" wide>{(id) => <input id={id} value={s.end_rule} onChange={(e) => setS({ ...s, end_rule: e.target.value })} />}</Field>
        <Field label={`How closely it sticks to the script: ${s.strictness < 40 ? 'loose' : s.strictness < 75 ? 'balanced' : 'strict'}`} hint="Loose follows the caller; strict keeps to the steps and example lines.">{(id) => (
          <input id={id} type="range" min={0} max={100} step={5} value={s.strictness} onChange={(e) => setS({ ...s, strictness: Number(e.target.value) })} />
        )}</Field>
        <Field label="Variables" hint="Filled in by the call engine from the lead, e.g. name, project, source.">{(id) => <TagInput id={id} value={s.variables} onChange={(v) => setS({ ...s, variables: v.map((x) => x.replace(/[{}\s]/g, '').toLowerCase()).filter(Boolean) })} />}</Field>
        {unknown.length > 0 && <p className="warn-text is-wide">Used but not listed yet (added when you save): {unknown.map((v) => `{${v}}`).join(', ')}</p>}
      </section>
      <SaveBar show={changed} busy={busy === 'save'} onSave={() => void save()} onReset={() => { setS(d.script); setSummary('') }} />
    </div>
  )
}

// ---------------------------------------------------------------- training

export function TrainingTab({ d, onTry }: { d: AgentDetail; onTry: () => void }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const global = useGlobalRules()
  const { busy, run } = useAction()
  const toast = useToast()
  const photo = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<'fact' | 'rule'>('fact')
  const [text, setText] = useState('')
  const [source, setSource] = useState<'text' | 'voice'>('text')
  const [found, setFound] = useState<string[]>([])
  const mic = useMic((w) => { setText(w); setSource('voice') }, a.primary_language === 'te' ? 'te-IN' : a.primary_language === 'hi' ? 'hi-IN' : 'en-IN')

  const add = (body: string, type: 'fact' | 'rule', src: 'text' | 'photo' | 'voice') => run('add', async () => { await addKnowledge(a.id, type, body, src); refresh(a.id) })
  const read = (file: File) => run('read', async () => {
    const res = await agentAi('extract', { ...(await imageForClaude(file)), hint: `Facts for the agent ${a.name}, a real-estate voice agent.` })
    if (!res.ok) throw new Error(res.error)
    setFound(res.data.facts)
    if (!res.data.facts.length) toast('No facts found in that photo.', 'bad')
  })

  const facts = d.knowledge.filter((k) => k.type === 'fact')
  const rules = d.knowledge.filter((k) => k.type === 'rule')
  const struggles = d.struggles.flatMap((c) => {
    const ins = c.insights as { struggled?: string[]; unanswered?: string[] } | null
    return [...(ins?.struggled ?? []), ...(ins?.unanswered ?? [])].map((q) => ({ q, at: c.started_at, id: c.id }))
  })

  return (
    <div className="stack">
      <section className="part panel">
        <h2>Teach it something</h2>
        <form className="teach" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void add(text, kind, source).then(() => { setText(''); setSource('text') }) }}>
          <div className="seg" role="radiogroup" aria-label="Kind">
            <label><input type="radio" name="kind" checked={kind === 'fact'} onChange={() => setKind('fact')} />Fact</label>
            <label><input type="radio" name="kind" checked={kind === 'rule'} onChange={() => setKind('rule')} />Rule</label>
          </div>
          <label htmlFor="teach-text" className="sr-only">{kind === 'fact' ? 'A fact' : 'A rule'}</label>
          <input id="teach-text" value={text} onChange={(e) => { setText(e.target.value); setSource('text') }} placeholder={kind === 'fact' ? 'e.g. The clubhouse is 45,000 sq ft and opens in March 2027' : 'e.g. Never discuss other projects by name'} />
          {mic.can && <button type="button" className="icon-btn" aria-pressed={mic.on} aria-label={mic.on ? 'Stop listening' : 'Say it instead'} onClick={mic.toggle}><Mic size={18} /></button>}
          <input ref={photo} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} />
          <button type="button" className="icon-btn" aria-label="Read facts from a photo" disabled={busy !== null} onClick={() => photo.current?.click()}><Camera size={18} /></button>
          <button type="submit" className="btn btn-primary btn-small" disabled={busy !== null || !text.trim()}>Add</button>
        </form>
        {mic.problem && <p className="warn-text">{mic.problem}</p>}
        {busy === 'read' && <p className="muted">Reading the photo…</p>}
        {found.length > 0 && (
          <div className="found">
            <p className="muted">Found in the photo. Add the ones that are right:</p>
            <ul className="suggest">
              {found.map((f) => (
                <li key={f}><span>{f}</span><button type="button" className="btn btn-small" onClick={() => { void add(f, 'fact', 'photo'); setFound((xs) => xs.filter((x) => x !== f)) }}>Add</button></li>
              ))}
            </ul>
            <div className="row">
              <button type="button" className="btn btn-small" onClick={() => void run('all', async () => { for (const f of found) await addKnowledge(a.id, 'fact', f, 'photo'); setFound([]); refresh(a.id) }, 'Facts added')}>Add all</button>
              <button type="button" className="btn btn-small" onClick={() => setFound([])}>Discard</button>
            </div>
          </div>
        )}
      </section>

      <div className="two-col">
        <KnowledgeList title="Facts" empty="No facts of its own yet. It also knows everything on its projects' pages." items={facts} onChanged={() => refresh(a.id)} />
        <KnowledgeList title="Rules" empty="No rules of its own yet." items={rules} onChanged={() => refresh(a.id)} />
      </div>

      <section className="part panel">
        <h2>Rules every agent follows</h2>
        <ul className="bullets">{(global.data ?? []).filter((k) => k.type === 'rule' && k.active).map((k) => <li key={k.id}>{k.body}</li>)}</ul>
        <p className="muted small">Change these in <Link to="/settings" className="link">Settings</Link>.</p>
      </section>

      <section className="part panel">
        <h2><Lightbulb size={17} aria-hidden="true" /> Where it struggled</h2>
        {struggles.length === 0
          ? <p className="muted">Questions it could not answer on real calls show up here, so you can teach it the answer. Nothing yet.</p>
          : <ul className="suggest">{struggles.slice(0, 12).map((s, i) => (
              <li key={i}><span>{s.q} <small className="muted">· {ago(s.at)}</small></span><button type="button" className="btn btn-small" onClick={() => { setKind('fact'); setText(`${s.q} — `); document.getElementById('teach-text')?.focus() }}>Teach the answer</button></li>
            ))}</ul>}
      </section>

      <section className="part panel row between">
        <div><h2>Try it</h2><p className="muted">Chat with the agent as a caller to check what it learned.</p></div>
        <button type="button" className="btn" onClick={onTry}><MessageSquare size={16} aria-hidden="true" />Try it</button>
      </section>
    </div>
  )
}

function KnowledgeList({ title, empty, items, onChanged }: { title: string; empty: string; items: KnowledgeItem[]; onChanged: () => void }) {
  const { run } = useAction()
  const [editing, setEditing] = useState<string | null>(null)
  const [body, setBody] = useState('')
  return (
    <section className="part panel">
      <h2>{title} <span className="muted">{items.length}</span></h2>
      {items.length === 0 ? <p className="muted">{empty}</p> : (
        <ul className="knowledge">
          {items.map((k) => (
            <li key={k.id} data-off={!k.active || undefined}>
              {editing === k.id ? (
                <form onSubmit={(e) => { e.preventDefault(); void run('edit', async () => { await updateKnowledge(k.id, { body: body.trim() }); setEditing(null); onChanged() }) }}>
                  <label className="sr-only" htmlFor={`k-${k.id}`}>Edit</label>
                  <textarea id={`k-${k.id}`} rows={2} value={body} onChange={(e) => setBody(e.target.value)} />
                  <div className="row"><button type="submit" className="btn btn-small btn-primary" disabled={!body.trim()}>Save</button><button type="button" className="btn btn-small" onClick={() => setEditing(null)}>Cancel</button></div>
                </form>
              ) : (
                <>
                  <button type="button" className="knowledge-body" onClick={() => { setEditing(k.id); setBody(k.body) }}>{k.body}{k.source !== 'text' && <small className="muted"> · from {k.source}</small>}</button>
                  <Switch label={k.active ? 'On' : 'Off'} checked={k.active} onChange={(v) => void run('toggle', async () => { await updateKnowledge(k.id, { active: v }); onChanged() })} />
                  <button type="button" className="icon-btn" aria-label="Delete" onClick={() => void run('del', async () => { await deleteKnowledge(k.id); onChanged() })}><Trash2 size={16} /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- actions

export function ActionsTab({ d }: { d: AgentDetail }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const { busy, run } = useAction()
  const [x, setX, changed] = useDraft(a.actions ?? { enabled: false })
  const send = x.whatsapp?.send ?? []
  const toggleSend = (k: 'location' | 'brochure' | 'price_sheet', on: boolean) => setX({ ...x, whatsapp: { ...x.whatsapp, enabled: true, send: on ? [...send, k] : send.filter((s) => s !== k) } })
  const hooks = x.webhooks ?? []
  const save = () => run('save', async () => { await updateAgent(a.id, { actions: x }); refresh(a.id) }, 'Actions saved')
  return (
    <div className="stack">
      <section className="part panel">
        <Switch label="Let the agent do things during the call" hint="Off: it only talks and records. On: it can use the actions below." checked={x.enabled} onChange={(v) => setX({ ...x, enabled: v })} />
      </section>
      <fieldset className="part panel form-grid" disabled={!x.enabled}>
        <h2 className="is-wide">WhatsApp</h2>
        <Switch label="Send on WhatsApp" checked={x.whatsapp?.enabled ?? false} onChange={(v) => setX({ ...x, whatsapp: { ...x.whatsapp, enabled: v } })} />
        <div className="choice-row is-wide">
          <label className="check"><input type="checkbox" checked={send.includes('location')} onChange={(e) => toggleSend('location', e.target.checked)} />Location pin</label>
          <label className="check"><input type="checkbox" checked={send.includes('brochure')} onChange={(e) => toggleSend('brochure', e.target.checked)} />Brochure</label>
          <label className="check"><input type="checkbox" checked={send.includes('price_sheet')} onChange={(e) => toggleSend('price_sheet', e.target.checked)} />Price sheet</label>
        </div>
        <Field label="When" wide>{(id) => <input id={id} value={x.whatsapp?.when ?? ''} onChange={(e) => setX({ ...x, whatsapp: { ...x.whatsapp, enabled: true, when: e.target.value } })} placeholder="When the caller asks, or after booking a visit" />}</Field>
        <p className="muted is-wide small">Messages go out through the WhatsApp integration.</p>
      </fieldset>
      <fieldset className="part panel form-grid" disabled={!x.enabled}>
        <h2 className="is-wide">Site-visit calendar</h2>
        <Switch label="Book visits into the calendar" checked={x.calendar?.enabled ?? false} onChange={(v) => setX({ ...x, calendar: { ...x.calendar, enabled: v } })} />
        <Field label="Visit length (minutes)">{(id) => <input id={id} type="number" min={15} max={240} step={15} value={x.calendar?.duration_min ?? 60} onChange={(e) => setX({ ...x, calendar: { enabled: true, duration_min: Number(e.target.value) } })} />}</Field>
      </fieldset>
      <fieldset className="part panel" disabled={!x.enabled}>
        <h2>Webhooks during the call</h2>
        <p className="muted">The agent can send what it has learned to one of your automation workflows mid-call, for example to check unit availability.</p>
        {hooks.map((h, i) => (
          <div key={i} className="row hook">
            <input aria-label="Webhook URL" type="url" value={h.url} onChange={(e) => setX({ ...x, webhooks: hooks.map((y, j) => (j === i ? { ...y, url: e.target.value } : y)) })} placeholder="https://your-workflow-address/webhook/…" />
            <input aria-label="When" value={h.when ?? ''} onChange={(e) => setX({ ...x, webhooks: hooks.map((y, j) => (j === i ? { ...y, when: e.target.value } : y)) })} placeholder="When to call it" />
            <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setX({ ...x, webhooks: hooks.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
          </div>
        ))}
        <button type="button" className="btn btn-small" onClick={() => setX({ ...x, webhooks: [...hooks, { url: '', when: '' }] })}><Plus size={15} aria-hidden="true" />Add a webhook</button>
      </fieldset>
      <SaveBar show={changed} busy={busy === 'save'} onSave={() => void save()} onReset={() => setX(a.actions ?? { enabled: false })} />
    </div>
  )
}

// ---------------------------------------------------------------- outcomes

const TYPES: { id: FieldType; name: string }[] = [{ id: 'text', name: 'Text' }, { id: 'number', name: 'Number' }, { id: 'select', name: 'Pick one' }, { id: 'boolean', name: 'Yes / no' }, { id: 'date', name: 'Date' }]

export function OutcomesTab({ d }: { d: AgentDetail }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const outcomes = useOutcomes()
  const defaults = useDefaultFields()
  const { busy, run } = useAction()
  const start: CaptureField[] = d.fields.map(({ key, label, type, options, required }) => ({ key, label, type, options, required }))
  const [fields, setFields, fieldsChanged] = useDraft(start)
  const [hooks, setHooks, hooksChanged] = useDraft(a.config?.post_call_webhooks ?? [])
  const put = (i: number, patch: Partial<CaptureField>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const missing = (defaults.data ?? []).filter((f) => !fields.some((x) => x.key === f.key))
  const bad = fields.find((f) => !/^[a-z][a-z0-9_]*$/.test(f.key) || !f.label.trim())
  const dupe = fields.find((f, i) => fields.findIndex((x) => x.key === f.key) !== i)

  const save = () => run('save', async () => {
    if (bad) throw new Error(`"${bad.label || bad.key}" needs a label and a key of lowercase letters, numbers and _.`)
    if (dupe) throw new Error(`Two fields use the key ${dupe.key}.`)
    if (fieldsChanged) await saveFields(a.id, fields)
    if (hooksChanged) await updateAgent(a.id, { config: { ...a.config, post_call_webhooks: hooks.filter((h) => h.url.trim()) } })
    refresh(a.id)
  }, 'Saved')

  return (
    <div className="stack">
      <section className="part panel">
        <h2>Outcomes</h2>
        <p className="muted">Every call ends with one of these. They are shared by all agents.</p>
        <ul className="outcomes">{(outcomes.data ?? []).map((o) => <li key={o.key} data-kind={o.kind}><b>{o.label}</b><span className="muted">{o.description}</span></li>)}</ul>
      </section>

      <section className="part panel">
        <h2>What it collects</h2>
        <table className="grid-table">
          <thead><tr><th>Label</th><th>Key</th><th>Type</th><th>Choices</th><th>Must ask</th><th><span className="sr-only">Order</span></th></tr></thead>
          <tbody>
            {fields.map((f, i) => (
              <tr key={i}>
                <td><input aria-label="Label" value={f.label} onChange={(e) => put(i, { label: e.target.value })} /></td>
                <td><input aria-label="Key" className="mono" value={f.key} onChange={(e) => put(i, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} /></td>
                <td><select aria-label="Type" value={f.type} onChange={(e) => put(i, { type: e.target.value as FieldType })}>{TYPES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></td>
                <td>{f.type === 'select' ? <TagInput value={f.options ?? []} onChange={(v) => put(i, { options: v })} placeholder="Add choices" /> : <span className="muted">—</span>}</td>
                <td><input aria-label="Must ask" type="checkbox" checked={f.required ?? false} onChange={(e) => put(i, { required: e.target.checked })} /></td>
                <td className="nowrap">
                  <button type="button" className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => { const xs = [...fields]; [xs[i - 1], xs[i]] = [xs[i], xs[i - 1]]; setFields(xs) }}><ArrowUp size={15} /></button>
                  <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setFields(fields.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          <button type="button" className="btn btn-small" onClick={() => setFields([...fields, { key: '', label: '', type: 'text', options: [], required: false }])}><Plus size={15} aria-hidden="true" />New field</button>
          {missing.length > 0 && (
            <select aria-label="Add a standard field" value="" onChange={(e) => { const f = missing.find((m) => m.key === e.target.value); if (f) setFields([...fields, { key: f.key, label: f.label, type: f.type, options: f.options, required: f.required }]) }}>
              <option value="">Add a standard field…</option>
              {missing.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          )}
        </div>
      </section>

      <section className="part panel">
        <h2>After the call</h2>
        <p className="muted">Send the call's summary, fields and outcome to an automation workflow (for example to update a CRM or alert a salesperson). Leave the outcomes empty to send every call.</p>
        {hooks.map((h, i) => (
          <div key={i} className="row hook">
            <input aria-label="Webhook URL" type="url" value={h.url} onChange={(e) => setHooks(hooks.map((y, j) => (j === i ? { ...y, url: e.target.value } : y)))} placeholder="https://your-workflow-address/webhook/…" />
            <select aria-label="Only for outcome" value={h.outcomes?.[0] ?? ''} onChange={(e) => setHooks(hooks.map((y, j) => (j === i ? { ...y, outcomes: e.target.value ? [e.target.value] : [] } : y)))}>
              <option value="">Every call</option>
              {(outcomes.data ?? []).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
            <button type="button" className="icon-btn" aria-label="Remove" onClick={() => setHooks(hooks.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
          </div>
        ))}
        <button type="button" className="btn btn-small" onClick={() => setHooks([...hooks, { url: '', outcomes: [] }])}><Plus size={15} aria-hidden="true" />Add a webhook</button>
      </section>
      <SaveBar show={fieldsChanged || hooksChanged} busy={busy === 'save'} onSave={() => void save()} onReset={() => { setFields(start); setHooks(a.config?.post_call_webhooks ?? []) }} />
    </div>
  )
}

// ---------------------------------------------------------------- voice

export function VoiceTab({ d }: { d: AgentDetail }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const { busy, run } = useAction()
  const toast = useToast()
  const [v, setV, vChanged] = useDraft(a.voice)
  const [b, setB, bChanged] = useDraft(a.behaviour ?? {})
  const options = VOICES.filter((x) => x.provider === v.provider)
  const save = () => run('save', async () => { await updateAgent(a.id, { voice: v, behaviour: b }); refresh(a.id) }, 'Voice saved')
  const preview = () => { if (!speakPreview(d.script.opening_line || `Hello, this is ${a.name}.`, v.language, v.speed ?? 1, v.pitch ?? 0)) toast('This browser cannot read text aloud.', 'bad') }

  return (
    <div className="stack">
      <section className="part panel form-grid">
        <h2 className="is-wide">Voice</h2>
        <Field label="Provider" hint={PROVIDERS.find((p) => p.id === v.provider)?.note}>{(id) => (
          <select id={id} value={v.provider} onChange={(e) => { const first = VOICES.find((x) => x.provider === e.target.value && x.language === a.primary_language); setV({ ...v, provider: e.target.value, voice_id: first?.id ?? '', language: first?.language ?? v.language }) }}>
            {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}</Field>
        <Field label="Voice">{(id) => options.length ? (
          <select id={id} value={v.voice_id} onChange={(e) => { const x = VOICES.find((o) => o.id === e.target.value); setV({ ...v, voice_id: e.target.value, language: x?.language ?? v.language }) }}>
            <option value="">Choose a voice</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.name} · {LANGUAGE_NAME[o.language]} · {o.gender}</option>)}
          </select>
        ) : <input id={id} value={v.voice_id} onChange={(e) => setV({ ...v, voice_id: e.target.value })} placeholder="Voice id from your provider" />}</Field>
        <Field label={`Speed: ${(v.speed ?? 1).toFixed(2)}×`}>{(id) => <input id={id} type="range" min={0.7} max={1.3} step={0.05} value={v.speed ?? 1} onChange={(e) => setV({ ...v, speed: Number(e.target.value) })} />}</Field>
        <Field label={`Pitch: ${(v.pitch ?? 0) > 0 ? '+' : ''}${v.pitch ?? 0}`}>{(id) => <input id={id} type="range" min={-5} max={5} step={1} value={v.pitch ?? 0} onChange={(e) => setV({ ...v, pitch: Number(e.target.value) })} />}</Field>
        <Field label="Background sound">{(id) => (
          <select id={id} value={v.ambient ?? 'quiet'} onChange={(e) => setV({ ...v, ambient: e.target.value })}>
            <option value="quiet">Quiet</option><option value="office">Sales office</option><option value="site">Site office</option>
          </select>
        )}</Field>
        <Field label={`Background volume: ${Math.round((v.ambient_volume ?? 0.2) * 100)}%`}>{(id) => <input id={id} type="range" min={0} max={0.6} step={0.05} value={v.ambient_volume ?? 0.2} disabled={(v.ambient ?? 'quiet') === 'quiet'} onChange={(e) => setV({ ...v, ambient_volume: Number(e.target.value) })} />}</Field>
        <div className="is-wide row">
          <button type="button" className="btn" onClick={preview}><Volume2 size={16} aria-hidden="true" />Hear the opening line</button>
          <small className="muted">Read by your browser's own voice, only to check wording and pace. Callers hear the {PROVIDERS.find((p) => p.id === v.provider)?.name ?? v.provider} voice; hear it with a test call (phase 3).</small>
        </div>
      </section>
      <section className="part panel form-grid">
        <h2 className="is-wide">Turn-taking</h2>
        <Field label={`Lets callers interrupt: ${(b.interruption ?? 0.5) < 0.34 ? 'rarely' : (b.interruption ?? 0.5) < 0.67 ? 'sometimes' : 'easily'}`}>{(id) => <input id={id} type="range" min={0} max={1} step={0.1} value={b.interruption ?? 0.5} onChange={(e) => setB({ ...b, interruption: Number(e.target.value) })} />}</Field>
        <Field label="Waits in silence before checking (seconds)">{(id) => <input id={id} type="number" min={3} max={30} value={b.silence_timeout_s ?? 8} onChange={(e) => setB({ ...b, silence_timeout_s: Number(e.target.value) })} />}</Field>
      </section>
      <SaveBar show={vChanged || bChanged} busy={busy === 'save'} onSave={() => void save()} onReset={() => { setV(a.voice); setB(a.behaviour ?? {}) }} />
    </div>
  )
}
