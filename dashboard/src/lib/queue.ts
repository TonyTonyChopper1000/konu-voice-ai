// Instant leads and campaigns: the queue, lead sources, lists and campaign progress.
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { dispatch } from './calls'
import { useOnline, useRealtime } from './queries'
import { supabase } from './supabase'

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

// ---------------------------------------------------------------- instant leads

export type QueueStatus = 'pending' | 'dialling' | 'done' | 'failed' | 'canceled'
export type FeedItem = {
  id: string; status: QueueStatus; reason: string; source: string | null; attempts: number
  received_at: string; next_attempt_at: string; first_dial_at: string | null; error: string | null; last_call_id: string | null
  lead_id: string; lead_name: string | null; phone: string; is_hot: boolean; lead_stage: string
  agent_id: string | null; agent_name: string | null; speed_s: number | null
  call_status: string | null; call_outcome: string | null; answered_at: string | null
}

export const INSTANT_KEY = ['instant'] as const

/** The queue and the last 7 days, newest first. */
export function useInstantFeed() {
  const online = useOnline()
  useRealtime('instant_queue', [INSTANT_KEY], online)
  return useQuery({
    queryKey: [...INSTANT_KEY, 'feed'],
    enabled: online,
    refetchInterval: 30_000,
    queryFn: async () => must(await supabase.from('instant_feed').select('*').gte('received_at', new Date(Date.now() - 7 * 86_400_000).toISOString()).order('received_at', { ascending: false }).limit(500)) as FeedItem[],
  })
}

export type InstantStats = { leads: number; dialled: number; within: number; median: number | null; answered: number; qualified: number; neverReached: number; waiting: number }

/** Today's numbers (IST) from the feed. `target` is the agents' speed target in seconds. */
export function instantStats(rows: FeedItem[], target = 60): InstantStats {
  const ist = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10)
  const todayIst = ist(new Date().toISOString())
  const today = rows.filter((r) => ist(r.received_at) === todayIst && r.reason === 'new_lead')
  const speeds = today.map((r) => r.speed_s).filter((s): s is number => s !== null && s >= 0).sort((a, b) => a - b)
  return {
    leads: today.length,
    dialled: speeds.length,
    within: speeds.filter((s) => s <= target).length,
    median: speeds.length ? speeds[Math.floor((speeds.length - 1) / 2)] : null,
    answered: today.filter((r) => r.answered_at).length,
    qualified: today.filter((r) => r.call_outcome === 'qualified').length,
    neverReached: today.filter((r) => r.status === 'failed').length,
    waiting: rows.filter((r) => r.status === 'pending' || r.status === 'dialling').length,
  }
}

export async function retryNow(id: string) {
  must(await supabase.from('instant_queue').update({ status: 'pending', next_attempt_at: new Date().toISOString(), error: null }).eq('id', id))
  return dispatch('tick')
}
export async function cancelQueued(id: string) {
  must(await supabase.from('instant_queue').update({ status: 'canceled', error: 'Cancelled by the admin' }).eq('id', id).in('status', ['pending']))
}

export type RetryPolicy = { mode: 'agent' } | { mode: 'daily'; days: number }
export type LeadSource = { id: string; kind: string; name: string; agent_id: string | null; config: Record<string, unknown>; enabled: boolean; last_event_at: string | null; retry_policy?: RetryPolicy }
export const SOURCE_KINDS: { id: string; name: string; hint: string }[] = [
  { id: 'meta', name: 'Meta lead ads', hint: 'Facebook and Instagram lead forms' },
  { id: 'google', name: 'Google lead forms', hint: 'Google Ads lead form extension' },
  { id: 'website', name: 'Website forms', hint: 'Your site\'s enquiry form' },
  { id: 'social', name: 'Social', hint: 'Leads from social posts and DMs' },
  { id: 'whatsapp', name: 'WhatsApp', hint: 'A new number writing to your WhatsApp' },
  { id: 'portal', name: 'Property portals', hint: '99acres, MagicBricks, Housing' },
  { id: 'sheet', name: 'Google Sheets', hint: 'New rows in a connected sheet' },
  { id: 'manual', name: 'Added by hand', hint: 'Leads you add in the console' },
]

export function useLeadSources() {
  const online = useOnline()
  return useQuery({
    queryKey: [...INSTANT_KEY, 'sources'],
    enabled: online,
    queryFn: async () => must(await supabase.from('lead_sources').select('id, kind, name, agent_id, config, enabled, last_event_at, retry_policy').order('created_at')) as LeadSource[],
  })
}

export async function saveLeadSource(s: Partial<LeadSource> & { kind: string; name: string }) {
  const { id, last_event_at: _l, ...rest } = s
  if (id) must(await supabase.from('lead_sources').update(rest).eq('id', id))
  else must(await supabase.from('lead_sources').insert(rest))
}
export async function deleteLeadSource(id: string) {
  must(await supabase.from('lead_sources').delete().eq('id', id))
}

// ---------------------------------------------------------------- campaigns

export type CampaignStatus = 'draft' | 'scheduled' | 'running' | 'paused' | 'stopped' | 'completed'
export type Campaign = {
  id: string; name: string; agent_id: string; list_id: string | null; status: CampaignStatus
  window_start: string; window_end: string; no_sundays: boolean; retry_policy: { delays_min?: number[] }; max_attempts: number; concurrency_share: number
  starts_at: string | null; started_at: string | null; finished_at: string | null; created_at: string
  agent?: { name: string; status: string; taking_calls: boolean } | null
  list?: { name: string; row_count: number } | null
}
export type Progress = { campaign_id: string; contacts: number; queued: number; dialling: number; reached: number; not_reached: number; skipped_dnc: number; dropped: number; calls: number; qualified: number; interested: number; seconds: number }

export const STATUS_LABEL: Record<CampaignStatus, string> = { draft: 'Draft', scheduled: 'Scheduled', running: 'Running', paused: 'Paused', stopped: 'Stopped', completed: 'Completed' }
export const CAMPAIGNS_KEY = ['campaigns'] as const
const CAMPAIGN_COLS = '*, agent:agents(name, status, taking_calls), list:campaign_lists(name, row_count)'

export function useCampaigns() {
  const online = useOnline()
  useRealtime('campaign_contacts', [CAMPAIGNS_KEY], online)
  return useQuery({
    queryKey: [...CAMPAIGNS_KEY, 'all'],
    enabled: online,
    refetchInterval: 20_000,
    queryFn: async () => {
      const [c, p] = await Promise.all([
        supabase.from('campaigns').select(CAMPAIGN_COLS).order('created_at', { ascending: false }),
        supabase.from('campaign_progress').select('*'),
      ])
      const prog = new Map((must(p) as Progress[]).map((x) => [x.campaign_id, x]))
      return (must(c) as unknown as Campaign[]).map((x) => ({ ...x, progress: prog.get(x.id) }))
    },
  })
}

export function useCampaign(id: string) {
  const online = useOnline()
  return useQuery({
    queryKey: [...CAMPAIGNS_KEY, id],
    enabled: online,
    refetchInterval: 15_000,
    queryFn: async () => {
      const [c, p] = await Promise.all([
        supabase.from('campaigns').select(CAMPAIGN_COLS).eq('id', id).maybeSingle(),
        supabase.from('campaign_progress').select('*').eq('campaign_id', id).maybeSingle(),
      ])
      const camp = must(c) as unknown as Campaign | null
      return camp ? { ...camp, progress: must(p) as Progress | null } : null
    },
  })
}

export type Contact = { id: string; phone: string; status: string; attempts: number; last_attempt_at: string | null; next_attempt_at: string | null; last_outcome: string | null; last_call_id: string | null; variables: Record<string, string>; lead_id: string | null; lead?: { name: string | null } | null }
export const CONTACT_PAGE = 50

export function useContacts(id: string, status: string, page: number) {
  const online = useOnline()
  return useQuery({
    queryKey: [...CAMPAIGNS_KEY, id, 'contacts', status, page],
    enabled: online,
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
    queryFn: async () => {
      let q = supabase.from('campaign_contacts').select('id, phone, status, attempts, last_attempt_at, next_attempt_at, last_outcome, last_call_id, variables, lead_id, lead:leads(name)', { count: 'exact' }).eq('campaign_id', id)
      if (status) q = q.eq('status', status)
      const { data, error, count } = await q.order('last_attempt_at', { ascending: false, nullsFirst: false }).order('id').range(page * CONTACT_PAGE, page * CONTACT_PAGE + CONTACT_PAGE - 1)
      if (error) throw new Error(error.message)
      const rows = (data ?? []) as unknown as Contact[]
      return { rows, total: Math.max(count ?? 0, page * CONTACT_PAGE + rows.length) }
    },
  })
}

export async function allContacts(id: string): Promise<Contact[]> {
  return must(await supabase.from('campaign_contacts').select('id, phone, status, attempts, last_attempt_at, next_attempt_at, last_outcome, last_call_id, variables, lead_id, lead:leads(name)').eq('campaign_id', id).order('id').range(0, 19999)) as unknown as Contact[]
}

export type ListResult = { list_id: string; rows: number; invalid: number; duplicates: number; dnc: number }

export async function uploadList(name: string, rows: { phone: string; name?: string; variables?: Record<string, string> }[], columnMap: unknown): Promise<ListResult> {
  return must(await supabase.rpc('create_campaign_list', { p_name: name, p_rows: rows, p_column_map: columnMap })) as ListResult
}
export async function listFromLeads(name: string, filter: { stages?: string[]; project_id?: string; source?: string; hot?: boolean; ad_platform?: string; ad_campaign_id?: string; from?: string; to?: string }): Promise<ListResult> {
  return must(await supabase.rpc('create_list_from_leads', { p_name: name, p_filter: filter })) as ListResult
}

export function useLists() {
  const online = useOnline()
  return useQuery({
    queryKey: [...CAMPAIGNS_KEY, 'lists'],
    enabled: online,
    queryFn: async () => must(await supabase.from('campaign_lists').select('id, name, source, row_count, invalid_count, duplicate_count, dnc_count, created_at').order('created_at', { ascending: false }).limit(50)) as { id: string; name: string; source: string; row_count: number; invalid_count: number; duplicate_count: number; dnc_count: number; created_at: string }[],
  })
}

export type NewCampaign = Pick<Campaign, 'name' | 'agent_id' | 'list_id' | 'window_start' | 'window_end' | 'no_sundays' | 'max_attempts' | 'concurrency_share' | 'starts_at'> & { retry_policy: { delays_min: number[] }; consent_basis?: 'enquired' | 'promotional' }

export async function createCampaign(c: NewCampaign): Promise<string> {
  return (must(await supabase.from('campaigns').insert(c).select('id').single()) as { id: string }).id
}

/** Starts (or schedules, or resumes) a campaign and dials straight away if it is running. */
export async function launch(id: string) {
  const r = must(await supabase.rpc('launch_campaign', { p_campaign: id })) as { added: number; status: CampaignStatus }
  if (r.status === 'running') await dispatch('tick')
  return r
}
export async function pause(id: string) {
  must(await supabase.from('campaigns').update({ status: 'paused' }).eq('id', id).in('status', ['running', 'scheduled']))
}
export async function stop(id: string) {
  must(await supabase.rpc('stop_campaign', { p_campaign: id }))
}
export async function updateCampaign(id: string, patch: Partial<NewCampaign>) {
  must(await supabase.from('campaigns').update(patch).eq('id', id))
}

export function useQueueRefresh() {
  const qc = useQueryClient()
  return () => { void qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY }); void qc.invalidateQueries({ queryKey: INSTANT_KEY }) }
}
