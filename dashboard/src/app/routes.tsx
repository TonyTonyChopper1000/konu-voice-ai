import type { ReactNode } from 'react'
import { callById } from '../data/day'
import { matchPath } from '../lib/router'
import { Analytics } from '../pages/Analytics'
import { Calls } from '../pages/Calls'
import { Guide } from '../pages/Guide'
import { Integrations } from '../pages/Integrations'
import { Leads } from '../pages/Leads'
import { Today } from '../pages/Today'
import { AgentPage, AgentsPage } from './AgentsPlanned'
import { Planned, SampleNote } from './Planned'

type Params = Record<string, string>
export type Route = { pattern: string; title: (p: Params) => string; render: (p: Params) => ReactNode; legacy?: string }

const planned = (title: string, phase: number, intro: string, will: string[]): Omit<Route, 'pattern'> =>
  ({ title: () => title, render: () => <Planned title={title} phase={phase} intro={intro} will={will} /> })

export const ROUTES: Route[] = [
  { pattern: '/', title: () => 'Home', legacy: '/', render: () => <><SampleNote phase={6} /><Today /></> },

  { pattern: '/agents', title: () => 'AI agents', render: () => <AgentsPage /> },
  { pattern: '/agents/new', ...planned('New agent', 2, 'Describe the job in one sentence, or start from a KONU template.', [
    'Templates: inbound receptionist, new-lead instant caller, visit confirmation, post-visit follow-up, re-engage cold leads, broker outreach, launch EOI',
    'Pick the job, projects, languages and voice',
    'A draft script, facts, rules and capture fields written for you, saved as a Draft',
  ]) },
  { pattern: '/agents/:id', title: () => 'Agent', render: (p) => <AgentPage id={p.id} /> },
  { pattern: '/agents/:id/:tab', title: () => 'Agent', render: (p) => <AgentPage id={p.id} /> },

  { pattern: '/leads', title: () => 'Leads', legacy: '/leads', render: () => <><SampleNote phase={4} /><Leads /></> },
  { pattern: '/conversations', title: () => 'Conversations', render: () => <><SampleNote phase={4} /><Calls /></> },
  { pattern: '/conversations/:id', title: (p) => (callById(p.id) ? `Call with ${callById(p.id)!.name}` : 'Conversation'), render: (p) => <><SampleNote phase={4} /><Calls open={callById(p.id)} /></> },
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
  { pattern: '/incoming', ...planned('Incoming calls', 4, 'Calls to KONU numbers, answered by your receptionist agent.', [
    'Which number goes to which agent, and its hours',
    'All, open and resolved calls',
    'Messages and callback requests, and missed callers from the last 30 days',
  ]) },

  { pattern: '/projects', ...planned('Projects', 2, 'KONU inventory. Agents learn their facts from the projects they are given.', [
    'Name, developer, location, configurations, price band, possession, amenities, RERA number',
    'Brochure, location pin and site-visit slots',
    'IRA Moonglade (IRA Realty, Kokapet) is already in the database as the first active project',
  ]) },
  { pattern: '/numbers', ...planned('Numbers & lines', 3, 'KONU numbers and the 4 calling lines.', [
    'Each number: label, type, assigned agent, inbound on or off',
    'Line monitor: the 4 lines live',
    'Consented contacts only, the calling window, automatic DNC on opt-out, TRAI DND and DLT',
  ]) },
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
