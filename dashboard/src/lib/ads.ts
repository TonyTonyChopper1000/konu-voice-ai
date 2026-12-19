// Ad campaigns: where leads came from, which project each campaign is for, and what each one costs per result.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOnline } from './queries'
import { supabase } from './supabase'

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

export type AdCampaign = { platform: 'meta' | 'google' | 'other'; campaign_id: string; name: string | null; project_id: string | null; leads: number; last_lead_at: string }
export type AdRow = {
  platform: string; campaign_id: string; name: string; project: string | null; spend_inr: number
  leads: number; qualified: number; visits_booked: number; visits: number; bookings: number; conversions_sent: number
}

export const PLATFORM_NAME: Record<string, string> = { meta: 'Meta', google: 'Google', other: 'Other' }
export const ADS_KEY = ['ads'] as const

export function useAdCampaigns() {
  const online = useOnline()
  return useQuery({
    queryKey: [...ADS_KEY, 'campaigns'],
    enabled: online,
    queryFn: async () => must(await supabase.from('ad_campaigns').select('platform, campaign_id, name, project_id, leads, last_lead_at').order('last_lead_at', { ascending: false })) as AdCampaign[],
  })
}

export function useAdsRefresh() {
  const qc = useQueryClient()
  return () => { void qc.invalidateQueries({ queryKey: ADS_KEY }) }
}

export async function mapAdCampaign(c: Pick<AdCampaign, 'platform' | 'campaign_id'>, projectId: string | null) {
  must(await supabase.from('ad_campaigns').update({ project_id: projectId }).eq('platform', c.platform).eq('campaign_id', c.campaign_id))
}

/** India dates as YYYY-MM-DD. */
const day = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10)

export function useAdReport(from: Date, to: Date) {
  const online = useOnline()
  const f = day(from)
  const t = day(new Date(to.getTime() - 1))
  return useQuery({
    queryKey: [...ADS_KEY, 'report', f, t],
    enabled: online,
    queryFn: async () => (must(await supabase.rpc('ad_campaign_report', { p_from: f, p_to: t })) as AdRow[]).map((r) => ({ ...r, spend_inr: Number(r.spend_inr) })),
  })
}

/** Spend divided by a count, or null when there is nothing to divide by. */
export const costPer = (spend: number, n: number) => (spend > 0 && n > 0 ? Math.round(spend / n) : null)
