import { Bot, Plus } from 'lucide-react'
import { JOB_NAME, STATUS_NAME } from '../lib/db'
import { useAgent, useAgentsNav, useOnline } from '../lib/queries'
import { Link } from '../lib/router'
import { Planned } from './Planned'
import { Empty, Failed, Loading } from './states'

export function AgentsPage() {
  const online = useOnline()
  const agents = useAgentsNav()
  return (
    <Planned title="AI agents" phase={2} intro="One agent, one job: answer KONU's number, call new leads in seconds, or work through a campaign list." will={[
      'Filter by Live, Paused and Draft, with counts; search, filter by job, sort',
      "Each agent's projects, voice, language, number and today's calls, leads and qualified",
      'Test call, publish or pause, duplicate and archive',
    ]}>
      <section className="part" aria-label="Agents">
        {!online ? <Empty icon={Bot} title="Not connected" text="The local preview has no database. Sign in to see agents." />
          : agents.isPending ? <Loading rows={3} />
          : agents.isError ? <Failed what="the agents" retry={() => agents.refetch()} />
          : agents.data.length === 0 ? <Empty icon={Bot} title="No agents yet" text="Create the first one from a KONU template." action={<Link to="/agents/new" className="btn btn-primary"><Plus size={16} aria-hidden="true" />New agent</Link>} />
          : <ul className="simple-list">{agents.data.map((a) => <li key={a.id}><Link to={`/agents/${a.id}`}><b>{a.name}</b><span>{JOB_NAME[a.job]}</span><span className="badge" data-status={a.status}>{STATUS_NAME[a.status]}</span></Link></li>)}</ul>}
      </section>
    </Planned>
  )
}

export function AgentPage({ id }: { id: string }) {
  const online = useOnline()
  const agent = useAgent(id)
  if (online && agent.isPending) return <div className="page"><Loading rows={4} /></div>
  if (online && agent.isError) return <div className="page"><Failed what="this agent" retry={() => agent.refetch()} /></div>
  if (online && !agent.data) return <div className="page"><Empty icon={Bot} title="No such agent" text="It may have been archived." action={<Link to="/agents" className="btn">All agents</Link>} /></div>
  const a = agent.data
  return (
    <Planned title={a?.name ?? 'Agent'} phase={2} intro={a ? `${JOB_NAME[a.job]} · ${STATUS_NAME[a.status]}` : 'The local preview has no database.'} will={[
      'Overview with a go-live checklist, and today\'s numbers',
      'Job, call script, training, actions, outcomes, voice and settings tabs',
      'Rehearse, test call, publish; version history with restore',
    ]} />
  )
}
