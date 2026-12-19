// New agent in three steps: what it should do, who it works for, then a draft to check and save.
import { ArrowLeft, ArrowRight, Bot, Check, Megaphone, Mic, PhoneIncoming, Sparkles, Zap, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Why } from '../app/kit'
import { Empty } from '../app/states'
import { Field, useAction } from '../app/ui'
import { agentAi, type Draft } from '../lib/agentAi'
import { createAgent, useAgentRefresh, useDefaultFields, useProjects, type FieldRow, type NewAgent } from '../lib/agents'
import { JOB_NAME } from '../lib/db'
import { useMic } from '../lib/mic'
import { useOnline } from '../lib/queries'
import { go, Link } from '../lib/router'
import { TEMPLATES, templateById, templateFields, variablesOf, type Template } from '../lib/templates'
import { PROVIDERS, VOICES } from '../lib/voices'
import { LANGUAGE_NAME, projectFacts, type Job } from '../../supabase/functions/_shared/compile'

const JOB_TAG: Record<Job, string> = { inbound: 'Inbound', instant: 'Instant', campaign: 'Campaign' }
const JOB_ICON: Record<Job, LucideIcon> = { inbound: PhoneIncoming, instant: Zap, campaign: Megaphone }

type Plan = { template: string | null; description: string; job: Job; project_ids: string[]; primary_language: string; languages: string[]; provider: string; voice_id: string }
type Result = { draft: Omit<NewAgent, 'template' | 'job' | 'primary_language' | 'languages' | 'voice' | 'project_ids'>; by: 'claude' | 'template'; note?: string }

const LANGS = ['te', 'en', 'hi'] as const
const stepId = () => Math.random().toString(36).slice(2, 10)

/** The template as a draft, with the description the admin wrote. Used when Claude is off. */
export function fromTemplate(t: Template, description: string, defaults: FieldRow[]): Result['draft'] {
  const lines = [t.opening_line, t.end_rule, ...t.steps.flatMap((s) => [s.instruction, s.example ?? ''])]
  return {
    name: t.name, role: t.role, description: description.trim() || t.description,
    script: { opening_line: t.opening_line, steps: t.steps.map((s) => ({ ...s, id: stepId() })), end_rule: t.end_rule, variables: [...new Set(['name', 'project', ...variablesOf(lines)])], strictness: 50 },
    capture_fields: templateFields(t, defaults),
    facts: [],
    rules: t.rules.map((body) => ({ body })),
  }
}

function fromClaude(d: Draft): Result['draft'] {
  return {
    name: d.name, role: d.role, description: d.description,
    script: { opening_line: d.script.opening_line, steps: d.script.steps.map((s) => ({ id: stepId(), name: s.name, instruction: s.instruction, ...(s.example ? { example: s.example } : {}) })), end_rule: d.script.end_rule, variables: d.script.variables, strictness: 50 },
    capture_fields: d.capture_fields.filter((f) => /^[a-z][a-z0-9_]*$/.test(f.key)).filter((f, i, xs) => xs.findIndex((y) => y.key === f.key) === i),
    facts: d.facts.map((body) => ({ body })),
    rules: d.rules.map((body) => ({ body })),
  }
}

export function NewAgentPage() {
  const online = useOnline()
  const projects = useProjects()
  const defaults = useDefaultFields()
  const refresh = useAgentRefresh()
  const { busy, run } = useAction()
  const [step, setStep] = useState(1)
  const [plan, setPlan] = useState<Plan>({ template: null, description: '', job: 'inbound', project_ids: [], primary_language: 'te', languages: ['te', 'en', 'hi'], provider: 'azure', voice_id: 'te-IN-ShrutiNeural' })
  const [result, setResult] = useState<Result | null>(null)
  const set = (patch: Partial<Plan>) => setPlan((p) => ({ ...p, ...patch }))
  const mic = useMic((words) => set({ description: words }))

  if (!online) return <div className="page"><Empty icon={Bot} title="Not connected" text="Sign in to create agents." /></div>

  const pick = (t: Template) => {
    set({ template: t.id, job: t.job, description: plan.description || t.description })
  }
  const chosen = templateById(plan.template)
  const activeProjects = (projects.data ?? []).filter((p) => p.status !== 'inactive')

  const generate = () => run('gen', async () => {
    const fallback = chosen ?? TEMPLATES.find((t) => t.job === plan.job)!
    const named = (projects.data ?? []).filter((p) => plan.project_ids.includes(p.id))
    const res = await agentAi('draft', {
      description: plan.description, job: plan.job, languages: plan.languages, template: chosen?.title ?? null,
      projects: named.map((p) => ({ name: p.name, facts: projectFacts(p) })),
    })
    if (res.ok) setResult({ draft: fromClaude(res.data), by: 'claude' })
    else setResult({ draft: fromTemplate(fallback, plan.description, defaults.data ?? []), by: 'template', note: res.off ? 'The KONU assistant is off, so this is the template as it is. You can edit everything after saving.' : `The KONU assistant could not write it (${res.error}). This is the template instead.` })
    setStep(3)
  })

  const save = () => run('save', async () => {
    if (!result) return
    const voiceLang = VOICES.find((v) => v.provider === plan.provider && v.id === plan.voice_id)?.language ?? plan.primary_language
    const job_config = plan.job === 'inbound' ? { hours: { always: true }, callback_missed: { enabled: true, within_hours: 2 } }
      : plan.job === 'instant' ? { sources: ['meta', 'website'], speed_target_s: 60, retries_min: [10, 60, 240], max_attempts: 3 } : {}
    const id = await createAgent({
      ...result.draft,
      template: plan.template, job: plan.job, primary_language: plan.primary_language, languages: plan.languages, project_ids: plan.project_ids, job_config,
      voice: { provider: plan.provider, voice_id: plan.voice_id, language: voiceLang, speed: 1, pitch: 0, ambient: 'quiet', ambient_volume: 0.2 },
    })
    refresh()
    go(`/agents/${id}`)
  }, 'Agent saved as a draft')

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="crumb"><Link to="/agents">AI agents</Link></p>
          <h1>New agent</h1>
          <p>It starts as a draft and takes no calls until you publish it.</p>
        </div>
      </header>
      <div className="stepper-wrap">
        <ol className="stepper" aria-label="Steps">
          {['What it does', 'Who it works for', 'Check and save'].map((s, i) => <li key={s} aria-current={step === i + 1 ? 'step' : undefined} data-done={step > i + 1 || undefined}><span className="num">{step > i + 1 ? <Check size={14} aria-hidden="true" /> : i + 1}</span><b>{s}</b></li>)}
        </ol>
        <div className="stepper-mobile" aria-hidden="true"><span>Step {step} of 3</span><i style={{ width: `${(step / 3) * 100}%` }} /></div>
      </div>

      {step === 1 && (
        <section className="part wizard">
          <h2>Start from a KONU template</h2>
          <ul className="template-grid">
            {TEMPLATES.map((t) => (
              <li key={t.id}>
                <button type="button" className="card template" data-job={t.job} aria-pressed={plan.template === t.id} onClick={() => pick(t)}>
                  <span className="template-top">
                    <span className="template-icon" aria-hidden="true">{(() => { const I = JOB_ICON[t.job]; return <I size={18} /> })()}</span>
                    <span className="job-tag" data-job={t.job}>{JOB_TAG[t.job]}</span>
                    {plan.template === t.id && <span className="template-check" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>}
                  </span>
                  <b>{t.title}</b>
                  <span className="muted">{t.blurb}</span>
                </button>
              </li>
            ))}
          </ul>
          <Field label="Or describe it in your own words" hint="Who calls or is called, for which project, and what a good call ends with." wide>
            {(id) => (
              <div className="with-mic">
                <textarea id={id} rows={4} maxLength={600} value={plan.description} onChange={(e) => set({ description: e.target.value })} placeholder="For example: call people who filled the Facebook form for IRA Moonglade, answer their questions in Telugu, and book a site visit this weekend." />
                {mic.can && <button type="button" className="icon-btn" aria-pressed={mic.on} aria-label={mic.on ? 'Stop listening' : 'Speak instead'} onClick={mic.toggle}><Mic size={18} /></button>}
              </div>
            )}
          </Field>
          <p className="char-hint muted small num">{plan.description.length} / 600</p>
          {mic.problem && <p className="warn-text">{mic.problem}</p>}
          <div className="row end wizard-foot">
            <Why why={!plan.description.trim() && !plan.template && 'Pick a template or describe the agent first'}><button type="button" className="btn btn-primary" disabled={!plan.description.trim() && !plan.template} onClick={() => setStep(2)}>Next<ArrowRight size={16} aria-hidden="true" /></button></Why>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="part wizard form-grid">
          <fieldset className="is-wide">
            <legend>Job</legend>
            <div className="choice-row">
              {(Object.keys(JOB_NAME) as Job[]).map((j) => (
                <label key={j} className="choice"><input type="radio" name="job" checked={plan.job === j} onChange={() => set({ job: j })} /><span><b>{JOB_NAME[j]}</b><small>{j === 'inbound' ? 'Answers KONU numbers' : j === 'instant' ? 'Calls new leads within a minute' : 'Works through a calling list'}</small></span></label>
              ))}
            </div>
          </fieldset>
          <fieldset className="is-wide">
            <legend>Projects it talks about</legend>
            {projects.isPending ? <p className="muted">Loading projects…</p> : activeProjects.length === 0 ? <p className="muted">No projects yet. <Link to="/projects/new">Add one</Link> first, or add it to the agent later.</p> : (
              <div className="choice-row">
                {activeProjects.map((p) => (
                  <label key={p.id} className="choice"><input type="checkbox" checked={plan.project_ids.includes(p.id)} onChange={(e) => set({ project_ids: e.target.checked ? [...plan.project_ids, p.id] : plan.project_ids.filter((x) => x !== p.id) })} /><span><b>{p.name}</b><small>{p.location ?? ''}</small></span></label>
                ))}
              </div>
            )}
          </fieldset>
          <Field label="Speaks first in">{(id) => (
            <select id={id} value={plan.primary_language} onChange={(e) => set({ primary_language: e.target.value, languages: [...new Set([e.target.value, ...plan.languages])] })}>
              {LANGS.map((l) => <option key={l} value={l}>{LANGUAGE_NAME[l]}</option>)}
            </select>
          )}</Field>
          <fieldset>
            <legend>Switches to</legend>
            <div className="choice-row">
              {LANGS.map((l) => <label key={l} className="check"><input type="checkbox" disabled={l === plan.primary_language} checked={plan.languages.includes(l)} onChange={(e) => set({ languages: e.target.checked ? [...plan.languages, l] : plan.languages.filter((x) => x !== l) })} />{LANGUAGE_NAME[l]}</label>)}
            </div>
          </fieldset>
          <Field label="Voice provider">{(id) => (
            <select id={id} value={plan.provider} onChange={(e) => set({ provider: e.target.value, voice_id: VOICES.find((v) => v.provider === e.target.value && v.language === plan.primary_language)?.id ?? '' })}>
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}</Field>
          <Field label="Voice" hint="Change it any time on the Voice tab.">{(id) => {
            const options = VOICES.filter((v) => v.provider === plan.provider)
            return options.length ? (
              <select id={id} value={plan.voice_id} onChange={(e) => set({ voice_id: e.target.value })}>
                {options.map((v) => <option key={v.id} value={v.id}>{v.name} · {LANGUAGE_NAME[v.language]} · {v.gender}</option>)}
              </select>
            ) : <input id={id} value={plan.voice_id} onChange={(e) => set({ voice_id: e.target.value })} placeholder="Voice id" />
          }}</Field>
          <div className="is-wide row between wizard-foot">
            <button type="button" className="btn" onClick={() => setStep(1)}><ArrowLeft size={16} aria-hidden="true" />Back</button>
            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void generate()}><Sparkles size={16} aria-hidden="true" />{busy === 'gen' ? 'Writing the agent…' : 'Write the agent'}</button>
          </div>
        </section>
      )}

      {step === 3 && result && (
        <section className="part wizard">
          {result.note ? <p className="notice-line">{result.note}</p> : <p className="notice-line good"><Sparkles size={15} aria-hidden="true" /> Written by the KONU assistant from your description. Check it, then save.</p>}
          <div className="form-grid">
            <Field label="Name">{(id) => <input id={id} value={result.draft.name} onChange={(e) => setResult({ ...result, draft: { ...result.draft, name: e.target.value } })} />}</Field>
            <Field label="Role">{(id) => <input id={id} value={result.draft.role} onChange={(e) => setResult({ ...result, draft: { ...result.draft, role: e.target.value } })} />}</Field>
          </div>
          <div className="review">
            <div>
              <h3>Opening line</h3>
              <p className="quote">{result.draft.script.opening_line}</p>
              <h3>Steps</h3>
              <ol className="step-list">{result.draft.script.steps.map((s) => <li key={s.id}><b>{s.name}</b><span>{s.instruction}</span></li>)}</ol>
              <h3>Ends when</h3>
              <p>{result.draft.script.end_rule}</p>
            </div>
            <div>
              <h3>Collects</h3>
              <ul className="chips">{result.draft.capture_fields.map((f) => <li key={f.key}>{f.label}</li>)}</ul>
              {result.draft.facts.length > 0 && <><h3>Facts</h3><ul className="bullets">{result.draft.facts.map((f) => <li key={f.body}>{f.body}</li>)}</ul></>}
              <h3>Rules</h3>
              <ul className="bullets">{result.draft.rules.map((r) => <li key={r.body}>{r.body}</li>)}</ul>
              <p className="muted small">The shared KONU rules (no final prices, no guaranteed returns) always apply on top.</p>
            </div>
          </div>
          <div className="row between wizard-foot">
            <button type="button" className="btn" onClick={() => setStep(2)}><ArrowLeft size={16} aria-hidden="true" />Back</button>
            <div className="row">
              <button type="button" className="btn" disabled={busy !== null} onClick={() => void generate()}>Write again</button>
              <button type="button" className="btn btn-primary" disabled={busy !== null || !result.draft.name.trim()} onClick={() => void save()}>{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
