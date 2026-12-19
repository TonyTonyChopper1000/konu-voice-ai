// The rows the app reads so far. Generated types replace this once the schema is pushed.
export type LineState = 'idle' | 'reserved' | 'ringing' | 'talking' | 'wrap_up'
export type AgentStatus = 'draft' | 'testing' | 'live' | 'paused' | 'archived'
export type AgentJob = 'inbound' | 'instant' | 'campaign'

export type LineRow = {
  id: number
  state: LineState
  since: string | null
  agent: { name: string } | null
  lead: { name: string | null; phone: string } | null
}
export type AgentNav = { id: string; name: string; status: AgentStatus; job: AgentJob }
export type NotificationRow = { id: string; kind: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }
export type LeadHit = { id: string; name: string | null; phone: string; stage: string }

export const JOB_NAME: Record<AgentJob, string> = { inbound: 'Inbound receptionist', instant: 'Instant caller', campaign: 'Campaign caller' }
export const STATUS_NAME: Record<AgentStatus, string> = { draft: 'Draft', testing: 'Testing', live: 'Live', paused: 'Paused', archived: 'Archived' }
