import { Activity, Blocks, Bot, CalendarClock, ChartColumn, Hash, Home, Inbox, LayoutGrid, MessagesSquare, Plus, Rocket, Settings, Users, Wallet, Zap, type LucideIcon } from 'lucide-react'

export type NavItem = { to: string; name: string; icon: LucideIcon; keywords?: string }
export type NavGroup = { id: string; name: string; items: NavItem[] }

export const HOME: NavItem = { to: '/', name: 'Home', icon: Home, keywords: 'command center dashboard today' }

/** The sidebar, in order. Agents by name are added between "All agents" and "New agent" from the database. */
export const GROUPS: NavGroup[] = [
  { id: 'agents', name: 'AI Agents', items: [
    { to: '/agents', name: 'All agents', icon: Bot, keywords: 'voice bots' },
    { to: '/agents/new', name: 'New agent', icon: Plus, keywords: 'create template wizard' },
  ] },
  { id: 'results', name: 'Results', items: [
    { to: '/leads', name: 'Leads', icon: Users, keywords: 'pipeline kanban prospects' },
    { to: '/conversations', name: 'Conversations', icon: MessagesSquare, keywords: 'calls recordings transcripts' },
    { to: '/performance', name: 'Performance', icon: ChartColumn, keywords: 'analytics charts funnel' },
  ] },
  { id: 'calling', name: 'Calling', items: [
    { to: '/campaigns', name: 'Campaigns', icon: Rocket, keywords: 'outbound lists dialler csv' },
    { to: '/instant', name: 'Instant leads', icon: Zap, keywords: 'auto call speed to lead queue meta' },
    { to: '/incoming', name: 'Incoming calls', icon: Inbox, keywords: 'inbound missed callers messages' },
    { to: '/follow-ups', name: 'Follow-ups', icon: CalendarClock, keywords: 'callbacks reminders overdue nurture tasks' },
  ] },
  { id: 'workspace', name: 'Workspace', items: [
    { to: '/projects', name: 'Projects', icon: LayoutGrid, keywords: 'inventory knowledge ira moonglade' },
    { to: '/numbers', name: 'Numbers & lines', icon: Hash, keywords: 'phone telephony line monitor' },
    { to: '/usage', name: 'Usage & cost', icon: Wallet, keywords: 'minutes spend rupees billing' },
    { to: '/integrations', name: 'Integrations', icon: Blocks, keywords: 'n8n whatsapp calendar crm' },
    { to: '/settings', name: 'Settings', icon: Settings, keywords: 'dnc notifications memory calling window' },
  ] },
]

export const ALL_ITEMS: NavItem[] = [HOME, ...GROUPS.flatMap((g) => g.items), { to: '/guide', name: 'Guide', icon: Activity, keywords: 'help how' }]

/** Which sidebar entry a path belongs to. */
export function navFor(path: string): string {
  if (path === '/') return '/'
  if (path === '/agents/new') return path
  const agent = /^\/agents\/([^/]+)/.exec(path)
  if (agent) return `/agents/${agent[1]}`
  const top = '/' + path.split('/')[1]
  return ALL_ITEMS.some((i) => i.to === top) ? top : path
}
