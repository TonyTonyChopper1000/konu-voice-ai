// One agent: header with the switches that matter, and eight tabs.
import { Bot, Check, Circle, Copy, History, MessageSquare, Phone, RotateCcw, Send, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Empty, Failed, Loading } from '../../app/states'
import { ConfirmButton, Drawer, Field, SaveBar, Switch, useAction, useDraft } from '../../app/ui'
import { agentAi } from '../../lib/agentAi'
import {
  archiveAgent, duplicateAgent, previewCompiled, publishAgent, restoreVersion, saveVersion, setAgentProjects, setTakingCalls, updateAgent, updateScript, useAgentDetail, useAgentMinutes, useAgentRefresh, useProjects,
  type AgentDetail as Detail,
} from '../../lib/agents'
import { JOB_NAME, STATUS_NAME } from '../../lib/db'
import { ago, showDateTime } from '../../lib/format'
import { useOnline } from '../../lib/queries'
import { go, Link } from '../../lib/router'
import { voiceName } from '../../lib/voices'
import { fill, LANGUAGE_NAME, type Job, type RuntimePayload } from '../../../supabase/functions/_shared/compile'
import { TestCall } from '../../app/TestCall'
import { ActionsTab, JobTab, OutcomesTab, ScriptTab, TrainingTab, VoiceTab } from './AgentTabs'
import { TestsTab } from './TestsTab'

export const TABS = [
  { id: 'overview', name: 'Overview' }, { id: 'job', name: 'Job' }, { id: 'script', name: 'Script' }, { id: 'training', name: 'Training' },
  { id: 'actions', name: 'Actions' }, { id: 'outcomes', name: 'Outcomes' }, { id: 'voice', name: 'Voice' }, { id: 'tests', name: 'Tests' }, { id: 'settings', name: 'Settings' },
] as const
export type TabId = (typeof TABS)[number]['id']

export function AgentDetailPage({ id, tab }: { id: string; tab?: string }) {
  const online = useOnline()
  const detail = useAgentDetail(id)
  const [rehearse, setRehearse] = useState(false)
  if (!online) return <div className="page"><Empty icon={Bot} title="Not connected" text="Sign in to see this agent." /></div>
  if (detail.isPending) return <div className="page"><Loading rows={6} /></div>
  if (detail.isError) return <div className="page"><Failed what="this agent" retry={() => detail.refetch()} /></div>
  const d = detail.data
  if (!d || d.agent.status === 'archived') return <div className="page"><Empty icon={Bot} title="No such agent" text="It may have been archived." action={<Link to="/agents" className="btn">All agents</Link>} /></div>
  const current: TabId = (TABS.find((t) => t.id === tab)?.id ?? 'overview')

  return (
    <div className="page">
      <AgentHeader d={d} onRehearse={() => setRehearse(true)} />
      <nav className="tabs tabs-page" aria-label="Agent sections">
        {TABS.map((t) => <Link key={t.id} to={`/agents/${id}/${t.id}`} current={t.id === current} stay>{t.name}</Link>)}
      </nav>
      <div className="tab-body">
        {current === 'overview' && <Overview d={d} onRehearse={() => setRehearse(true)} />}
        {current === 'job' && <JobTab d={d} />}
        {current === 'script' && <ScriptTab d={d} />}
        {current === 'training' && <TrainingTab d={d} onTry={() => setRehearse(true)} />}
        {current === 'actions' && <ActionsTab d={d} />}
        {current === 'outcomes' && <OutcomesTab d={d} />}
        {current === 'voice' && <VoiceTab d={d} />}
        {current === 'tests' && <TestsTab d={d} />}
        {current === 'settings' && <SettingsTab d={d} />}
      </div>
      {rehearse && <Rehearse d={d} onClose={() => setRehearse(false)} />}
    </div>
  )
}

function AgentHeader({ d, onRehearse }: { d: Detail; onRehearse: () => void }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const minutes = useAgentMinutes(a.id)
  const { busy, run } = useAction()
  const live = a.status === 'live' && a.taking_calls
  const [testing, setTesting] = useState(false)
  return (
    <header className="page-head agent-head">
      {testing && <TestCall agent={a} onClose={() => setTesting(false)} />}
      <div>
        <p className="crumb"><Link to="/agents">AI agents</Link></p>
        <h1>{a.name} <span className="badge" data-status={a.status}>{live ? 'Live' : STATUS_NAME[a.status]}</span></h1>
        <p>{a.role ? `${a.role} · ` : ''}{JOB_NAME[a.job]} · v{a.published_version ?? 0} live{minutes.data ? ` · ${minutes.data.minutes} min used` : ''}</p>
      </div>
      <div className="head-actions">
        <Switch label="Taking calls" checked={live} disabled={busy !== null || a.published_version == null}
          hint={a.published_version == null ? 'Publish first' : undefined}
          onChange={(on) => void run('take', async () => { await setTakingCalls(a, on); refresh(a.id) }, on ? 'Taking calls' : 'Paused: no new calls')} />
        <button type="button" className="btn" onClick={onRehearse}><MessageSquare size={16} aria-hidden="true" />Rehearse</button>
        <button type="button" className="btn" onClick={() => setTesting(true)}><Phone size={16} aria-hidden="true" />Test call</button>
        <button type="button" className="btn btn-primary" disabled={busy !== null}
          onClick={() => void run('pub', async () => { const v = await publishAgent(a.id, 'Published from the console'); refresh(a.id); return v }, 'Published. New calls use this version.')}>
          <Send size={16} aria-hidden="true" />{busy === 'pub' ? 'Publishing…' : 'Publish'}
        </button>
      </div>
      {d.dirty && a.published_version != null && <p className="draft-banner" role="status">You have changes callers do not hear yet. Publish to make them live.</p>}
    </header>
  )
}

// ---------------------------------------------------------------- overview

function Overview({ d, onRehearse }: { d: Detail; onRehearse: () => void }) {
  const a = d.agent
  const projects = useProjects()
  const names = (projects.data ?? []).filter((p) => d.project_ids.includes(p.id)).map((p) => p.name)
  const checks: { ok: boolean; text: string; to: TabId; action?: ReactNode }[] = [
    { ok: d.project_ids.length > 0, text: 'Linked to at least one project', to: 'settings' },
    { ok: Boolean(d.script.opening_line.trim()) && d.script.steps.length >= 2, text: 'Opening line and at least two steps', to: 'script' },
    { ok: d.fields.length > 0, text: 'Knows what to collect', to: 'outcomes' },
    { ok: Boolean(a.voice?.voice_id), text: 'Voice chosen', to: 'voice' },
    ...(a.job === 'inbound' ? [{ ok: Boolean(a.number_id), text: 'Has a KONU number to answer', to: 'job' as TabId }] : []),
    { ok: Boolean(a.config?.last_rehearsed_at), text: 'Rehearsed at least once', to: 'overview', action: <button type="button" className="link" onClick={onRehearse}>Rehearse now</button> },
    { ok: a.published_version != null, text: 'Published', to: 'overview' },
  ]
  const done = checks.filter((c) => c.ok).length
  return (
    <div className="two-col">
      <section className="part panel">
        <h2>Go-live checklist <span className="muted">{done} of {checks.length}</span></h2>
        <ul className="checklist">
          {checks.map((c) => (
            <li key={c.text} data-ok={c.ok || undefined}>
              {c.ok ? <Check size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}
              <span>{c.text}</span>
              {!c.ok && (c.action ?? (c.to !== 'overview' && <Link to={`/agents/${a.id}/${c.to}`} className="link" stay>Fix</Link>))}
            </li>
          ))}
        </ul>
      </section>
      <section className="part panel">
        <h2>About</h2>
        <p>{a.description || <span className="muted">No description yet.</span>}</p>
        <dl className="kv">
          <div><dt>Job</dt><dd>{JOB_NAME[a.job]}</dd></div>
          <div><dt>Projects</dt><dd>{names.join(', ') || '—'}</dd></div>
          <div><dt>Languages</dt><dd>{[a.primary_language, ...a.languages.filter((l) => l !== a.primary_language)].map((l) => LANGUAGE_NAME[l] ?? l).join(' · ')}</dd></div>
          <div><dt>Voice</dt><dd>{voiceName(a.voice?.provider, a.voice?.voice_id)} ({a.voice?.provider})</dd></div>
          <div><dt>Saved versions</dt><dd>{d.versions.length}{d.versions[0] ? `, last ${ago(d.versions[0].created_at)}` : ''}</dd></div>
        </dl>
        <h3>Opening line</h3>
        <p className="quote">{d.script.opening_line || '—'}</p>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------- settings

function SettingsTab({ d }: { d: Detail }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const { busy, run } = useAction()
  const projects = useProjects()
  const [basics, setBasics, basicsChanged] = useDraft({ name: a.name, role: a.role ?? '', description: a.description ?? '' })
  const [cfg, setCfg, cfgChanged] = useDraft(a.config ?? {})
  const [links, setLinks, linksChanged] = useDraft(d.project_ids)
  const [raw, setRaw, rawChanged] = useDraft(d.script.raw_prompt ?? '')

  const save = () => run('save', async () => {
    if (basicsChanged || cfgChanged) await updateAgent(a.id, { name: basics.name.trim() || a.name, role: basics.role || null, description: basics.description || null, config: cfg })
    if (linksChanged) await setAgentProjects(a.id, links)
    if (rawChanged) await updateScript(a.id, { raw_prompt: raw || null })
    refresh(a.id)
  }, 'Settings saved')

  const switchJob = (job: Job) => run('job', async () => {
    if (a.taking_calls) await setTakingCalls(a, false)
    await updateAgent(a.id, { job })
    await saveVersion(a.id, { publish: false, note: `Job changed to ${JOB_NAME[job]}` })
    refresh(a.id)
  }, `Now a ${JOB_NAME[job].toLowerCase()}. It is paused: check the Job tab, then publish.`)

  const changed = basicsChanged || cfgChanged || linksChanged || rawChanged
  return (
    <div className="stack">
      <section className="part panel form-grid">
        <h2 className="is-wide">Basics</h2>
        <Field label="Name">{(id) => <input id={id} value={basics.name} onChange={(e) => setBasics({ ...basics, name: e.target.value })} />}</Field>
        <Field label="Role" hint="How it introduces itself, e.g. sales receptionist">{(id) => <input id={id} value={basics.role} onChange={(e) => setBasics({ ...basics, role: e.target.value })} />}</Field>
        <Field label="Description" wide>{(id) => <textarea id={id} rows={3} value={basics.description} onChange={(e) => setBasics({ ...basics, description: e.target.value })} />}</Field>
        <fieldset className="is-wide">
          <legend>Projects</legend>
          <div className="choice-row">
            {(projects.data ?? []).map((p) => (
              <label key={p.id} className="check"><input type="checkbox" checked={links.includes(p.id)} onChange={(e) => setLinks(e.target.checked ? [...links, p.id] : links.filter((x) => x !== p.id))} />{p.name}{p.status === 'sold_out' ? ' (sold out)' : ''}</label>
            ))}
          </div>
        </fieldset>
      </section>

      <section className="part panel form-grid">
        <h2 className="is-wide">On every call</h2>
        <Switch label="Say the call is recorded" checked={cfg.recording_notice ?? true} onChange={(v) => setCfg({ ...cfg, recording_notice: v })} />
        <Switch label="Say it is an AI assistant" hint="Recommended. The wording is set in Settings." checked={cfg.ai_disclosure ?? true} onChange={(v) => setCfg({ ...cfg, ai_disclosure: v })} />
        <Field label="Longest call (minutes)">{(id) => <input id={id} type="number" min={1} max={30} value={Math.round((cfg.max_call_s ?? 600) / 60)} onChange={(e) => setCfg({ ...cfg, max_call_s: Math.max(60, Number(e.target.value) * 60) })} />}</Field>
        <Field label="Wrap-up line" hint="Said when the time is nearly up">{(id) => <input id={id} value={cfg.wrap_up_line ?? ''} onChange={(e) => setCfg({ ...cfg, wrap_up_line: e.target.value })} placeholder="I will ask our team to call you back with the rest." />}</Field>
        <Switch label="Say a message and end" hint="For holidays or outages: plays one message and hangs up, nothing else." checked={cfg.say_and_end?.enabled ?? false} onChange={(v) => setCfg({ ...cfg, say_and_end: { ...cfg.say_and_end, enabled: v } })} />
        {cfg.say_and_end?.enabled && <Field label="Message">{(id) => <input id={id} value={cfg.say_and_end?.message ?? ''} onChange={(e) => setCfg({ ...cfg, say_and_end: { enabled: true, message: e.target.value } })} />}</Field>}
      </section>

      <section className="part panel form-grid">
        <h2 className="is-wide">Raw prompt</h2>
        <Switch label="Write the prompt by hand" hint="For experts. The script steps are then ignored; facts, rules and compliance lines are still added." checked={cfg.raw_prompt_mode ?? false} onChange={(v) => setCfg({ ...cfg, raw_prompt_mode: v })} />
        {cfg.raw_prompt_mode && <Field label="Prompt" wide>{(id) => <textarea id={id} rows={10} className="mono" value={raw} onChange={(e) => setRaw(e.target.value)} />}</Field>}
      </section>

      <SaveBar show={changed} busy={busy === 'save'} onSave={() => void save()} />

      <section className="part panel">
        <h2>Job</h2>
        <p className="muted">Changing the job pauses the agent and saves a version, so nothing changes for callers until you publish again.</p>
        <div className="row">
          {(Object.keys(JOB_NAME) as Job[]).filter((j) => j !== a.job).map((j) => (
            <ConfirmButton key={j} confirm={`Switch to ${JOB_NAME[j]}?`} disabled={busy !== null} onConfirm={() => void switchJob(j)}>Make it a {JOB_NAME[j].toLowerCase()}</ConfirmButton>
          ))}
        </div>
      </section>

      <Versions d={d} />

      <section className="part panel">
        <h2>Copy or archive</h2>
        <div className="row">
          <button type="button" className="btn" disabled={busy !== null} onClick={() => void run('dup', async () => { const id = await duplicateAgent(a.id); refresh(); go(`/agents/${id}`) }, 'Copied as a new draft')}><Copy size={16} aria-hidden="true" />Duplicate</button>
          <ConfirmButton confirm="Archive: stops all calls" disabled={busy !== null} onConfirm={() => void run('arch', async () => { await archiveAgent(a.id); refresh(); go('/agents') }, `${a.name} archived`)}><Trash2 size={16} aria-hidden="true" />Archive</ConfirmButton>
        </div>
      </section>
    </div>
  )
}

function Versions({ d }: { d: Detail }) {
  const refresh = useAgentRefresh()
  const { busy, run } = useAction()
  const a = d.agent
  return (
    <section className="part panel">
      <h2><History size={17} aria-hidden="true" /> Version history</h2>
      {d.versions.length === 0 ? <p className="muted">No versions yet. Publishing saves version 1.</p> : (
        <table className="table">
          <thead><tr><th>Version</th><th>Note</th><th>Saved</th><th><span className="sr-only">Restore</span></th></tr></thead>
          <tbody>
            {d.versions.map((v) => (
              <tr key={v.id}>
                <td>v{v.version} {v.version === a.published_version && <span className="badge" data-status="live">Live</span>}</td>
                <td>{v.note ?? '—'}</td>
                <td title={showDateTime(v.created_at)}>{ago(v.created_at)}{v.created_by ? ` · ${v.created_by}` : ''}</td>
                <td className="end">
                  <ConfirmButton className="btn btn-small" confirm="Restore into the draft?" disabled={busy !== null}
                    onConfirm={() => void run('restore', async () => { await restoreVersion(a.id, v.version); refresh(a.id) }, `v${v.version} restored into the draft. Publish to make it live.`)}>
                    <RotateCcw size={14} aria-hidden="true" />Restore
                  </ConfirmButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- rehearse

type Line = { role: 'user' | 'assistant'; content: string }

function Rehearse({ d, onClose }: { d: Detail; onClose: () => void }) {
  const a = d.agent
  const refresh = useAgentRefresh()
  const [compiled, setCompiled] = useState<RuntimePayload | null>(null)
  const [problem, setProblem] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [text, setText] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [captured, setCaptured] = useState<Record<string, string>>({})
  const [outcome, setOutcome] = useState<string | null>(null)
  const [ended, setEnded] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const marked = useRef(false)

  useEffect(() => {
    let live = true
    previewCompiled(a.id).then((c) => {
      if (!live) return
      // The call engine fills {name}, {project} and the rest from the lead; a rehearsal uses sample values.
      const sample = { name: 'Ravi', agent_name: a.name, project: c.projects[0]?.name ?? 'our project', source: 'Facebook', budget: '₹1.5 Cr', visit_time: '11 am' }
      const filled = { ...c, opening_line: fill(c.opening_line, sample), system_prompt: fill(c.system_prompt, sample) }
      setCompiled(filled)
      setLines([{ role: 'assistant', content: filled.opening_line || 'Hello?' }])
    }).catch((e: unknown) => live && setProblem(e instanceof Error ? e.message : String(e)))
    return () => { live = false }
  }, [a.id])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [lines])

  const send = async () => {
    const message = text.trim()
    if (!message || !compiled || waiting) return
    setText('')
    const history = lines
    setLines([...history, { role: 'user', content: message }])
    setWaiting(true)
    // The opening line was said by the agent before the caller spoke; it goes in the history after a placeholder hello.
    const res = await agentAi('chat', { system_prompt: compiled.system_prompt, message, history: [{ role: 'user', content: '(The call connects.)' }, ...history] })
    setWaiting(false)
    if (!res.ok) { setProblem(res.error); return }
    setLines((xs) => [...xs, { role: 'assistant', content: res.data.reply }])
    setCaptured((c) => ({ ...c, ...Object.fromEntries(res.data.captured.map((x) => [x.key, x.value])) }))
    if (res.data.outcome) setOutcome(res.data.outcome)
    if (res.data.end_call) setEnded(true)
    if (!marked.current) {
      marked.current = true
      void updateAgent(a.id, { config: { ...a.config, last_rehearsed_at: new Date().toISOString() } }).then(() => refresh(a.id))
    }
  }

  const restart = () => { setLines(compiled ? [{ role: 'assistant', content: compiled.opening_line }] : []); setCaptured({}); setOutcome(null); setEnded(false); setProblem('') }

  return (
    <Drawer title={`Rehearse ${a.name}`} onClose={onClose} wide foot={
      <form className="chat-form" onSubmit={(e) => { e.preventDefault(); void send() }}>
        <label className="sr-only" htmlFor="rehearse-text">You, as the caller</label>
        <input id="rehearse-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={ended ? 'The agent ended the call' : 'Talk as the caller…'} disabled={!compiled || ended} autoComplete="off" />
        <button type="submit" className="btn btn-primary" disabled={!compiled || waiting || ended || !text.trim()}><Send size={16} aria-hidden="true" /><span className="sr-only">Send</span></button>
      </form>
    }>
      <p className="muted small">You play the caller; the KONU assistant plays the agent from its current draft (not the published version). Typed, not spoken: voice and timing are tested with a real test call.</p>
      {problem && <p className="notice-line bad" role="alert"><X size={15} aria-hidden="true" /> {problem}</p>}
      <div className="chat" aria-live="polite">
        {lines.map((l, i) => <p key={i} className="bubble" data-who={l.role}>{l.content}</p>)}
        {waiting && <p className="bubble" data-who="assistant"><span className="typing" aria-label="Typing"><i /><i /><i /></span></p>}
        {ended && <p className="chat-note">Call ended{outcome ? ` · outcome: ${outcome}` : ''}</p>}
        <div ref={end} />
      </div>
      {(Object.keys(captured).length > 0 || outcome) && (
        <section className="captured">
          <h3>Captured</h3>
          <dl className="kv">{Object.entries(captured).map(([k, v]) => <div key={k}><dt>{d.fields.find((f) => f.key === k)?.label ?? k}</dt><dd>{v}</dd></div>)}</dl>
        </section>
      )}
      <div className="row">
        <button type="button" className="btn btn-small" onClick={restart}><RotateCcw size={14} aria-hidden="true" />Start over</button>
        {compiled && <details className="prompt-peek"><summary>See the compiled prompt</summary><pre>{compiled.system_prompt}</pre></details>}
      </div>
    </Drawer>
  )
}
