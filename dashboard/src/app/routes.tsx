import type { ReactNode } from 'react'
import { matchPath } from '../lib/router'
import { Analytics } from '../pages/Analytics'
import { ConversationsPage } from '../pages/Conversations'
import { IncomingPage } from '../pages/Incoming'
import { Guide } from '../pages/Guide'
import { Integrations } from '../pages/Integrations'
import { LeadsPage } from '../pages/Leads'
import { Today } from '../pages/Today'
import { AgentDetailPage } from '../pages/agent/AgentDetail'
import { AgentsPage } from '../pages/Agents'
import { NewAgentPage } from '../pages/NewAgent'
import { NumbersPage } from '../pages/Numbers'
import { ProjectPage, ProjectsPage } from '../pages/Projects'
import { Planned, SampleNote } from './Planned'

type Params = Record<string, string>
export type Route = { pattern: string; title: (p: Params) => string; render: (p: Params) => ReactNode; legacy?: string }

const planned = (title: string, phase: number, intro: string, will: string[]): Omit<Route, 'pattern'> =>
  ({ title: () => title, render: () => <Planned title={title} phase={phase} intro={intro} will={will} /> })

export const ROUTES: Route[] = [
  { pattern: '/', title: () => 'Home', legacy: '/', render: () => <><SampleNote phase={6} /><Today /></> },

  { pattern: '/agents', title: () => 'AI agents', render: () => <AgentsPage /> },
  { pattern: '/agents/new', title: () => 'New agent', render: () => <NewAgentPage /> },
  { pattern: '/agents/:id', title: () => 'Agent', render: (p) => <AgentDetailPage id={p.id} /> },
  { pattern: '/agents/:id/:tab', title: () => 'Agent', render: (p) => <AgentDetailPage id={p.id} tab={p.tab} /> },

  { pattern: '/leads', title: () => 'Leads', render: () => <LeadsPage /> },
  { pattern: '/leads/:id', title: () => 'Lead', render: (p) => <LeadsPage open={p.id} /> },
  { pattern: '/conversations', title: () => 'Conversations', render: () => <ConversationsPage /> },
  { pattern: '/conversations/:id', title: () => 'Conversation', render: (p) => <ConversationsPage open={p.id} /> },
  { pattern: '/performance', title: () => 'Performance', render: () => <><SampleNote phase={6} /><Analytics /></> },

  { pattern: '/campaigns', ...planned('Campaigns', 5, 'Dial an uploaded or filtered list on a schedule, with retries.', [
    'Upload CSV or Excel, map the columns, and see bad numbers, duplicates and DNC hits before saving',
    'Build a list from a lead filter',
    'Calling window (10:00–19:00 IST by default), retries, attempts and a share of the 4 lines',
    'Live progress, outcomes, pause and resume, export',
  ]) },
  { pattern: '/instant', ...planned('Instant leads', 5, 'Every new lead is called within seconds of arriving.', [
    'Live activity feed and queue: call now, retry, cancel',
    'Sources: Meta Lead Ads, website forms, portal emails, manual',
    'Speed to lead, answered, qualified and never reached',
  ]) },
  { pattern: '/incoming', title: () => 'Incoming calls', render: () => <IncomingPage /> },

  { pattern: '/projects', title: () => 'Projects', render: () => <ProjectsPage /> },
  { pattern: '/projects/:id', title: (p) => (p.id === 'new' ? 'New project' : 'Project'), render: (p) => <ProjectPage id={p.id} /> },
  { pattern: '/numbers', title: () => 'Numbers & lines', render: () => <NumbersPage /> },
  { pattern: '/usage', ...planned('Usage & cost', 6, 'Minutes and spend. Nothing to buy here.', [
    'Minutes by agent, campaign and day',
    'Telephony, voice and AI cost per call, from the rates in Settings',
    'Cost per lead, per qualified lead and per site visit, in ₹',
  ]) },
  { pattern: '/integrations', title: () => 'Integrations', render: () => <Integrations /> },
  { pattern: '/settings', ...planned('Settings', 7, 'How KONU Voice behaves everywhere.', [
    'Business name, default language, calling window and quiet hours',
    'Notifications: hot lead, visit booked, callback, campaign finished, agent struggling, n8n failure, morning brief',
    'Caller memory, the DNC list, recording retention, consent and AI-disclosure wording',
  ]) },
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
