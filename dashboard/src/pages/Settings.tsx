// Settings: how KONU Voice behaves everywhere. Calling rules, compliance wording, notifications,
// caller memory, the do-not-call list, the rules every agent follows, and who can sign in.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Bell, Brain, Download, Palette, Plus, Scale, Search, ShieldCheck, Trash2, Upload, Users, Wrench } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Pager } from '../app/calls'
import { EngineConnection, EngineEvents } from '../app/Engine'
import { SectionHead, Why } from '../app/kit'
import { Empty, Failed, Loading } from '../app/states'
import { ConfirmButton, Field, SaveBar, Switch, useAction, useDraft, useToast } from '../app/ui'
import { setDisplayName, useStoredName } from '../lib/displayName'
import { ago, showDateTime } from '../lib/format'
import { setMotionPref, useMotionPref, type MotionPref } from '../lib/motionPref'
import { showPhone } from '../lib/phone'
import { useOnline } from '../lib/queries'
import { go } from '../lib/router'
import { downloadCsv } from '../lib/results'
import { anyE164 } from '../lib/calls'
import { parseCsv } from '../lib/sheet'
import { supabase } from '../lib/supabase'
import { LANGUAGE_NAME } from '../../supabase/functions/_shared/compile'

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

type SettingsRow = {
  business_name: string; default_language: string; timezone: string; calling_window_start: string; calling_window_end: string; no_sundays: boolean
  quiet_hours: { start?: string; end?: string }; max_concurrent_lines: number; recording_retention_days: number; consent_text: string; ai_disclosure_text: string
  notification_matrix: Record<string, boolean>; caller_memory_enabled: boolean; missed_call_callback: boolean; promo_calling_ready: boolean
}
const NOTIFY: { kind: string; name: string; hint: string }[] = [
  { kind: 'hot_lead', name: 'Hot lead', hint: 'A call ended qualified.' },
  { kind: 'visit_booked', name: 'Site visit booked', hint: 'An agent booked a visit.' },
  { kind: 'callback_requested', name: 'Callback requested', hint: 'Someone asked to be called back.' },
  { kind: 'campaign_finished', name: 'Campaign finished', hint: 'Everyone on a campaign was tried.' },
  { kind: 'agent_struggling', name: 'Agent struggling', hint: 'Most of an agent\'s answered calls went badly yesterday.' },
  { kind: 'handover_failed', name: 'Handover did not connect', hint: 'An agent tried to pass a caller to a person and nobody picked up.' },
  { kind: 'follow_up_overdue', name: 'Follow-up overdue', hint: 'A follow-up is more than an hour late.' },
  { kind: 'n8n_failure', name: 'Automation problem', hint: 'A connected workflow reported an error.' },
  { kind: 'morning_brief', name: 'Morning brief', hint: 'Yesterday\'s numbers at 9:00 IST.' },
  { kind: 'system', name: 'System notes', hint: 'For example a campaign paused because its agent went offline.' },
]
const hhmm = (t: string | undefined) => (t ?? '').slice(0, 5)

const TABS = [
  { id: 'calling', name: 'Calling rules' },
  { id: 'scripts', name: 'Scripts & recordings' },
  { id: 'notifications', name: 'Notifications' },
  { id: 'memory', name: 'Caller memory' },
  { id: 'dnc', name: 'Do-not-call' },
  { id: 'rules', name: 'Agent rules' },
  { id: 'access', name: 'Access' },
  { id: 'appearance', name: 'Appearance' },
  { id: 'advanced', name: 'Advanced' },
] as const
type Tab = (typeof TABS)[number]['id']
const isTab = (t: string): t is Tab => TABS.some((x) => x.id === t)

export function SettingsPage() {
  const online = useOnline()
  const [tab, setTab] = useState<Tab>(() => { const h = window.location.hash.slice(1); return isTab(h) ? h : 'calling' })
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1); if (isTab(h)) setTab(h) }
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [])
  const pick = (t: Tab) => { setTab(t); if (import.meta.env.MODE !== 'preview') window.history.replaceState(null, '', `#${t}`) }
  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p>How KONU Voice behaves everywhere: when agents may call, what they must say, what reaches the bell, and who is never called.</p>
        </div>
      </header>
      {!online ? <section className="part"><Empty icon={Scale} title="Not connected" text="Sign in to change settings." /></section> : (
        <div className="settings-layout">
          <nav className="settings-nav" aria-label="Settings sections">
            <ul>{TABS.map((t) => <li key={t.id}><button type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => pick(t.id)}>{t.name}</button></li>)}</ul>
          </nav>
          <div className="settings-body">
            <General tab={tab} />
            {tab === 'dnc' && <DncList />}
            {tab === 'rules' && <GlobalRules />}
            {tab === 'access' && <Admins />}
            {tab === 'appearance' && <Appearance />}
            {tab === 'advanced' && <Advanced />}
          </div>
        </div>
      )}
    </div>
  )
}

const MOTION: { id: MotionPref; name: string; hint: string }[] = [
  { id: 'system', name: 'Follow this device', hint: 'Gentle when the device asks for less motion, full otherwise.' },
  { id: 'full', name: 'Full', hint: 'Every animation.' },
  { id: 'reduced', name: 'Reduced', hint: 'Slower and smaller: fades instead of movement.' },
  { id: 'off', name: 'Off', hint: 'Nothing moves.' },
]

function Appearance() {
  const pref = useMotionPref()
  const stored = useStoredName()
  const [name, setName] = useState(stored)
  return (
    <section className="part panel" aria-labelledby="look-h">
      <SectionHead id="look-h" icon={Palette} title="Appearance" />
      <fieldset className="field">
        <legend>Motion</legend>
        <div className="seg seg-wrap" role="radiogroup" aria-label="Motion">
          {MOTION.map((m) => (
            <label key={m.id} title={m.hint}><input type="radio" name="motion" checked={pref === m.id} onChange={() => setMotionPref(m.id)} />{m.name}</label>
          ))}
        </div>
        <small className="muted">{MOTION.find((m) => m.id === pref)?.hint} Saved on this device.</small>
      </fieldset>
      <form className="field top-gap" onSubmit={(e) => { e.preventDefault(); setDisplayName(name) }}>
        <label htmlFor="display-name">Your name</label>
        <div className="row">
          <input id="display-name" className="grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sai" autoComplete="given-name" />
          <button type="submit" className="btn" disabled={name.trim() === stored}>Save</button>
        </div>
        <small className="muted">Home greets you by this name. Saved on this device.</small>
      </form>
    </section>
  )
}

function Advanced() {
  return (
    <>
      <section className="part panel" aria-labelledby="adv-h">
        <SectionHead id="adv-h" icon={Wrench} title="Advanced (developer)" />
        <p className="muted">Settings for KONU's developer. Nothing here needs changing day to day.</p>
        <details className="advanced-box">
          <summary>Calling engine connection</summary>
          <EngineConnection />
          <EngineEvents />
        </details>
      </section>
    </>
  )
}

function General({ tab }: { tab: Tab }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { busy, run } = useAction()
  const q = useQuery({ queryKey: ['settings'], queryFn: async () => must(await supabase.from('settings').select('*').eq('id', 1).single()) as SettingsRow })
  const s = q.data
  const start = s ? {
    business_name: s.business_name, default_language: s.default_language, start: hhmm(s.calling_window_start), end: hhmm(s.calling_window_end), no_sundays: s.no_sundays,
    quiet_start: hhmm(s.quiet_hours?.start), quiet_end: hhmm(s.quiet_hours?.end), lines: s.max_concurrent_lines, retention: s.recording_retention_days,
    consent: s.consent_text, disclosure: s.ai_disclosure_text, matrix: s.notification_matrix ?? {}, memory: s.caller_memory_enabled, missed: s.missed_call_callback ?? true, promo: s.promo_calling_ready ?? false,
  } : null
  const [d, setD, changed] = useDraft(start)
  const [forget, setForget] = useState('')
  const mine = tab === 'calling' || tab === 'scripts' || tab === 'notifications' || tab === 'memory'
  if (q.isPending || !d) return mine ? <section className="part"><Loading rows={6} /></section> : null
  if (q.isError) return mine ? <section className="part"><Failed what="the settings" retry={() => q.refetch()} /></section> : null
  const set = (patch: Partial<NonNullable<typeof d>>) => setD({ ...d, ...patch })

  const save = () => run('save', async () => {
    if (d.end <= d.start) throw new Error('The calling window must end after it starts.')
    if (!d.consent.trim() || !d.disclosure.trim()) throw new Error('The recording notice and AI disclosure cannot be empty.')
    must(await supabase.from('settings').update({
      business_name: d.business_name.trim() || 'KONU', default_language: d.default_language, calling_window_start: d.start, calling_window_end: d.end, no_sundays: d.no_sundays,
      quiet_hours: { start: d.quiet_start, end: d.quiet_end }, max_concurrent_lines: d.lines, recording_retention_days: Math.max(1, d.retention),
      consent_text: d.consent.trim(), ai_disclosure_text: d.disclosure.trim(), notification_matrix: d.matrix, caller_memory_enabled: d.memory, missed_call_callback: d.missed, promo_calling_ready: d.promo,
    }).eq('id', 1))
    await qc.invalidateQueries({ queryKey: ['settings'] })
  }, 'Settings saved. Agents use the new wording from their next publish.')

  return (
    <>
      <section className="part panel form-grid" aria-labelledby="calling-h" hidden={tab !== 'calling'}>
        <h2 id="calling-h" className="is-wide"><Scale size={17} aria-hidden="true" /> Calling rules</h2>
        <Field label="Business name" hint="How agents say who they call for.">{(id) => <input id={id} value={d.business_name} onChange={(e) => set({ business_name: e.target.value })} />}</Field>
        <Field label="Default language for new agents">{(id) => (
          <select id={id} value={d.default_language} onChange={(e) => set({ default_language: e.target.value })}>{Object.entries(LANGUAGE_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        )}</Field>
        <Field label="Outgoing calls from (IST)" hint="No outgoing call, retry or campaign call starts outside this window. Test calls are exempt.">{(id) => <input id={id} type="time" value={d.start} onChange={(e) => set({ start: e.target.value })} />}</Field>
        <Field label="Until">{(id) => <input id={id} type="time" value={d.end} onChange={(e) => set({ end: e.target.value })} />}</Field>
        <Switch label="No outgoing calls on Sundays" checked={d.no_sundays} onChange={(v) => set({ no_sundays: v })} />
        <Switch label="Call back missed incoming calls" checked={d.missed} onChange={(v) => set({ missed: v })} />
        <Field label="Lines in use at once" hint="Inbound and outbound together.">{(id) => (
          <div className="range-wrap" style={{ ['--v' as string]: (d.lines - 1) / 3 }}>
            <input id={id} type="range" min={1} max={4} value={d.lines} onChange={(e) => set({ lines: Number(e.target.value) })} aria-valuetext={`${d.lines} of 4 lines`} />
            <output htmlFor={id} className="range-badge num" aria-hidden="true">{d.lines}</output>
          </div>
        )}</Field>
        <Switch label="Promotional calling is set up" hint="A registered 140-series number and DLT registration are in place. Until then, campaigns can only call people who enquired; promotional campaigns cannot start." checked={d.promo} onChange={(v) => set({ promo: v })} />
        <Field label="Quiet hours from" hint="No WhatsApp follow-ups go out in this time.">{(id) => <input id={id} type="time" value={d.quiet_start} onChange={(e) => set({ quiet_start: e.target.value })} />}</Field>
        <Field label="Quiet hours until">{(id) => <input id={id} type="time" value={d.quiet_end} onChange={(e) => set({ quiet_end: e.target.value })} />}</Field>
      </section>

      <section className="part panel form-grid" aria-labelledby="comp-h" hidden={tab !== 'scripts'}>
        <h2 id="comp-h" className="is-wide"><ShieldCheck size={17} aria-hidden="true" /> What agents must say, and recordings</h2>
        <Field label="Recording notice" wide>{(id) => <input id={id} value={d.consent} onChange={(e) => set({ consent: e.target.value })} />}</Field>
        <Field label="AI disclosure" hint="Said near the start of every call by agents that have AI disclosure on (the default)." wide>{(id) => <input id={id} value={d.disclosure} onChange={(e) => set({ disclosure: e.target.value })} />}</Field>
        <Field label="Keep recording links for (days)" hint="Older calls keep their summary and transcript; the recording link is removed every night.">{(id) => <input id={id} type="number" min={1} max={3650} value={d.retention} onChange={(e) => set({ retention: Number(e.target.value) })} />}</Field>
      </section>

      <section className="part panel" aria-labelledby="notify-h" hidden={tab !== 'notifications'}>
        <h2 id="notify-h"><Bell size={17} aria-hidden="true" /> What reaches the bell</h2>
        <div className="notify-grid">
          {NOTIFY.map((n) => <Switch key={n.kind} label={n.name} hint={n.hint} checked={d.matrix[n.kind] !== false} onChange={(v) => set({ matrix: { ...d.matrix, [n.kind]: v } })} />)}
        </div>
      </section>

      <section className="part panel form-grid" aria-labelledby="memory-h" hidden={tab !== 'memory'}>
        <h2 id="memory-h" className="is-wide"><Brain size={17} aria-hidden="true" /> Caller memory</h2>
        <Switch label="Remember callers between calls" hint="Agents get a short summary of the last conversation when the same number calls or is called again." checked={d.memory} onChange={(v) => set({ memory: v })} />
        <form className="row" onSubmit={(e) => { e.preventDefault(); const p = anyE164(forget); if (!p) { toast('Enter a valid phone number.', 'bad'); return } void run('forget', async () => { must(await supabase.rpc('forget_caller', { p_phone: p })); setForget('') }, `Forgot ${showPhone(p)}`) }}>
          <label htmlFor="forget" className="sr-only">Forget a caller</label>
          <input id="forget" className="grow" type="tel" value={forget} onChange={(e) => setForget(e.target.value)} placeholder="Forget one caller: phone number" />
          <Why why={!forget.trim() && 'Type a number first'}><button type="submit" className="btn" disabled={!forget.trim() || busy !== null}>Forget</button></Why>
        </form>
      </section>
      <SaveBar show={changed} busy={busy === 'save'} onSave={() => void save()} onReset={() => setD(start)} />
    </>
  )
}

type DncRow = { phone: string; reason: string | null; source: string; added_at: string }
const SOURCE: Record<string, string> = { manual: 'Added here', upload: 'Uploaded', call_opt_out: 'Asked on a call', whatsapp_opt_out: 'Asked on WhatsApp', trai: 'TRAI DND' }
const PAGE = 50

function DncList() {
  const qc = useQueryClient()
  const toast = useToast()
  const { busy, run } = useAction()
  const file = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(0)
  const [phone, setPhone] = useState('')
  const [reason, setReason] = useState('')
  useEffect(() => { const t = setTimeout(() => { setTerm(q.replace(/\D/g, '')); setPage(0) }, 300); return () => clearTimeout(t) }, [q])
  const list = useQuery({
    queryKey: ['dnc', term, page],
    queryFn: async () => {
      let x = supabase.from('dnc').select('phone, reason, source, added_at', { count: 'exact' })
      if (term.length >= 3) x = x.like('phone', `%${term}%`)
      const { data, error, count } = await x.order('added_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
      if (error) throw new Error(error.message)
      return { rows: data as DncRow[], total: count ?? 0 }
    },
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ['dnc'] })

  const add = () => run('add', async () => {
    const p = anyE164(phone)
    if (!p) throw new Error('Enter a valid phone number.')
    must(await supabase.from('dnc').upsert({ phone: p, reason: reason.trim() || null, source: 'manual' }, { onConflict: 'phone', ignoreDuplicates: true }))
    setPhone(''); setReason(''); await refresh()
  }, 'Added: no agent will call this number')

  const upload = (f: File) => run('upload', async () => {
    const rows = parseCsv(await f.text())
    const phones = [...new Set(rows.flatMap((r) => r).map((c) => anyE164(c)).filter((p): p is string => Boolean(p)))]
    if (!phones.length) throw new Error('No phone numbers found in that file.')
    for (let i = 0; i < phones.length; i += 500) {
      must(await supabase.from('dnc').upsert(phones.slice(i, i + 500).map((p) => ({ phone: p, reason: `Uploaded from ${f.name}`, source: 'upload' })), { onConflict: 'phone', ignoreDuplicates: true }))
    }
    await refresh()
    toast(`${phones.length} number${phones.length === 1 ? '' : 's'} on the do-not-call list`)
  })

  const exportAll = () => run('csv', async () => {
    const rows = must(await supabase.from('dnc').select('phone, reason, source, added_at').order('added_at', { ascending: false }).range(0, 49999)) as DncRow[]
    downloadCsv('konu-do-not-call.csv', ['Phone', 'Reason', 'Source', 'Added (IST)'], rows.map((r) => [r.phone, r.reason, SOURCE[r.source] ?? r.source, showDateTime(r.added_at)]))
  })

  return (
    <section className="part panel flush-x" aria-labelledby="dnc-h">
      <div className="pad-x"><SectionHead id="dnc-h" icon={Ban} title="Do-not-call list" count={list.data?.total} actions={<>
          <input ref={file} type="file" accept=".csv,.txt,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f) }} />
          <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => file.current?.click()}><Upload size={14} aria-hidden="true" />{busy === 'upload' ? 'Adding…' : 'Upload CSV'}</button>
          <Why why={!list.data?.total && 'Nothing to export yet'}><button type="button" className="btn btn-small" disabled={busy !== null || !list.data?.total} onClick={() => void exportAll()}><Download size={14} aria-hidden="true" />Export</button></Why>
        </>} /></div>
      <p className="muted small pad-x">Nobody on this list is ever called: campaigns skip them, queued calls are cancelled, and the database refuses to dial them. People who say stop on a call or on WhatsApp are added automatically.</p>
      <form className="row pad-x" onSubmit={(e) => { e.preventDefault(); void add() }}>
        <label htmlFor="dnc-phone" className="sr-only">Phone number</label>
        <input id="dnc-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number" className="dnc-phone" />
        <label htmlFor="dnc-reason" className="sr-only">Reason</label>
        <input id="dnc-reason" className="grow" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" />
        <Why why={!phone.trim() && 'Type a number first'}><button type="submit" className="btn btn-primary" disabled={!phone.trim() || busy !== null}><Plus size={14} aria-hidden="true" />Add</button></Why>
      </form>
      {(list.data?.total || term) ? <div className="pad-x top-gap"><label className="search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search the list</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by number" /></label></div> : null}
      {list.isPending ? <Loading rows={3} /> : list.isError ? <Failed what="the list" retry={() => list.refetch()} />
        : list.data.total === 0 ? (term ? <p className="muted pad-x top-gap">No number matches.</p> : <Empty size="inline" icon={Ban} title="Nobody on the list yet" text="Numbers added here, uploaded, or that say stop on a call or WhatsApp are never called." />) : (
          <>
            <div className="table-wrap top-gap">
              <table className="table">
                <thead><tr><th>Number</th><th>Why</th><th>From</th><th>Added</th><th><span className="sr-only">Remove</span></th></tr></thead>
                <tbody>{list.data.rows.map((r) => (
                  <tr key={r.phone}>
                    <td className="num">{showPhone(r.phone)}</td><td>{r.reason ?? <span className="muted">—</span>}</td><td>{SOURCE[r.source] ?? r.source}</td>
                    <td title={showDateTime(r.added_at)}>{ago(r.added_at)}</td>
                    <td className="end"><button type="button" className="icon-btn" aria-label={`Allow calls to ${showPhone(r.phone)} again`} title="Remove from the list"
                      onClick={() => { if (window.confirm(`Allow agents to call ${showPhone(r.phone)} again?`)) void run('del', async () => { must(await supabase.from('dnc').delete().eq('phone', r.phone)); await refresh() }, 'Removed from the list') }}><Trash2 size={16} /></button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <Pager page={page} total={list.data.total} size={PAGE} onPage={setPage} />
          </>
        )}
    </section>
  )
}

type Rule = { id: string; body: string; tag: string | null; active: boolean }

function GlobalRules() {
  const qc = useQueryClient()
  const { busy, run } = useAction()
  const [text, setText] = useState('')
  const rules = useQuery({ queryKey: ['knowledge', 'global'], queryFn: async () => must(await supabase.from('knowledge_items').select('id, body, tag, active').is('agent_id', null).eq('type', 'rule').order('created_at')) as Rule[] })
  const refresh = () => qc.invalidateQueries({ queryKey: ['knowledge'] })
  return (
    <section className="part panel" aria-labelledby="rules-h">
      <SectionHead id="rules-h" icon={Scale} title="Rules every agent follows" count={rules.data?.length} />
      <p className="muted small">Added to every agent's instructions, on top of its own. Changes reach callers when each agent is next published.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void run('add', async () => { must(await supabase.from('knowledge_items').insert({ agent_id: null, type: 'rule', body: text.trim(), source: 'text' })); setText(''); await refresh() }, 'Rule added') }}>
        <label htmlFor="rule-new" className="sr-only">New rule</label>
        <input id="rule-new" className="grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Never promise a parking slot until the sales team confirms it" />
        <Why why={!text.trim() && 'Type a rule first'}><button type="submit" className="btn btn-primary" disabled={!text.trim() || busy !== null}>Add</button></Why>
      </form>
      {rules.isPending ? <Loading rows={3} /> : !rules.data?.length ? <Empty size="inline" icon={Scale} title="No rules yet" text="Add a rule above; every agent follows it from its next publish." /> : (
        <ul className="knowledge top-gap">
          {(rules.data ?? []).map((r) => (
            <li key={r.id} data-off={!r.active || undefined}>
              <span className="knowledge-body">{r.body}</span>
              {r.tag && <span className="tag-chip" data-tag={r.tag.toLowerCase()}>{r.tag}</span>}
              <label className="switch switch-bare" title={r.active ? 'On: agents follow it' : 'Off: agents ignore it'}>
                <input type="checkbox" checked={r.active} aria-label={`Rule ${r.active ? 'on' : 'off'}: ${r.body}`} onChange={(e) => { const v = e.target.checked; void run('t', async () => { must(await supabase.from('knowledge_items').update({ active: v }).eq('id', r.id)); await refresh() }) }} />
                <span className="switch-track" aria-hidden="true"><span /></span>
              </label>
              <ConfirmButton className="icon-btn icon-danger" confirm="Delete?" onConfirm={() => void run('d', async () => { must(await supabase.from('knowledge_items').delete().eq('id', r.id)); await refresh() }, 'Rule deleted')}><Trash2 size={16} aria-label="Delete rule" /></ConfirmButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Admins() {
  return (
    <section className="part panel" aria-labelledby="admins-h">
      <SectionHead id="admins-h" icon={Users} title="Who can sign in" />
      <p>KONU Voice has one admin. Ask KONU support to add people.</p>
      <button type="button" className="btn top-gap" onClick={() => go('/guide')}>Open the guide</button>
    </section>
  )
}
