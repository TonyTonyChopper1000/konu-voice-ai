import type { ReactNode } from 'react'
import { matchPath } from '../lib/router'
import { CampaignPage, CampaignsPage, NewCampaignPage } from '../pages/Campaigns'
import { ConversationsPage } from '../pages/Conversations'
import { FollowUpsPage } from '../pages/FollowUps'
import { IncomingPage } from '../pages/Incoming'
import { InstantPage } from '../pages/Instant'
import { Guide } from '../pages/Guide'
import { IntegrationsPage } from '../pages/Integrations'
import { SettingsPage } from '../pages/Settings'
import { LeadsPage } from '../pages/Leads'
import { HomePage } from '../pages/Home'
import { PerformancePage } from '../pages/Performance'
import { UsagePage } from '../pages/Usage'
import { AgentDetailPage } from '../pages/agent/AgentDetail'
import { AgentsPage } from '../pages/Agents'
import { NewAgentPage } from '../pages/NewAgent'
import { NumbersPage } from '../pages/Numbers'
import { ProjectPage, ProjectsPage } from '../pages/Projects'

type Params = Record<string, string>
export type Route = { pattern: string; title: (p: Params) => string; render: (p: Params) => ReactNode; legacy?: string }

export const ROUTES: Route[] = [
  { pattern: '/', title: () => 'Home', render: () => <HomePage /> },

  { pattern: '/agents', title: () => 'AI agents', render: () => <AgentsPage /> },
  { pattern: '/agents/new', title: () => 'New agent', render: () => <NewAgentPage /> },
  { pattern: '/agents/:id', title: () => 'Agent', render: (p) => <AgentDetailPage id={p.id} /> },
  { pattern: '/agents/:id/:tab', title: () => 'Agent', render: (p) => <AgentDetailPage id={p.id} tab={p.tab} /> },

  { pattern: '/leads', title: () => 'Leads', render: () => <LeadsPage /> },
  { pattern: '/leads/:id', title: () => 'Lead', render: (p) => <LeadsPage open={p.id} /> },
  { pattern: '/conversations', title: () => 'Conversations', render: () => <ConversationsPage /> },
  { pattern: '/conversations/:id', title: () => 'Conversation', render: (p) => <ConversationsPage open={p.id} /> },
  { pattern: '/performance', title: () => 'Performance', render: () => <PerformancePage /> },

  { pattern: '/campaigns', title: () => 'Campaigns', render: () => <CampaignsPage /> },
  { pattern: '/campaigns/new', title: () => 'New campaign', render: () => <NewCampaignPage /> },
  { pattern: '/campaigns/:id', title: () => 'Campaign', render: (p) => <CampaignPage id={p.id} /> },
  { pattern: '/instant', title: () => 'Instant leads', render: () => <InstantPage /> },
  { pattern: '/follow-ups', title: () => 'Follow-ups', render: () => <FollowUpsPage /> },
  { pattern: '/incoming', title: () => 'Incoming calls', render: () => <IncomingPage /> },

  { pattern: '/projects', title: () => 'Projects', render: () => <ProjectsPage /> },
  { pattern: '/projects/:id', title: (p) => (p.id === 'new' ? 'New project' : 'Project'), render: (p) => <ProjectPage id={p.id} /> },
  { pattern: '/numbers', title: () => 'Numbers & lines', render: () => <NumbersPage /> },
  { pattern: '/usage', title: () => 'Usage & cost', render: () => <UsagePage /> },
  { pattern: '/integrations', title: () => 'Integrations', render: () => <IntegrationsPage /> },
  { pattern: '/settings', title: () => 'Settings', render: () => <SettingsPage /> },
  { pattern: '/guide', title: () => 'Guide', legacy: '/guide', render: () => <Guide /> },
]

/** Old addresses that moved. */
export const MOVED: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^\/calls$/, () => '/conversations'],
  [/^\/calls\/(.+)$/, (m) => `/conversations/${m[1]}`],
  [/^\/analytics$/, () => '/performance'],
]

export function resolve(path: string): { route: Route; params: Params } | null {
  for (const route of ROUTES) {
    const params = matchPath(route.pattern, path)
    if (params) return { route, params }
  }
  return null
}
