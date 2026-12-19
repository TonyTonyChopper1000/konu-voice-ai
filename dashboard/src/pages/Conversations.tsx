// Every call, newest first: filter, search, open one, export.
import { Download, MessagesSquare, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CallDrawer, CallsTable, Pager, STATUS_NAME } from '../app/calls'
import { MoreFilters, Why } from '../app/kit'
import { Empty, Failed, Loading } from '../app/states'
import { useAction } from '../app/ui'
import { useAgents, useOutcomes } from '../lib/agents'
import { showDateTime } from '../lib/format'
import { showPhone } from '../lib/phone'
import { useOnline } from '../lib/queries'
import { downloadCsv, exportCalls, PAGE, useCallFeed, type CallFilter } from '../lib/results'
import { go } from '../lib/router'

export function ConversationsPage({ open }: { open?: string }) {
  const online = useOnline()
  const agents = useAgents()
  const outcomes = useOutcomes()
  const { busy, run } = useAction()
  const [f, setF] = useState<CallFilter>({ days: 7 })
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  // Search waits for a pause in typing.
  useEffect(() => { const t = setTimeout(() => { setF((x) => ({ ...x, q })); setPage(0) }, 300); return () => clearTimeout(t) }, [q])
  const set = (patch: Partial<CallFilter>) => { setF((x) => ({ ...x, ...patch })); setPage(0) }
  const feed = useCallFeed(f, page)

  const exportNow = () => run('csv', async () => {
    const rows = await exportCalls(f)
    downloadCsv(`konu-calls-${new Date().toISOString().slice(0, 10)}.csv`,
      ['When (IST)', 'Direction', 'Name', 'Phone', 'Agent', 'Seconds', 'Status', 'Outcome', 'Lead stage', 'Summary', 'Test'],
      rows.map((r) => [showDateTime(r.at), r.direction, r.lead_name, showPhone(r.phone), r.agent_name, r.duration_s, STATUS_NAME[r.status], r.outcome, r.lead_stage, r.summary, r.dry_run ? 'yes' : '']))
  })

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Conversations</h1>
          <p>Every call your agents made or answered, with the recording, what was said and what it led to.</p>
        </div>
        <Why why={online && !feed.data?.total && 'No calls to export'}><button type="button" className="btn" disabled={!online || busy !== null || !feed.data?.total} onClick={() => void exportNow()}><Download size={16} aria-hidden="true" />{busy ? 'Exporting…' : 'Export CSV'}</button></Why>
      </header>
      {!online ? <section className="part"><Empty icon={MessagesSquare} title="Not connected" text="Sign in to see conversations." /></section> : (
        <>
          <div className="toolbar">
            <div className="tabs" role="tablist" aria-label="Direction">
              {([['', 'All'], ['outbound', 'Outgoing'], ['inbound', 'Incoming']] as const).map(([d, name]) => (
                <button key={d} type="button" role="tab" aria-selected={(f.direction ?? '') === d} onClick={() => set({ direction: d })}>{name}</button>
              ))}
            </div>
            <label className="search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search calls</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or words in the summary" /></label>
            <select aria-label="When" value={f.days ?? 0} onChange={(e) => set({ days: Number(e.target.value) })}>
              <option value={1}>Today</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={0}>All time</option>
            </select>
            <select aria-label="Result" value={f.outcome || f.status || ''} onChange={(e) => {
              const v = e.target.value
              set(['answered', 'missed', 'live'].includes(v) ? { status: v as CallFilter['status'], outcome: '' } : { outcome: v, status: '' })
            }}>
              <option value="">Any result</option>
              <option value="answered">Answered</option><option value="missed">Not answered</option><option value="live">On the line now</option>
              <optgroup label="Outcome">{(outcomes.data ?? []).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</optgroup>
            </select>
            <select aria-label="Agent" value={f.agent ?? ''} onChange={(e) => set({ agent: e.target.value })}>
              <option value="">Every agent</option>
              {(agents.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <MoreFilters count={Number(Boolean(f.needsReview)) + Number(Boolean(f.tests))}>
              <label className="check"><input type="checkbox" checked={Boolean(f.needsReview)} onChange={(e) => set({ needsReview: e.target.checked })} />Needs review</label>
              <label className="check"><input type="checkbox" checked={Boolean(f.tests)} onChange={(e) => set({ tests: e.target.checked })} />Show test calls</label>
            </MoreFilters>
          </div>
          <section className="part flush">
            {feed.isPending ? <Loading rows={6} /> : feed.isError ? <Failed what="the calls" retry={() => feed.refetch()} />
              : feed.data.total === 0 ? <Empty icon={MessagesSquare} title={f.q || f.outcome || f.status || f.agent || f.needsReview ? 'No call matches' : 'No calls yet'} text={f.q || f.outcome || f.status || f.agent || f.needsReview ? 'Try a wider date range or clear the filters.' : 'Calls appear here as soon as they finish. Try a test call from an agent.'} />
              : (
                <>
                  <p className="result-count muted">{feed.data.total} call{feed.data.total === 1 ? '' : 's'}{feed.isFetching ? ' · updating…' : ''}</p>
                  <CallsTable rows={feed.data.rows} openId={open} onOpen={(id) => go(`/conversations/${id}`, true)} />
                  <Pager page={page} total={feed.data.total} size={PAGE} onPage={setPage} />
                </>
              )}
          </section>
        </>
      )}
      {open && online && <CallDrawer id={open} onClose={() => go('/conversations', true)} />}
    </div>
  )
}
