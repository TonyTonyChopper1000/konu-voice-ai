// Integrations: connect KONU's tools. Keys go to Supabase Vault (the console can write them,
// never read them back) and the connection is checked on the server with the provider itself.
import { CheckCircle2, CircleDashed, KeyRound, Plug, Search, ShieldCheck, XCircle } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { BrandLogo } from '../app/BrandLogo'
import { Alert } from '../app/kit'
import { Empty, Failed, Loading } from '../app/states'
import { ConfirmButton, Drawer, Field, useAction } from '../app/ui'
import { ago } from '../lib/format'
import { useOnline } from '../lib/queries'
import { supabase } from '../lib/supabase'
import { Link } from '../lib/router'
import { INTEGRATIONS, type CheckResult, type IntegrationDef } from '../../supabase/functions/_shared/integrations'

type Row = { kind: string; label: string; enabled: boolean; config: Record<string, string>; secret_id: string | null; last_ok_at: string | null; last_error: string | null; updated_at: string }
const CATEGORIES = ['Ads and social', 'Messaging and email', 'Calendar and meetings', 'CRM', 'Calling and voice', 'AI and automation'] as const

function useIntegrations() {
  const online = useOnline()
  return useQuery({
    queryKey: ['integrations', 'all'],
    enabled: online,
    queryFn: async () => {
      const { data, error } = await supabase.from('integrations').select('kind, label, enabled, config, secret_id, last_ok_at, last_error, updated_at')
      if (error) throw new Error(error.message)
      return new Map((data as Row[]).map((r) => [r.kind, r]))
    },
  })
}

/** Asks the integrations edge function to check one connection. Never throws. */
async function check(kind: string): Promise<CheckResult> {
  const { data, error } = await supabase.functions.invoke('integrations', { body: { action: 'check', kind } })
  if (!error) return data as CheckResult
  const res = (error as { context?: Response }).context
  const body = res ? await res.clone().json().catch(() => null) : null
  if (body?.detail || body?.error) return { ok: false, detail: body.detail ?? body.error }
  return { ok: false, detail: res?.status === 404 ? 'The integrations edge function is not deployed yet.' : 'The check could not run. Is the integrations edge function deployed?' }
}

type State = 'connected' | 'saved' | 'problem' | 'off'
function stateOf(def: IntegrationDef, r?: Row): State {
  if (!r || (!r.secret_id && def.fields.some((f) => f.secret))) return 'off'
  if (r.last_error) return 'problem'
  if (r.last_ok_at && r.enabled) return 'connected'
  return r.enabled ? 'saved' : 'off'
}
const BADGE: Record<State, { text: string; icon: typeof CheckCircle2; attr?: string }> = {
  connected: { text: 'Connected', icon: CheckCircle2, attr: 'live' },
  saved: { text: 'Saved, not checked', icon: CircleDashed, attr: 'testing' },
  problem: { text: 'Problem', icon: XCircle, attr: 'paused' },
  off: { text: 'Not connected', icon: Plug },
}

export function IntegrationsPage() {
  const online = useOnline()
  const rows = useIntegrations()
  const [open, setOpen] = useState<IntegrationDef | null>(null)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<string>('All')
  const map = rows.data
  const connected = map ? INTEGRATIONS.filter((d) => stateOf(d, map.get(d.kind)) === 'connected').length : 0
  const term = q.trim().toLowerCase()
  const shown = INTEGRATIONS.filter((d) => (cat === 'All' || d.category === cat) && (!term || `${d.name} ${d.blurb} ${d.category}`.toLowerCase().includes(term)))

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Integrations</h1>
          <p>Connect KONU's ads, social pages, mail, calendars, CRM and calling. Click Enable, paste the keys, and the connection is checked with the service straight away.</p>
        </div>
        {map && <span className="count-pill num" data-on={connected > 0 || undefined}><i aria-hidden="true" />{connected} of {INTEGRATIONS.length} connected</span>}
      </header>
      {!online ? <section className="part"><Empty icon={Plug} title="Not connected" text="Sign in to manage integrations." /></section>
        : rows.isPending ? <section className="part"><Loading rows={6} /></section>
        : rows.isError ? <section className="part"><Failed what="the integrations" retry={() => rows.refetch()} /></section>
        : (
          <>
            <div className="part integ-top">
              <Alert tone="info" icon={ShieldCheck}>Keys are stored encrypted. They can be saved here but never shown again.</Alert>
              <div className="toolbar flush">
                <label className="search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search integrations</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search integrations" /></label>
                <div className="tabs scroll-tabs" role="tablist" aria-label="Category">
                  {['All', ...CATEGORIES].map((c) => <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>{c}</button>)}
                </div>
              </div>
            </div>
            <section className="part" aria-label="Integrations">
              {shown.length === 0 ? <Empty size="inline" icon={Search} title="No integration matches" text="Try another word, or pick All." action={<button type="button" className="btn" onClick={() => { setQ(''); setCat('All') }}>Show all</button>} /> : (
                <ul className="cards integrations">
                  {shown.map((d) => {
                    const r = map!.get(d.kind)
                    const st = stateOf(d, r)
                    const B = BADGE[st]
                    return (
                      <li key={d.kind}>
                        <article className="card integ" data-state={st}>
                          <div className="integ-head">
                            <BrandLogo kind={d.kind} name={d.name} />
                            <div className="integ-name"><b>{d.name}</b><span className="status-chip" data-state={st}><i aria-hidden="true" />{B.text}</span></div>
                          </div>
                          <p className="muted small">{d.blurb}</p>
                          {st === 'connected' && r?.last_ok_at && <p className="small good-text">Checked {ago(r.last_ok_at)}</p>}
                          {st === 'problem' && <p className="small bad-text">{r?.last_error}</p>}
                          <div className="card-actions">
                            {d.manage ? <Link to={d.manage} className="btn btn-small">Open settings</Link>
                              : st === 'off' ? <button type="button" className="btn btn-small btn-primary" onClick={() => setOpen(d)}><KeyRound size={14} aria-hidden="true" />Enable</button>
                              : <button type="button" className="btn btn-small" onClick={() => setOpen(d)}>{st === 'problem' ? 'Fix' : 'Manage'}</button>}
                          </div>
                        </article>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      {open && map && <Connect def={open} row={map.get(open.kind)} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Connect({ def, row, onClose }: { def: IntegrationDef; row?: Row; onClose: () => void }) {
  const qc = useQueryClient()
  const { busy, run } = useAction()
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(def.fields.filter((f) => !f.secret).map((f) => [f.key, row?.config?.[f.key] ?? ''])))
  const [result, setResult] = useState<CheckResult | null>(row?.last_error ? { ok: false, detail: row.last_error } : null)
  const stored = Boolean(row?.secret_id)
  const refresh = () => qc.invalidateQueries({ queryKey: ['integrations'] })
  const missing = def.fields.filter((f) => !f.optional && !(values[f.key] ?? '').trim() && !(f.secret && stored))

  const saveAndCheck = () => run('save', async () => {
    const config: Record<string, string> = {}
    const secret: Record<string, string> = {}
    for (const f of def.fields) {
      const v = (values[f.key] ?? '').trim()
      if (f.secret) { if (v) secret[f.key] = v } else config[f.key] = v
    }
    const { error } = await supabase.rpc('save_integration', { p_kind: def.kind, p_label: def.name, p_auth_type: def.auth, p_config: config, p_secret: Object.keys(secret).length ? secret : null })
    if (error) throw new Error(error.message)
    setValues((v) => Object.fromEntries(Object.entries(v).filter(([k]) => !def.fields.find((f) => f.key === k)?.secret)))
    setResult(null)
    const r = await check(def.kind)
    setResult(r)
    await refresh()
  })

  return (
    <Drawer title={def.name} onClose={onClose} foot={
      <div className="row between">
        {stored ? <ConfirmButton confirm="Forget the keys?" disabled={busy !== null} onConfirm={() => void run('off', async () => {
          const { error } = await supabase.rpc('disconnect_integration', { p_kind: def.kind }); if (error) throw new Error(error.message); await refresh(); onClose()
        }, `${def.name} disconnected`)}>Disconnect</ConfirmButton> : <span />}
        <div className="row">
          {stored && <button type="button" className="btn" disabled={busy !== null} onClick={() => void run('check', async () => { setResult(await check(def.kind)); await refresh() })}>{busy === 'check' ? 'Checking…' : 'Check again'}</button>}
          <button type="button" className="btn btn-primary" disabled={busy !== null || missing.length > 0} onClick={() => void saveAndCheck()}>{busy === 'save' ? 'Checking…' : stored ? 'Save and check' : 'Connect'}</button>
        </div>
      </div>
    }>
      <div className="stack gap">
        <p className="muted">{def.blurb}</p>
        {def.fields.map((f) => (
          <Field key={f.key} label={`${f.label}${f.optional ? ' (optional)' : ''}`} hint={f.secret && stored ? 'Stored. Leave empty to keep it, or paste a new one.' : f.hint}>
            {(id) => <input id={id} type={f.secret ? 'password' : 'text'} autoComplete={f.secret ? 'new-password' : 'off'} spellCheck={false} className={f.secret ? 'mono' : undefined}
              value={values[f.key] ?? ''} placeholder={f.secret && stored ? '••••••••' : f.placeholder} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />}
          </Field>
        ))}
        <p className="muted small"><b>The check:</b> {def.how}</p>
        {result && (
          <p className={`notice-line ${result.ok === false ? 'bad' : result.ok ? 'good' : ''}`} role="status">
            {result.ok === false ? <XCircle size={15} aria-hidden="true" /> : result.ok ? <CheckCircle2 size={15} aria-hidden="true" /> : <CircleDashed size={15} aria-hidden="true" />}
            {result.ok === null ? `Saved. ${result.detail}` : result.detail}
          </p>
        )}
      </div>
    </Drawer>
  )
}
