// All agents: filter by state, search, sort, and the quick actions.
import { Bot, Copy, MoreHorizontal, Pause, Phone, Play, Plus, Search, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Empty, Failed, Loading } from '../app/states'
import { TestCall } from '../app/TestCall'
import { useAction } from '../app/ui'
import { useDismiss } from '../app/useDismiss'
import { archiveAgent, duplicateAgent, publishAgent, setTakingCalls, useAgentRefresh, useAgents, type AgentCard } from '../lib/agents'
import { JOB_NAME, STATUS_NAME, type AgentJob } from '../lib/db'
import { ago } from '../lib/format'
import { useOnline } from '../lib/queries'
import { go, Link } from '../lib/router'
import { LANGUAGE_NAME } from '../../supabase/functions/_shared/compile'

type Tab = 'all' | 'live' | 'paused' | 'draft'
const TABS: { id: Tab; name: string }[] = [{ id: 'all', name: 'All' }, { id: 'live', name: 'Live' }, { id: 'paused', name: 'Paused' }, { id: 'draft', name: 'Draft' }]
const inTab = (a: AgentCard, t: Tab) => t === 'all' || (t === 'draft' ? a.status === 'draft' || a.status === 'testing' : a.status === t)
type Sort = 'recent' | 'name' | 'calls'

export function AgentsPage() {
  const online = useOnline()
  const agents = useAgents()
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const [job, setJob] = useState<AgentJob | ''>('')
  const [sort, setSort] = useState<Sort>('recent')

  const list = useMemo(() => {
    const words = q.trim().toLowerCase()
    const xs = (agents.data ?? []).filter((a) => inTab(a, tab) && (!job || a.job === job)
      && (!words || [a.name, a.role, ...a.projects.map((p) => p.project?.name)].some((s) => s?.toLowerCase().includes(words))))
    if (sort === 'name') xs.sort((a, b) => a.name.localeCompare(b.name))
    if (sort === 'calls') xs.sort((a, b) => b.stats.calls_today - a.stats.calls_today)
    return xs
  }, [agents.data, tab, q, job, sort])

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>AI agents</h1>
          <p>One agent, one job: answer KONU's number, call new leads in seconds, or work through a campaign list.</p>
        </div>
        <Link to="/agents/new" className="btn btn-primary"><Plus size={16} aria-hidden="true" />New agent</Link>
      </header>

      {!online ? <section className="part"><Empty icon={Bot} title="Not connected" text="The local preview has no database. Sign in to see agents." /></section> : (
        <>
          <div className="toolbar">
            <div className="tabs" role="tablist" aria-label="Agent state">
              {TABS.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
                  {t.name}<span className="count">{(agents.data ?? []).filter((a) => inTab(a, t.id)).length}</span>
                </button>
              ))}
            </div>
            <label className="search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search agents</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or project" /></label>
            <select aria-label="Job" value={job} onChange={(e) => setJob(e.target.value as AgentJob | '')}>
              <option value="">Every job</option>
              {Object.entries(JOB_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="recent">Recently changed</option>
              <option value="name">Name</option>
              <option value="calls">Calls today</option>
            </select>
          </div>
          <section className="part">
            {agents.isPending ? <Loading rows={4} />
              : agents.isError ? <Failed what="the agents" retry={() => agents.refetch()} />
              : agents.data.length === 0 ? <Empty icon={Bot} title="No agents yet" text="Create the first one from a KONU template. It starts as a draft and takes no calls until you publish it." action={<Link to="/agents/new" className="btn btn-primary"><Plus size={16} aria-hidden="true" />New agent</Link>} />
              : list.length === 0 ? <Empty icon={Search} title="Nothing matches" text="Try another tab, job or search." />
              : <ul className="cards">{list.map((a) => <li key={a.id}><AgentTile a={a} /></li>)}</ul>}
          </section>
        </>
      )}
    </div>
  )
}

function AgentTile({ a }: { a: AgentCard }) {
  const refresh = useAgentRefresh()
  const { busy, run } = useAction()
  const [menu, setMenu] = useState(false)
  const [testing, setTesting] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useDismiss(menu, () => setMenu(false), wrap)
  const projects = a.projects.map((p) => p.project?.name).filter(Boolean)
  const live = a.status === 'live' && a.taking_calls

  return (
    <article className="card agent-card">
      <div className="card-top">
        <Link to={`/agents/${a.id}`} className="card-title"><span className="avatar-sq" aria-hidden="true">{a.name.slice(0, 1)}</span><b>{a.name}</b></Link>
        <span className="badge" data-status={a.status}>{live ? 'Live' : STATUS_NAME[a.status]}</span>
        <div className="pop-wrap" ref={wrap}>
          <button type="button" className="icon-btn" aria-label={`More for ${a.name}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)}><MoreHorizontal size={18} /></button>
          {menu && (
            <div className="pop menu-pop" role="menu">
              <button type="button" role="menuitem" className="menu-item" onClick={() => { setMenu(false); void run('dup', async () => { const id = await duplicateAgent(a.id); refresh(); go(`/agents/${id}`) }, 'Copied as a new draft') }}><Copy size={16} aria-hidden="true" />Duplicate</button>
              <button type="button" role="menuitem" className="menu-item is-danger" onClick={() => { setMenu(false); if (window.confirm(`Archive ${a.name}? It stops taking calls and leaves this list.`)) void run('archive', async () => { await archiveAgent(a.id); refresh() }, 'Archived') }}><Trash2 size={16} aria-hidden="true" />Archive</button>
            </div>
          )}
        </div>
      </div>
      <p className="muted">{a.role ? `${a.role} · ` : ''}{JOB_NAME[a.job]}</p>
      <dl className="facts">
        <div><dt>Calls today</dt><dd>{a.stats.calls_today}</dd></div>
        <div><dt>Leads</dt><dd>{a.stats.leads_today}</dd></div>
        <div><dt>Qualified</dt><dd>{a.stats.qualified_today}</dd></div>
      </dl>
      <ul className="meta">
        <li>{projects.length ? projects.join(', ') : <span className="warn-text">No project</span>}</li>
        <li>{[a.primary_language, ...a.languages.filter((l) => l !== a.primary_language)].map((l) => LANGUAGE_NAME[l] ?? l).join(' · ')}</li>
        <li>{a.number ? `${a.number.label}` : a.job === 'inbound' ? <span className="warn-text">No number</span> : 'Calls out'}</li>
        <li className="muted">v{a.published_version ?? 0} live · changed {ago(a.updated_at)}</li>
      </ul>
      <div className="card-actions">
        {a.published_version == null
          ? <button type="button" className="btn btn-small btn-primary" disabled={busy !== null} onClick={() => void run('pub', async () => { await publishAgent(a.id, 'First publish'); refresh(a.id) }, `${a.name} is live`)}>{busy === 'pub' ? 'Publishing…' : 'Publish'}</button>
          : live
            ? <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run('pause', async () => { await setTakingCalls(a, false); refresh(a.id) }, `${a.name} paused`)}><Pause size={15} aria-hidden="true" />Pause</button>
            : <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run('resume', async () => { await setTakingCalls(a, true); refresh(a.id) }, `${a.name} is taking calls`)}><Play size={15} aria-hidden="true" />Resume</button>}
        <button type="button" className="btn btn-small" onClick={() => setTesting(true)}><Phone size={15} aria-hidden="true" />Test call</button>
        {testing && <TestCall agent={a} onClose={() => setTesting(false)} />}
        <Link to={`/agents/${a.id}`} className="btn btn-small">Open</Link>
      </div>
    </article>
  )
}
