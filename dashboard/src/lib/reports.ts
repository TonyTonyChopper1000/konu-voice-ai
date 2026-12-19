// The numbers behind Home, Performance and Usage & cost (report() and home_now() in the database).
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useOnline, useRealtime } from './queries'
import { supabase } from './supabase'

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

export type Totals = { calls: number; answered: number; seconds: number; qualified: number; interested: number; visits: number; callbacks: number; cost: number; leads: number; priced?: number; inbound?: number; dnc?: number }
export type Day = { day: string; calls: number; answered: number; qualified: number; visits: number; seconds: number; cost: number }
export type AgentRow = { agent_id: string; name: string; job: string; status: string; calls: number; answered: number; qualified: number; interested: number; visits: number; seconds: number; avg_s: number | null; cost: number }
export type CampaignRow = { campaign_id: string; name: string; status: string; calls: number; answered: number; qualified: number; seconds: number; cost: number }
export type SourceRow = { source: string; leads: number; contacted: number; interested: number; visits: number; booked: number }
export type Rates = { telephony_per_min_inr?: number; tts_per_min_inr?: number; llm_per_call_inr?: number }
export type Report = {
  from: string; to: string; rates: Rates; totals: Totals; previous: Totals; daily: Day[]
  hourly: { hour: number; calls: number; answered: number }[]
  outcomes: { key: string; label: string; kind: 'positive' | 'neutral' | 'negative'; calls: number }[]
  agents: AgentRow[]; campaigns: CampaignRow[]; sources: SourceRow[]
}

export type Period = { id: string; name: string; from: Date; to: Date }

/** Midnight in India for a given India date, as a real instant. */
const istMidnight = (d: Date) => new Date(`${new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10)}T00:00:00+05:30`)

export function presetPeriod(id: string, now = new Date()): Period {
  const today = istMidnight(now)
  const end = new Date(today.getTime() + 86_400_000)
  const days = { today: 1, '7d': 7, '30d': 30, '90d': 90 }[id] ?? 7
  return { id, name: id === 'today' ? 'Today' : `Last ${days} days`, from: new Date(end.getTime() - days * 86_400_000), to: end }
}
export function customPeriod(fromDay: string, toDay: string): Period {
  const from = new Date(`${fromDay}T00:00:00+05:30`)
  const to = new Date(new Date(`${toDay}T00:00:00+05:30`).getTime() + 86_400_000)
  return { id: 'custom', name: `${fromDay} to ${toDay}`, from, to }
}

export function useReport(p: Period) {
  const online = useOnline()
  return useQuery({
    queryKey: ['report', p.from.toISOString(), p.to.toISOString()],
    enabled: online,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    queryFn: async () => must(await supabase.rpc('report', { p_from: p.from.toISOString(), p_to: p.to.toISOString() })) as Report,
  })
}

export type Home = {
  today: Totals; yesterday: Totals; leads_today: number; leads_yesterday: number
  callbacks_due: number; callbacks_late: number; hot_waiting: number; missed_waiting: number; to_review: number
  queue: number; queue_late: number; failures: number; live_agents: number
  campaigns: { id: string; name: string; status: string; contacts: number; reached: number; not_reached: number; queued: number; dialling: number; skipped_dnc: number; qualified: number }[]
}

export function useHome() {
  const online = useOnline()
  useRealtime('calls', [['home']], online)
  return useQuery({ queryKey: ['home'], enabled: online, refetchInterval: 30_000, queryFn: async () => must(await supabase.rpc('home_now')) as Home })
}

export async function saveRates(rates: Rates) {
  must(await supabase.from('settings').update({ cost_rates: rates }).eq('id', 1))
}
export function useReportRefresh() {
  const qc = useQueryClient()
  return () => { void qc.invalidateQueries({ queryKey: ['report'] }); void qc.invalidateQueries({ queryKey: ['home'] }) }
}

/** Change against the period before: "+12%" style, or null when there is nothing to compare. */
export function delta(now: number, before: number): { text: string; up: boolean } | null {
  if (!before) return null
  const pct = Math.round(((now - before) / before) * 100)
  return { text: `${pct > 0 ? '+' : ''}${pct}%`, up: pct >= 0 }
}
export const rate = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0)
