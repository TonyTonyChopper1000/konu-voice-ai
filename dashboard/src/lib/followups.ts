// Follow-ups: every lead's next action with its due time (migration 0011). Calls go out by themselves when due;
// WhatsApp reminders go with the WhatsApp sender; tasks are for a person.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOnline, useRealtime } from './queries'
import { supabase } from './supabase'

export type FollowUp = {
  id: string; lead_id: string; kind: string; channel: 'call' | 'whatsapp' | 'task'; due_at: string
  status: 'pending' | 'queued' | 'done' | 'canceled'; owner: string | null; note: string | null
  lead: { name: string | null; phone: string; stage: string; dnc: boolean } | null
}
export type Pilot = { day: string; connected: number; qualified: number; bookings: number; visits_attended: number; opt_outs: number; failed_handovers: number; overdue_callbacks: number }

export const KIND_NAME: Record<string, string> = {
  callback: 'Call back', handover: 'Handover follow-up', visit_confirm: 'Visit confirmation', visit_reminder: 'Visit reminder',
  post_visit: 'After-visit feedback', nurture: 'Nurture call', price_change: 'Price or new match', manual: 'Follow-up',
}
export const CHANNEL_NAME = { call: 'Agent call', whatsapp: 'WhatsApp', task: 'Your task' } as const

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }
const KEY = ['follow_ups'] as const

export function useFollowUps() {
  const online = useOnline()
  useRealtime('follow_ups', [KEY], online)
  return useQuery({
    queryKey: KEY, enabled: online,
    queryFn: async () => must(await supabase.from('follow_ups').select('id, lead_id, kind, channel, due_at, status, owner, note, lead:leads(name, phone, stage, dnc)')
      .in('status', ['pending', 'queued']).order('due_at').limit(500)) as unknown as FollowUp[],
  })
}

export function usePilot() {
  const online = useOnline()
  return useQuery({ queryKey: ['pilot_metrics'], enabled: online, queryFn: async () => must(await supabase.rpc('pilot_metrics')) as Pilot })
}

export const useFollowUpsRefresh = () => { const qc = useQueryClient(); return () => void qc.invalidateQueries({ queryKey: KEY }) }

export async function markDone(id: string) { must(await supabase.from('follow_ups').update({ status: 'done', done_at: new Date().toISOString() }).eq('id', id)) }
export async function cancelFollowUp(id: string) { must(await supabase.from('follow_ups').update({ status: 'canceled' }).eq('id', id)) }
export async function moveFollowUp(id: string, due: Date) { must(await supabase.from('follow_ups').update({ due_at: due.toISOString(), status: 'pending', alerted_at: null }).eq('id', id)) }
export async function addFollowUp(leadId: string, due: Date, note: string, channel: 'call' | 'task') {
  must(await supabase.rpc('plan_follow_up', { p_lead: leadId, p_kind: 'manual', p_channel: channel, p_due: due.toISOString(), p_note: note || null }))
}

/** Which bucket a follow-up falls in, by India time. */
export function bucket(due: string, now = new Date()): 'overdue' | 'today' | 'upcoming' {
  const t = Date.parse(due)
  if (t < now.getTime()) return 'overdue'
  const ist = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10)
  return ist(new Date(t)) === ist(now) ? 'today' : 'upcoming'
}

/** Tomorrow 11:00 IST, the default time to move something to. */
export function tomorrowEleven(now = new Date()): Date {
  const ist = new Date(now.getTime() + 5.5 * 3_600_000)
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1, 11, 0) - 5.5 * 3_600_000)
}
