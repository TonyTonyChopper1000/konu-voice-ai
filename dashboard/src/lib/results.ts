// Reading and changing calls and leads for Conversations, Leads and Incoming calls.
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useOnline, useRealtime } from './queries'
import { supabase } from './supabase'

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

// ---------------------------------------------------------------- calls

export type CallStatus = 'queued' | 'ringing' | 'in_progress' | 'completed' | 'no_answer' | 'busy' | 'failed' | 'canceled'
export type FeedRow = {
  id: string; direction: 'inbound' | 'outbound'; status: CallStatus; outcome: string | null; dry_run: boolean; reviewed: boolean; flagged_for_training: boolean
  agent_id: string | null; agent_name: string | null; lead_id: string | null; lead_name: string | null; lead_stage: LeadStage | null; lead_hot: boolean | null
  phone: string | null; number_id: string | null; number_label: string | null; campaign_id: string | null
  at: string; answered_at: string | null; ended_at: string | null; duration_s: number | null; summary: string | null; end_reason: string | null
  cost_inr: number | null; attempt: number; has_recording: boolean; has_transcript: boolean
}

export type CallFilter = {
  direction?: 'inbound' | 'outbound' | ''
  outcome?: string
  status?: 'answered' | 'missed' | 'live' | ''
  agent?: string
  days?: number          // 0 = all time
  q?: string
  needsReview?: boolean
  reviewed?: boolean      // Incoming: resolved (true) / open (false)
  tests?: boolean         // include test calls
}
export const PAGE = 50

const MISSED: CallStatus[] = ['no_answer', 'busy', 'failed', 'canceled']
const LIVE: CallStatus[] = ['queued', 'ringing', 'in_progress']

/** Builds the call_feed query for a filter. Shared by the table and the CSV export. */
function feed(f: CallFilter, select = '*', count = false) {
  let q = supabase.from('call_feed').select(select, count ? { count: 'exact' } : undefined)
  if (!f.tests) q = q.eq('dry_run', false)
  if (f.direction) q = q.eq('direction', f.direction)
  if (f.outcome) q = q.eq('outcome', f.outcome)
  if (f.status === 'answered') q = q.not('answered_at', 'is', null)
  if (f.status === 'missed') q = q.in('status', MISSED)
  if (f.status === 'live') q = q.in('status', LIVE)
  if (f.agent) q = q.eq('agent_id', f.agent)
  if (f.days) q = q.gte('at', new Date(Date.now() - f.days * 86_400_000).toISOString())
  if (f.needsReview) q = q.eq('reviewed', false).not('answered_at', 'is', null)
  if (f.reviewed !== undefined) q = q.eq('reviewed', f.reviewed)
  const words = (f.q ?? '').replace(/[^\p{L}\p{N} +]/gu, ' ').trim()
  if (words.length >= 2) {
    const digits = words.replace(/\D/g, '')
    q = q.or([`lead_name.ilike.%${words}%`, `summary.ilike.%${words}%`, ...(digits.length >= 3 ? [`phone.like.%${digits}%`] : [])].join(','))
  }
  return q.order('at', { ascending: false })
}

export function useCallFeed(f: CallFilter, page: number) {
  const online = useOnline()
  const key = ['calls', 'feed', f, page] as const
  useRealtime('calls', [['calls', 'feed']], online)
  return useQuery({
    queryKey: key,
    enabled: online,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error, count } = await feed(f, '*', true).range(page * PAGE, page * PAGE + PAGE - 1)
      if (error) throw new Error(error.message)
      const rows = (data ?? []) as unknown as FeedRow[]
      return { rows, total: Math.max(count ?? 0, page * PAGE + rows.length) }
    },
  })
}

/** Every call matching the filter (up to 5,000), for CSV. */
export async function exportCalls(f: CallFilter): Promise<FeedRow[]> {
  return must(await feed(f).range(0, 4999)) as unknown as FeedRow[]
}

export type Turn = { speaker?: string; role?: string; text: string; lang?: string; start_s?: number; end_s?: number }
export type CallFull = FeedRow & {
  transcript: Turn[] | null; extracted: Record<string, unknown>; insights: Record<string, unknown>
  recording_path: string | null; recording_url: string | null; notes: string | null; from_e164: string | null; to_e164: string | null
}

export function useCall(id: string | null) {
  const online = useOnline()
  useRealtime('calls', [['calls', 'one', id]], online && Boolean(id))
  return useQuery({
    queryKey: ['calls', 'one', id],
    enabled: online && Boolean(id),
    queryFn: async () => {
      const [feedRow, raw] = await Promise.all([
        supabase.from('call_feed').select('*').eq('id', id!).maybeSingle(),
        supabase.from('calls').select('transcript, extracted, insights, recording_path, recording_url, notes, from_e164, to_e164').eq('id', id!).maybeSingle(),
      ])
      const f = must(feedRow) as FeedRow | null
      if (!f) return null
      return { ...f, ...(must(raw) as object) } as CallFull
    },
  })
}

export async function updateCall(id: string, patch: Partial<Pick<CallFull, 'reviewed' | 'flagged_for_training' | 'notes'>>) {
  must(await supabase.from('calls').update(patch).eq('id', id))
}

/** A playable address for the recording: a 10-minute link to the private bucket, or the provider's own. */
export async function recordingLink(c: Pick<CallFull, 'recording_path' | 'recording_url'>): Promise<string | null> {
  if (c.recording_path) {
    const { data, error } = await supabase.storage.from('recordings').createSignedUrl(c.recording_path, 600)
    if (!error) return data.signedUrl
  }
  return c.recording_url && c.recording_url.startsWith('https://') ? c.recording_url : null
}

// ---------------------------------------------------------------- leads

export type LeadStage = 'new' | 'contacted' | 'interested' | 'visit_scheduled' | 'visited' | 'negotiation' | 'booked' | 'lost'
export const STAGES: { id: LeadStage; name: string }[] = [
  { id: 'new', name: 'New' }, { id: 'contacted', name: 'Contacted' }, { id: 'interested', name: 'Interested' },
  { id: 'visit_scheduled', name: 'Visit scheduled' }, { id: 'visited', name: 'Visited' }, { id: 'negotiation', name: 'Negotiation' },
  { id: 'booked', name: 'Booked' }, { id: 'lost', name: 'Lost' },
]
export const stageName = (s: string | null | undefined) => STAGES.find((x) => x.id === s)?.name ?? '—'

export type Lead = {
  id: string; phone: string; name: string | null; email: string | null; project_id: string | null; source: string | null; channel: string | null
  stage: LeadStage; score: number | null; is_hot: boolean; assigned_to: string | null; captured: Record<string, unknown>; tags: string[]
  notes: string | null; consent: boolean; dnc: boolean; last_contacted_at: string | null; next_action: string | null; next_action_at: string | null
  created_at: string; updated_at: string; project?: { name: string } | null
  ad_platform?: string | null; attribution?: Record<string, string>
}
export type LeadFilter = { q?: string; project?: string; source?: string; hot?: boolean; owner?: string; stage?: LeadStage | '' }
const LEAD_COLS = 'id, phone, name, email, project_id, source, channel, stage, score, is_hot, assigned_to, captured, tags, notes, consent, dnc, last_contacted_at, next_action, next_action_at, created_at, updated_at, ad_platform, attribution, project:projects(name)'

function leadQuery(f: LeadFilter, count = false) {
  let q = supabase.from('leads').select(LEAD_COLS, count ? { count: 'exact' } : undefined)
  if (f.project) q = q.eq('project_id', f.project)
  if (f.source) q = q.eq('source', f.source)
  if (f.hot) q = q.eq('is_hot', true)
  if (f.owner) q = q.eq('assigned_to', f.owner)
  if (f.stage) q = q.eq('stage', f.stage)
  const words = (f.q ?? '').replace(/[^\p{L}\p{N} @.+]/gu, ' ').trim()
  if (words.length >= 2) {
    const digits = words.replace(/\D/g, '')
    q = q.or([`name.ilike.%${words}%`, `email.ilike.%${words}%`, ...(digits.length >= 3 ? [`phone.like.%${digits}%`] : [])].join(','))
  }
  return q
}

export const LEADS_KEY = ['leads'] as const

/** Up to 100 most recently changed leads per stage, for the board. */
export function useLeadBoard(f: LeadFilter, on = true) {
  const online = useOnline()
  return useQuery({
    queryKey: [...LEADS_KEY, 'board', f],
    enabled: online && on,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const lists = await Promise.all(STAGES.map((s) => leadQuery({ ...f, stage: s.id }).order('is_hot', { ascending: false }).order('updated_at', { ascending: false }).limit(100)))
      return Object.fromEntries(STAGES.map((s, i) => [s.id, must(lists[i]) as unknown as Lead[]])) as Record<LeadStage, Lead[]>
    },
  })
}

export function useLeadList(f: LeadFilter, page: number, on = true) {
  const online = useOnline()
  return useQuery({
    queryKey: [...LEADS_KEY, 'list', f, page],
    enabled: online && on,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error, count } = await leadQuery(f, true).order('updated_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
      if (error) throw new Error(error.message)
      const rows = (data ?? []) as unknown as Lead[]
      return { rows, total: Math.max(count ?? 0, page * PAGE + rows.length) }
    },
  })
}

export async function exportLeads(f: LeadFilter): Promise<Lead[]> {
  return must(await leadQuery(f).order('updated_at', { ascending: false }).range(0, 4999)) as unknown as Lead[]
}

export function useStageCounts() {
  const online = useOnline()
  return useQuery({
    queryKey: [...LEADS_KEY, 'counts'],
    enabled: online,
    queryFn: async () => {
      const rows = must(await supabase.from('lead_stage_counts').select('stage, leads, hot')) as { stage: LeadStage; leads: number; hot: number }[]
      return Object.fromEntries(rows.map((r) => [r.stage, r])) as Partial<Record<LeadStage, { leads: number; hot: number }>>
    },
  })
}

export function useLeadSources() {
  const online = useOnline()
  return useQuery({
    queryKey: [...LEADS_KEY, 'sources'],
    enabled: online,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows = must(await supabase.from('leads').select('source, assigned_to').limit(2000)) as { source: string | null; assigned_to: string | null }[]
      return {
        sources: [...new Set(rows.map((r) => r.source).filter(Boolean) as string[])].sort(),
        owners: [...new Set(rows.map((r) => r.assigned_to).filter(Boolean) as string[])].sort(),
      }
    },
  })
}

export type LeadEvent = { id: string; kind: string; title: string; data: Record<string, unknown>; call_id: string | null; occurred_at: string }

export function useLead(id: string | null) {
  const online = useOnline()
  return useQuery({
    queryKey: [...LEADS_KEY, 'one', id],
    enabled: online && Boolean(id),
    queryFn: async () => {
      const [lead, events, calls] = await Promise.all([
        supabase.from('leads').select(LEAD_COLS).eq('id', id!).maybeSingle(),
        supabase.from('lead_events').select('id, kind, title, data, call_id, occurred_at').eq('lead_id', id!).order('occurred_at', { ascending: false }).limit(100),
        supabase.from('call_feed').select('*').eq('lead_id', id!).eq('dry_run', false).order('at', { ascending: false }).limit(50),
      ])
      const l = must(lead) as unknown as Lead | null
      if (!l) return null
      const dncEntry = l.dnc ? must(await supabase.from('dnc').select('reason, source, added_at').eq('phone', l.phone).maybeSingle()) as { reason: string | null; source: string; added_at: string } | null : null
      return { lead: l, events: must(events) as LeadEvent[], calls: must(calls) as unknown as FeedRow[], dncEntry }
    },
  })
}

export type LeadPatch = Partial<Pick<Lead, 'name' | 'email' | 'project_id' | 'source' | 'stage' | 'is_hot' | 'assigned_to' | 'notes' | 'next_action' | 'next_action_at' | 'consent' | 'tags'>>

export async function updateLead(id: string, patch: LeadPatch) {
  must(await supabase.from('leads').update(patch).eq('id', id))
}

export async function addLeadNote(id: string, text: string) {
  must(await supabase.from('lead_events').insert({ lead_id: id, kind: 'note', title: text.trim().slice(0, 300), data: { by: 'admin' } }))
}

export async function createLead(l: { phone: string; name?: string; email?: string; project_id?: string | null; source?: string; consent?: boolean }): Promise<string> {
  const row = { ...l, consent_at: l.consent ? new Date().toISOString() : null }
  const { data, error } = await supabase.from('leads').insert(row).select('id').single()
  if (error) throw new Error(error.code === '23505' ? 'A lead with this phone number already exists.' : error.message)
  return (data as { id: string }).id
}

export async function setDnc(phone: string, on: boolean, reason = 'Added by the admin') {
  if (on) must(await supabase.from('dnc').upsert({ phone, reason, source: 'manual' }, { onConflict: 'phone', ignoreDuplicates: true }))
  else must(await supabase.from('dnc').delete().eq('phone', phone))
}

export function useResultsRefresh() {
  const qc = useQueryClient()
  return () => { void qc.invalidateQueries({ queryKey: LEADS_KEY }); void qc.invalidateQueries({ queryKey: ['calls'] }) }
}

// ---------------------------------------------------------------- incoming

export type Missed = { phone: string; tries: number; last_at: string; number_id: string | null; lead_id: string | null; lead_name: string | null; dnc: boolean | null; reached_since: boolean }

export function useMissedCallers() {
  const online = useOnline()
  useRealtime('calls', [['calls', 'missed']], online)
  return useQuery({
    queryKey: ['calls', 'missed'],
    enabled: online,
    queryFn: async () => must(await supabase.from('missed_callers').select('*').order('last_at', { ascending: false }).limit(200)) as Missed[],
  })
}

/** Leads waiting for a call back, soonest first. */
export function useCallbacks() {
  const online = useOnline()
  return useQuery({
    queryKey: [...LEADS_KEY, 'callbacks'],
    enabled: online,
    queryFn: async () => must(await supabase.from('leads').select(LEAD_COLS).not('next_action_at', 'is', null).eq('dnc', false).neq('stage', 'lost').order('next_action_at').limit(100)) as unknown as Lead[],
  })
}

// ---------------------------------------------------------------- CSV

export function downloadCsv(name: string, head: string[], rows: unknown[][]) {
  const cell = (v: unknown) => {
    const s = String(v ?? '').replace(/"/g, '""')
    return `"${/^[=+\-@]/.test(s) ? `'${s}` : s}"` // no formulas when opened in Excel
  }
  const text = [head, ...rows].map((r) => r.map(cell).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([`\ufeff${text}`], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
