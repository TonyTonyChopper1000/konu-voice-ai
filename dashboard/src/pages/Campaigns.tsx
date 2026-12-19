// Campaigns: dial a list on a schedule, with retries, inside a calling window and a share of the 4 lines.
import { ArrowLeft, ArrowRight, Bot, Check, Clock, Download, FileSpreadsheet, Megaphone, Pause, Play, Plus, Square, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { CallDrawer, Pager, when } from '../app/calls'
import { Empty, Failed, Loading } from '../app/states'
import { ConfirmButton, Field, Switch, TagInput, useAction } from '../app/ui'
import { useAgents, useProjects } from '../lib/agents'
import { ago, duration, showDateTime } from '../lib/format'
import { showPhone } from '../lib/phone'
import { useOnline } from '../lib/queries'
import {
  allContacts, CONTACT_PAGE, createCampaign, launch, listFromLeads, pause, STATUS_LABEL, stop, uploadList, useCampaign, useCampaigns, useContacts, useLists, useQueueRefresh,
  type Campaign, type CampaignStatus, type Progress,
} from '../lib/queue'
import { downloadCsv, STAGES } from '../lib/results'
import { go, Link } from '../lib/router'
import { SheetPicker } from '../app/SheetSyncs'
import { PLATFORM_NAME, useAdCampaigns } from '../lib/ads'
import { checkRows, guessColumns, readTable, type Checked, type ColumnMap, type Table } from '../lib/sheet'

const badge = (s: CampaignStatus) => (s === 'running' ? 'live' : s === 'paused' ? 'paused' : s === 'scheduled' ? 'testing' : undefined)
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0)

function Bar({ p }: { p?: Progress }) {
  if (!p || !p.contacts) return <span className="muted small">No contacts yet</span>
  const done = p.reached + p.not_reached + p.skipped_dnc + p.dropped
  return (
    <span className="progress" role="img" aria-label={`${pct(done, p.contacts)}% done: ${p.reached} reached, ${p.not_reached} not reached, ${p.queued} waiting`}>
      <i data-k="reached" style={{ width: `${pct(p.reached, p.contacts)}%` }} />
      <i data-k="not" style={{ width: `${pct(p.not_reached + p.dropped, p.contacts)}%` }} />
      <i data-k="dnc" style={{ width: `${pct(p.skipped_dnc, p.contacts)}%` }} />
      <i data-k="live" style={{ width: `${pct(p.dialling, p.contacts)}%` }} />
    </span>
  )
}

export function CampaignsPage() {
  const online = useOnline()
  const campaigns = useCampaigns()
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Campaigns</h1>
          <p>Call a list of people on a schedule: an uploaded sheet, or leads already here. Each campaign uses its own share of the 4 lines, so instant leads still get through.</p>
        </div>
        <Link to="/campaigns/new" className="btn btn-primary"><Plus size={16} aria-hidden="true" />New campaign</Link>
      </header>
      {!online ? <section className="part"><Empty icon={Megaphone} title="Not connected" text="Sign in to see campaigns." /></section>
        : campaigns.isPending ? <section className="part"><Loading rows={4} /></section>
        : campaigns.isError ? <section className="part"><Failed what="the campaigns" retry={() => campaigns.refetch()} /></section>
        : campaigns.data.length === 0 ? <section className="part"><Empty icon={Megaphone} title="No campaigns yet" text="Upload a CSV or Excel list, or pick leads by stage and project, then choose an agent and a calling window." action={<Link to="/campaigns/new" className="btn btn-primary">New campaign</Link>} /></section>
        : (
          <section className="part">
            <ul className="cards">
              {campaigns.data.map((c) => {
                const p = c.progress
                return (
                  <li key={c.id}>
                    <Link to={`/campaigns/${c.id}`} className="card">
                      <div className="card-top"><b>{c.name}</b><span className="badge" data-status={badge(c.status)}>{STATUS_LABEL[c.status]}</span></div>
                      <span className="muted small">{c.agent?.name ?? 'No agent'} · {c.window_start.slice(0, 5)}–{c.window_end.slice(0, 5)} IST · {c.concurrency_share} line{c.concurrency_share === 1 ? '' : 's'}</span>
                      <Bar p={p} />
                      <dl className="facts">
                        <div><dt>Contacts</dt><dd>{p?.contacts ?? 0}</dd></div>
                        <div><dt>Reached</dt><dd>{p ? `${pct(p.reached, p.contacts - p.skipped_dnc)}%` : '—'}</dd></div>
                        <div><dt>Qualified</dt><dd>{p?.qualified ?? 0}</dd></div>
                      </dl>
                      <span className="card-foot muted">{c.status === 'scheduled' && c.starts_at ? `Starts ${showDateTime(c.starts_at)}` : c.finished_at ? `Finished ${ago(c.finished_at)}` : c.started_at ? `Started ${ago(c.started_at)}` : `Created ${ago(c.created_at)}`}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
    </div>
  )
}

// ---------------------------------------------------------------- new campaign

type Source = 'upload' | 'sheet' | 'leads' | 'list'
type Plan = {
  source: Source
  table: Table | null; map: ColumnMap | null; fileName: string
  stages: string[]; project: string; leadSource: string; hot: boolean; adCampaign: string; from: string; to: string
  basis: 'enquired' | 'promotional'
  listId: string
  name: string; agent: string; start: string; end: string; noSundays: boolean; attempts: number; delays: string[]; share: number; when: 'now' | 'later' | 'draft'; at: string
}

export function NewCampaignPage() {
  const online = useOnline()
  const agents = useAgents()
  const projects = useProjects()
  const lists = useLists()
  const adCampaigns = useAdCampaigns()
  const refresh = useQueueRefresh()
  const { busy, run } = useAction()
  const file = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState(1)
  const [readErr, setReadErr] = useState('')
  const [p, setP] = useState<Plan>({
    source: 'upload', table: null, map: null, fileName: '', stages: ['new', 'contacted', 'interested'], project: '', leadSource: '', hot: false, adCampaign: '', from: '', to: '', basis: 'enquired', listId: '',
    name: '', agent: '', start: '10:00', end: '19:00', noSundays: true, attempts: 3, delays: ['30', '180', '1440'], share: 2, when: 'now', at: '',
  })
  const set = (patch: Partial<Plan>) => setP((x) => ({ ...x, ...patch }))
  const live = (agents.data ?? []).filter((a) => a.status === 'live' && a.taking_calls)
  const agentId = p.agent || (live.find((a) => a.job === 'campaign') ?? live[0])?.id || ''
  const checked: Checked[] = p.table && p.map ? checkRows(p.table, p.map) : []
  const good = checked.filter((c) => !c.problem)

  if (!online) return <div className="page"><Empty icon={Megaphone} title="Not connected" text="Sign in to create campaigns." /></div>

  const pick = async (f: File) => {
    setReadErr('')
    try {
      const table = await readTable(f)
      if (table.rows.length > 20000) throw new Error('At most 20,000 rows per list. Split the file.')
      set({ table, map: guessColumns(table), fileName: f.name, name: p.name || f.name.replace(/\.(csv|xlsx|txt)$/i, '') })
    } catch (e) { setReadErr(e instanceof Error ? e.message : String(e)) }
  }

  const fromTable = p.source === 'upload' || p.source === 'sheet'
  const ready1 = fromTable ? good.length > 0 : p.source === 'list' ? Boolean(p.listId) : true
  const create = () => run('create', async () => {
    if (!agentId) throw new Error('Choose a live agent. Publish one and turn on Taking calls first.')
    if (p.end <= p.start) throw new Error('The calling window must end after it starts.')
    const name = p.name.trim() || 'Campaign'
    let listId = p.listId
    if (fromTable) {
      const r = await uploadList(name, good.map((c) => ({ phone: c.phone!, name: c.name || undefined, variables: c.variables })), { file: p.fileName, phone: p.table!.header[p.map!.phone], name: p.map!.name === null ? null : p.table!.header[p.map!.name] })
      listId = r.list_id
    } else if (p.source === 'leads') {
      const [adPlatform, ...adId] = p.adCampaign ? p.adCampaign.split(':') : []
      const r = await listFromLeads(name, { stages: p.stages, project_id: p.project || undefined, source: p.leadSource || undefined, hot: p.hot,
        ad_platform: adPlatform || undefined, ad_campaign_id: adId.join(':') || undefined, from: p.from || undefined, to: p.to || undefined })
      if (!r.rows) throw new Error('No leads match those choices (people on the DNC list are left out).')
      listId = r.list_id
    }
    const startsAt = p.when === 'later' && p.at ? new Date(`${p.at}:00+05:30`).toISOString() : null
    const id = await createCampaign({
      name, agent_id: agentId, list_id: listId, window_start: p.start, window_end: p.end, no_sundays: p.noSundays,
      max_attempts: p.attempts, concurrency_share: p.share, starts_at: startsAt,
      retry_policy: { delays_min: p.delays.map(Number).filter((n) => n > 0) }, consent_basis: p.basis,
    })
    if (p.when !== 'draft') await launch(id)
    refresh()
    go(`/campaigns/${id}`)
  }, p.when === 'draft' ? 'Saved as a draft' : p.when === 'later' ? 'Campaign scheduled' : 'Campaign started')

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="crumb"><Link to="/campaigns">Campaigns</Link></p>
          <h1>New campaign</h1>
        </div>
      </header>
      <div className="stepper-wrap">
        <ol className="stepper stepper-illustrated" aria-label="Steps">
          {([['Upload list', Upload], ['Pick agent', Bot], ['Set window', Clock]] as const).map(([name, Icon], i) => (
            <li key={name} aria-current={step === i + 1 ? 'step' : undefined} data-done={step > i + 1 || undefined}>
              <span>{step > i + 1 ? <Check size={15} aria-hidden="true" /> : <Icon size={15} aria-hidden="true" />}</span><b>{i + 1}. {name}</b>
            </li>
          ))}
        </ol>
        <div className="stepper-mobile" aria-hidden="true"><span>Step {step} of 3</span><i style={{ width: `${(step / 3) * 100}%` }} /></div>
      </div>

      {step === 1 && (
        <section className="part wizard">
          <div className="tabs" role="tablist" aria-label="Who to call">
            {([['upload', 'Upload a file'], ['sheet', 'Google Sheet'], ['leads', 'Leads already here'], ['list', 'A list used before']] as const).map(([k, name]) => (
              <button key={k} type="button" role="tab" aria-selected={p.source === k} onClick={() => set({ source: k, ...(k !== p.source && (k === 'upload' || k === 'sheet') ? { table: null, map: null, fileName: '' } : {}) })}>{name}</button>
            ))}
          </div>

          {fromTable && (
            <div className="stack gap top-gap">
              {p.source === 'sheet' ? (
                <SheetPicker onTab={({ info, tab, table }) => { if (table) set({ table, map: guessColumns(table), fileName: `${info.title} · ${tab}`, name: p.name || info.title }) }} />
              ) : (<>
              <input ref={file} type="file" accept=".csv,.xlsx,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f) }} />
              <button type="button" className="dropzone" onClick={() => file.current?.click()}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) void pick(f) }}>
                <FileSpreadsheet size={26} aria-hidden="true" />
                <b>{p.fileName || 'Choose a CSV or Excel file'}</b>
                <span className="muted small">{p.table ? `${p.table.rows.length} rows read. Choose another file to replace it.` : 'Or drop it here. First row: column names. One person per row, at least a phone number.'}</span>
              </button>
              {readErr && <p className="notice-line bad" role="alert">{readErr}</p>}
              </>)}
              {p.source === 'sheet' && p.table && <p className="muted small">{p.table.rows.length} rows read from {p.fileName}.</p>}
              {p.table && p.map && (
                <>
                  <div className="form-grid">
                    <Field label="Phone column">{(id) => (
                      <select id={id} value={p.map!.phone} onChange={(e) => set({ map: { ...p.map!, phone: Number(e.target.value) } })}>
                        {p.table!.header.map((h, i) => <option key={i} value={i}>{h}</option>)}
                      </select>
                    )}</Field>
                    <Field label="Name column">{(id) => (
                      <select id={id} value={p.map!.name ?? ''} onChange={(e) => set({ map: { ...p.map!, name: e.target.value === '' ? null : Number(e.target.value) } })}>
                        <option value="">No name column</option>
                        {p.table!.header.map((h, i) => <option key={i} value={i}>{h}</option>)}
                      </select>
                    )}</Field>
                  </div>
                  <p className="muted small">Other columns ({Object.keys(p.map.extra).join(', ') || 'none'}) go to the agent as variables, e.g. <code>{'{'}{Object.keys(p.map.extra)[0] ?? 'project'}{'}'}</code> in its script.</p>
                  <div className="row">
                    <span className="badge" data-kind="positive">{good.length} to call</span>
                    {checked.some((c) => c.problem === 'invalid') && <span className="badge" data-kind="negative">{checked.filter((c) => c.problem === 'invalid').length} bad numbers</span>}
                    {checked.some((c) => c.problem === 'duplicate') && <span className="badge">{checked.filter((c) => c.problem === 'duplicate').length} repeated</span>}
                    <span className="muted small">Numbers on the do-not-call list are checked when the list is saved and skipped.</span>
                  </div>
                  <div className="table-wrap">
                    <table className="table preview">
                      <thead><tr><th>Phone</th><th>Name</th><th>Variables</th><th /></tr></thead>
                      <tbody>
                        {checked.slice(0, 8).map((c, i) => (
                          <tr key={i} data-problem={c.problem || undefined}>
                            <td className="num">{c.phone ? showPhone(c.phone) : c.raw || '—'}</td>
                            <td>{c.name || <span className="muted">—</span>}</td>
                            <td className="small muted">{Object.entries(c.variables).map(([k, v]) => `${k}: ${v}`).join(' · ')}</td>
                            <td>{c.problem === 'invalid' ? <span className="bad-text small">Not a mobile number</span> : c.problem === 'duplicate' ? <span className="muted small">Repeated</span> : null}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {checked.length > 8 && <p className="muted small">…and {checked.length - 8} more.</p>}
                </>
              )}
            </div>
          )}

          {p.source === 'leads' && (
            <div className="form-grid top-gap">
              <fieldset className="is-wide">
                <legend>Stages</legend>
                <div className="choice-row">
                  {STAGES.filter((s) => s.id !== 'booked').map((s) => (
                    <label key={s.id} className="check"><input type="checkbox" checked={p.stages.includes(s.id)} onChange={(e) => set({ stages: e.target.checked ? [...p.stages, s.id] : p.stages.filter((x) => x !== s.id) })} />{s.name}</label>
                  ))}
                </div>
              </fieldset>
              <Field label="Project">{(id) => (
                <select id={id} value={p.project} onChange={(e) => set({ project: e.target.value })}>
                  <option value="">Every project</option>{(projects.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              )}</Field>
              <Field label="Source" hint="e.g. meta, website (leave empty for all)">{(id) => <input id={id} value={p.leadSource} onChange={(e) => set({ leadSource: e.target.value.trim() })} />}</Field>
              <Field label="Ad campaign" hint="Re-engage the leads one ad campaign brought in.">{(id) => (
                <select id={id} value={p.adCampaign} onChange={(e) => set({ adCampaign: e.target.value })}>
                  <option value="">Any (or none)</option>
                  {(adCampaigns.data ?? []).map((c) => <option key={`${c.platform}:${c.campaign_id}`} value={`${c.platform}:${c.campaign_id}`}>{PLATFORM_NAME[c.platform]} · {c.name ?? c.campaign_id} ({c.leads})</option>)}
                </select>
              )}</Field>
              <Switch label="Hot leads only" checked={p.hot} onChange={(v) => set({ hot: v })} />
              <Field label="Arrived from" hint="Leave the dates empty for all time.">{(id) => <input id={id} type="date" value={p.from} onChange={(e) => set({ from: e.target.value })} />}</Field>
              <Field label="Arrived until">{(id) => <input id={id} type="date" value={p.to} min={p.from || undefined} onChange={(e) => set({ to: e.target.value })} />}</Field>
              <p className="muted small is-wide">Leads on the do-not-call list are always left out.</p>
            </div>
          )}

          {p.source === 'list' && (
            <div className="top-gap">
              {lists.isPending ? <Loading rows={2} /> : (lists.data ?? []).length === 0 ? <p className="muted">No lists yet. Upload one.</p> : (
                <div className="choice-row">
                  {lists.data!.map((l) => (
                    <label key={l.id} className="choice"><input type="radio" name="list" checked={p.listId === l.id} onChange={() => set({ listId: l.id, name: p.name || l.name })} /><span><b>{l.name}</b><small>{l.row_count} people · {ago(l.created_at)}</small></span></label>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="row end">
            <button type="button" className="btn btn-primary" disabled={!ready1} onClick={() => setStep(2)}>Next<ArrowRight size={16} aria-hidden="true" /></button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="part wizard form-grid">
          <Field label="Campaign name">{(id) => <input id={id} value={p.name} onChange={(e) => set({ name: e.target.value })} placeholder="IRA Moonglade: old enquiries" />}</Field>
          <Field label="Agent" hint="Only live agents taking calls can run a campaign.">{(id) => live.length ? (
            <select id={id} value={agentId} onChange={(e) => set({ agent: e.target.value })}>
              {live.map((a) => <option key={a.id} value={a.id}>{a.name}{a.job !== 'campaign' ? ` (${a.job})` : ''}</option>)}
            </select>
          ) : <p className="warn-text">No live agent. <Link to="/agents" className="link">Publish one</Link> first.</p>}</Field>
          <Field label="Calls from (IST)">{(id) => <input id={id} type="time" value={p.start} onChange={(e) => set({ start: e.target.value })} />}</Field>
          <Field label="Until">{(id) => <input id={id} type="time" value={p.end} onChange={(e) => set({ end: e.target.value })} />}</Field>
          <Switch label="Not on Sundays" checked={p.noSundays} onChange={(v) => set({ noSundays: v })} />
          <p className="muted small">The calling window in Settings (10:00–19:00 by default) still applies on top.</p>
          <Field label={`Lines it may use: ${p.share} of 4`} hint="The rest stay free for instant leads and incoming calls.">{(id) => <input id={id} type="range" min={1} max={4} value={p.share} onChange={(e) => set({ share: Number(e.target.value) })} />}</Field>
          <Field label="Most tries per person">{(id) => <input id={id} type="number" min={1} max={10} value={p.attempts} onChange={(e) => set({ attempts: Math.max(1, Math.min(10, Number(e.target.value))) })} />}</Field>
          <Field label="Try again after (minutes)" hint="One per retry: 30, 180, 1440 is half an hour, 3 hours, then next day." wide>{(id) => <TagInput id={id} value={p.delays} onChange={(v) => set({ delays: v.filter((x) => Number(x) > 0) })} />}</Field>
          <div className="is-wide row between">
            <button type="button" className="btn" onClick={() => setStep(1)}><ArrowLeft size={16} aria-hidden="true" />Back</button>
            <button type="button" className="btn btn-primary" disabled={!agentId || !p.name.trim()} onClick={() => setStep(3)}>Next<ArrowRight size={16} aria-hidden="true" /></button>
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="part wizard">
          <dl className="kv">
            <div><dt>Calling</dt><dd>{fromTable ? `${good.length} people from ${p.fileName}` : p.source === 'leads' ? `Leads in ${p.stages.map((s) => STAGES.find((x) => x.id === s)?.name).join(', ') || 'any stage'}${p.hot ? ', hot only' : ''}` : lists.data?.find((l) => l.id === p.listId)?.name}</dd></div>
            <div><dt>Agent</dt><dd>{live.find((a) => a.id === agentId)?.name}</dd></div>
            <div><dt>When</dt><dd>{p.start}–{p.end} IST{p.noSundays ? ', not Sundays' : ''}, {p.share} line{p.share === 1 ? '' : 's'}</dd></div>
            <div><dt>Retries</dt><dd>Up to {p.attempts} tries, after {p.delays.join(', ')} minutes</dd></div>
          </dl>
          <fieldset className="top-gap">
            <legend>Who these people are</legend>
            <div className="choice-row">
              <label className="choice"><input type="radio" name="basis" checked={p.basis === 'enquired'} onChange={() => set({ basis: 'enquired' })} /><span><b>They enquired or are customers</b><small>They asked about a property or already deal with KONU.</small></span></label>
              <label className="choice"><input type="radio" name="basis" checked={p.basis === 'promotional'} onChange={() => set({ basis: 'promotional' })} /><span><b>Promotional</b><small>People who never enquired. Needs a registered 140-series number and DLT (Settings → Calling).</small></span></label>
            </div>
          </fieldset>
          <fieldset className="top-gap">
            <legend>Start</legend>
            <div className="choice-row">
              <label className="choice"><input type="radio" name="when" checked={p.when === 'now'} onChange={() => set({ when: 'now' })} /><span><b>Start now</b><small>Calls begin within a minute, inside the window.</small></span></label>
              <label className="choice"><input type="radio" name="when" checked={p.when === 'later'} onChange={() => set({ when: 'later' })} /><span><b>Schedule</b><small>Pick a date and time.</small></span></label>
              <label className="choice"><input type="radio" name="when" checked={p.when === 'draft'} onChange={() => set({ when: 'draft' })} /><span><b>Save as draft</b><small>Start it later from its page.</small></span></label>
            </div>
            {p.when === 'later' && <Field label="Starts at (IST)">{(id) => <input id={id} type="datetime-local" value={p.at} onChange={(e) => set({ at: e.target.value })} />}</Field>}
          </fieldset>
          <div className="row between top-gap">
            <button type="button" className="btn" onClick={() => setStep(2)}><ArrowLeft size={16} aria-hidden="true" />Back</button>
            <button type="button" className="btn btn-primary" disabled={busy !== null || (p.when === 'later' && !p.at)} onClick={() => void create()}>
              <Upload size={16} aria-hidden="true" />{busy ? 'Saving…' : p.when === 'now' ? 'Save and start' : p.when === 'later' ? 'Save and schedule' : 'Save draft'}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- one campaign

const CONTACT_STATUS: Record<string, string> = { queued: 'Waiting', dialling: 'Calling', done: 'Reached', failed: 'Failed', skipped_dnc: 'Do not call', max_attempts: 'Not reached', canceled: 'Cancelled' }
const TABS = [['', 'All'], ['queued', 'Waiting'], ['done', 'Reached'], ['max_attempts', 'Not reached'], ['skipped_dnc', 'Do not call']] as const

export function CampaignPage({ id }: { id: string }) {
  const online = useOnline()
  const camp = useCampaign(id)
  const refresh = useQueueRefresh()
  const { busy, run } = useAction()
  const [tab, setTab] = useState('')
  const [page, setPage] = useState(0)
  const [openCall, setOpenCall] = useState<string | null>(null)
  const contacts = useContacts(id, tab, page)
  if (!online) return <div className="page"><Empty icon={Megaphone} title="Not connected" text="Sign in to see this campaign." /></div>
  if (camp.isPending) return <div className="page"><Loading rows={6} /></div>
  if (camp.isError) return <div className="page"><Failed what="the campaign" retry={() => camp.refetch()} /></div>
  const c = camp.data as (Campaign & { progress: Progress | null }) | null
  if (!c) return <div className="page"><Empty icon={Megaphone} title="No such campaign" text="It may have been removed." action={<Link to="/campaigns" className="btn">All campaigns</Link>} /></div>
  const p = c.progress
  const canStart = ['draft', 'paused', 'scheduled'].includes(c.status)
  const agentOk = c.agent?.status === 'live' && c.agent.taking_calls

  const exportNow = () => run('csv', async () => {
    const rows = await allContacts(id)
    downloadCsv(`${c.name.replace(/[^\w-]+/g, '-')}-results.csv`, ['Phone', 'Name', 'Status', 'Tries', 'Last try (IST)', 'Last outcome', 'Variables'],
      rows.map((r) => [showPhone(r.phone), r.lead?.name ?? r.variables?.name, CONTACT_STATUS[r.status] ?? r.status, r.attempts, r.last_attempt_at && showDateTime(r.last_attempt_at), r.last_outcome, JSON.stringify(r.variables ?? {})]))
  })

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="crumb"><Link to="/campaigns">Campaigns</Link></p>
          <h1>{c.name} <span className="badge" data-status={badge(c.status)}>{STATUS_LABEL[c.status]}</span></h1>
          <p>{c.agent ? <Link to={`/agents/${c.agent_id}`} className="link">{c.agent.name}</Link> : 'No agent'} · {c.window_start.slice(0, 5)}–{c.window_end.slice(0, 5)} IST{c.no_sundays ? ', not Sundays' : ''} · {c.concurrency_share} line{c.concurrency_share === 1 ? '' : 's'} · up to {c.max_attempts} tries ({(c.retry_policy.delays_min ?? []).join(', ')} min)</p>
        </div>
        <div className="head-actions">
          {canStart && <button type="button" className="btn btn-primary" disabled={busy !== null || !agentOk} title={agentOk ? undefined : 'Its agent is not live and taking calls'} onClick={() => void run('go', async () => { await launch(id); refresh() }, c.status === 'draft' ? 'Started' : 'Resumed')}><Play size={16} aria-hidden="true" />{c.status === 'draft' ? 'Start' : c.status === 'scheduled' ? 'Start now' : 'Resume'}</button>}
          {(c.status === 'running' || c.status === 'scheduled') && <button type="button" className="btn" disabled={busy !== null} onClick={() => void run('pause', async () => { await pause(id); refresh() }, 'Paused: calls on the line finish, no new ones start')}><Pause size={16} aria-hidden="true" />Pause</button>}
          {!['stopped', 'completed'].includes(c.status) && <ConfirmButton confirm="Stop for good?" disabled={busy !== null} onConfirm={() => void run('stop', async () => { await stop(id); refresh() }, 'Stopped')}><Square size={15} aria-hidden="true" />Stop</ConfirmButton>}
          <button type="button" className="btn" disabled={busy !== null || !p?.contacts} onClick={() => void exportNow()}><Download size={16} aria-hidden="true" />Export</button>
        </div>
      </header>
      {!agentOk && !['stopped', 'completed'].includes(c.status) && <p className="notice-line bad pad-x top-gap">Its agent is not live and taking calls, so nothing is dialled. Publish the agent and turn on Taking calls.</p>}
      {c.status === 'scheduled' && c.starts_at && <p className="notice-line pad-x top-gap">Starts {showDateTime(c.starts_at)}.</p>}

      <section className="part tiles" aria-label="Progress">
        <div className="tile"><span className="muted small">People</span><b className="num">{p?.contacts ?? 0}</b></div>
        <div className="tile"><span className="muted small">Reached</span><b className="num">{p?.reached ?? 0}</b><small className="muted">{p ? `${pct(p.reached, p.contacts - p.skipped_dnc)}%` : ''}</small></div>
        <div className="tile"><span className="muted small">Not reached</span><b className="num">{p?.not_reached ?? 0}</b></div>
        <div className="tile"><span className="muted small">Waiting</span><b className="num">{(p?.queued ?? 0) + (p?.dialling ?? 0)}</b>{p?.dialling ? <small className="muted">{p.dialling} on the line</small> : null}</div>
        <div className="tile"><span className="muted small">Qualified</span><b className="num">{p?.qualified ?? 0}</b><small className="muted">{p?.interested ?? 0} interested</small></div>
        <div className="tile"><span className="muted small">Talk time</span><b className="num">{p?.seconds ? duration(p.seconds) : '0:00'}</b><small className="muted">{p?.calls ?? 0} calls</small></div>
      </section>
      <section className="part"><Bar p={p ?? undefined} /><p className="legend small muted"><i data-k="reached" />Reached <i data-k="not" />Not reached <i data-k="dnc" />Do not call <i data-k="live" />On the line</p></section>

      <section className="part panel flush-x">
        <div className="row between pad-x">
          <h2>People</h2>
          <div className="tabs" role="tablist" aria-label="Show">
            {TABS.map(([k, name]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setPage(0) }}>{name}</button>)}
          </div>
        </div>
        {contacts.isPending ? <Loading rows={5} /> : contacts.isError ? <Failed what="the people" retry={() => contacts.refetch()} />
          : contacts.data.total === 0 ? <p className="muted pad-x">{c.status === 'draft' ? 'Start the campaign to fill it from its list.' : 'Nobody here.'}</p> : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Who</th><th>Status</th><th>Tries</th><th>Last try</th><th>Next try</th><th>Last result</th></tr></thead>
                  <tbody>
                    {contacts.data.rows.map((r) => (
                      <tr key={r.id} onClick={() => r.last_call_id && setOpenCall(r.last_call_id)}>
                        <td><span className="who"><b>{r.lead?.name || r.variables?.name || showPhone(r.phone)}</b>{(r.lead?.name || r.variables?.name) && <small className="muted num">{showPhone(r.phone)}</small>}</span></td>
                        <td><span className="badge" data-kind={r.status === 'done' ? 'positive' : r.status === 'max_attempts' || r.status === 'failed' ? 'negative' : r.status === 'skipped_dnc' ? 'muted' : undefined} data-status={r.status === 'dialling' ? 'live' : undefined}>{CONTACT_STATUS[r.status] ?? r.status}</span></td>
                        <td className="num">{r.attempts}</td>
                        <td className="nowrap">{r.last_attempt_at ? when(r.last_attempt_at) : '—'}</td>
                        <td className="nowrap">{r.status === 'queued' && r.next_attempt_at ? (Date.parse(r.next_attempt_at) <= Date.now() ? 'Next free line' : when(r.next_attempt_at)) : '—'}</td>
                        <td>{r.last_outcome?.replace(/_/g, ' ') ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager page={page} total={contacts.data.total} size={CONTACT_PAGE} onPage={setPage} />
            </>
          )}
      </section>
      {openCall && <CallDrawer id={openCall} onClose={() => setOpenCall(null)} />}
    </div>
  )
}
