// Calls through n8n: the dispatch edge function, one call followed live, and the n8n connection.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useOnline } from './queries'
import { supabase } from './supabase'

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

export type DispatchResult = { ok: boolean; error?: string; reason?: string; call_id?: string; line_id?: number; status?: number; ms?: number; dialled?: number; failed?: number }

/** Asks the dispatch edge function to do something. Never throws: the result says what happened. */
export async function dispatch(action: 'test_call' | 'call' | 'agent_sync' | 'ping' | 'tick', body: Record<string, unknown> = {}): Promise<DispatchResult> {
  const { data, error } = await supabase.functions.invoke('dispatch', { body: { action, ...body } })
  if (!error) return data as DispatchResult
  // A non-2xx answer still carries the function's own explanation.
  const res = (error as { context?: Response }).context
  if (res && typeof res.json === 'function') {
    const detail = await res.clone().json().catch(() => null)
    if (detail?.error || detail?.reason) return { ok: false, ...detail }
    if (res.status === 404) return { ok: false, error: 'The dispatch edge function is not deployed yet (see Numbers & lines).' }
  }
  return { ok: false, error: /Failed to send|fetch/i.test(error.message) ? 'The dispatch edge function could not be reached. Is it deployed?' : error.message }
}

export type LiveCall = {
  id: string; status: string; outcome: string | null; dry_run: boolean; to_e164: string | null; line_id: number | null
  started_at: string | null; answered_at: string | null; ended_at: string | null; duration_s: number | null; summary: string | null; end_reason: string | null
  extracted: Record<string, unknown>
}

/** One call, kept current through Realtime while it is open. */
export function useLiveCall(id: string | null) {
  const qc = useQueryClient()
  const key = ['calls', 'live', id] as const
  useEffect(() => {
    if (!id) return
    const ch = supabase.channel(`call-${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls', filter: `id=eq.${id}` }, () => { void qc.invalidateQueries({ queryKey: key }) })
      .subscribe()
    return () => { void supabase.removeChannel(ch) }
  }, [id, qc]) // eslint-disable-line react-hooks/exhaustive-deps -- key is built from id
  return useQuery({
    queryKey: key,
    enabled: Boolean(id),
    refetchInterval: (q) => (q.state.data && ['completed', 'no_answer', 'busy', 'failed', 'canceled'].includes(q.state.data.status) && q.state.data.summary ? false : 4000),
    queryFn: async () => must(await supabase.from('calls').select('id, status, outcome, dry_run, to_e164, line_id, started_at, answered_at, ended_at, duration_s, summary, end_reason, extracted').eq('id', id!).maybeSingle()) as LiveCall | null,
  })
}

// ---------------------------------------------------------------- the n8n connection

export type N8nIntegration = { kind: 'n8n'; label: string; enabled: boolean; config: { base_url?: string; webhook_path?: string }; last_ok_at: string | null; last_error: string | null }

export function useN8n() {
  const online = useOnline()
  return useQuery({
    queryKey: ['integrations', 'n8n'],
    enabled: online,
    queryFn: async () => must(await supabase.from('integrations').select('kind, label, enabled, config, last_ok_at, last_error').eq('kind', 'n8n').maybeSingle()) as N8nIntegration | null,
  })
}

export async function saveN8n(patch: { enabled: boolean; config: N8nIntegration['config'] }) {
  must(await supabase.from('integrations').update(patch).eq('kind', 'n8n'))
}

export type EventRow = { id: string; direction: 'in' | 'out'; event: string; provider_call_id: string | null; status: string; error: string | null; attempts: number; created_at: string }

export function useRecentEvents() {
  const online = useOnline()
  return useQuery({
    queryKey: ['webhook_events'],
    enabled: online,
    refetchInterval: 10_000,
    queryFn: async () => must(await supabase.from('webhook_events').select('id, direction, event, provider_call_id, status, error, attempts, created_at').order('created_at', { ascending: false }).limit(30)) as EventRow[],
  })
}

// ---------------------------------------------------------------- numbers

export type NumberRow = { id: string; e164: string; label: string; kind: 'mobile' | 'landline' | 'toll_free' | 'virtual'; provider: string | null; provider_ref: string | null; inbound_enabled: boolean }
export const NUMBERS_KEY = ['numbers', 'all'] as const

export function useNumberList() {
  const online = useOnline()
  return useQuery({
    queryKey: NUMBERS_KEY,
    enabled: online,
    queryFn: async () => {
      const [nums, agents] = await Promise.all([
        supabase.from('numbers').select('id, e164, label, kind, provider, provider_ref, inbound_enabled').order('label'),
        supabase.from('agents').select('id, name, status, number_id').not('number_id', 'is', null).neq('status', 'archived'),
      ])
      const byNumber = new Map<string, { id: string; name: string; status: string }[]>()
      for (const a of must(agents) as { id: string; name: string; status: string; number_id: string }[]) byNumber.set(a.number_id, [...(byNumber.get(a.number_id) ?? []), a])
      return (must(nums) as NumberRow[]).map((n) => ({ ...n, agents: byNumber.get(n.id) ?? [] }))
    },
  })
}

export async function saveNumber(n: Partial<NumberRow> & { e164: string; label: string }) {
  const { id, ...rest } = n
  if (id) must(await supabase.from('numbers').update(rest).eq('id', id))
  else must(await supabase.from('numbers').insert(rest))
}

export async function deleteNumber(id: string) {
  must(await supabase.from('numbers').delete().eq('id', id))
}

/** Any phone number as E.164, the same rule as the database's any_e164: mobiles, landlines (040…), toll free. */
export function anyE164(raw: string): string | null {
  const intl = /^\s*(\+|00)/.test(raw)
  const n = raw.replace(/\D/g, '')
  if (!intl && /^1800\d{6,7}$/.test(n)) return `+91${n}`
  if (!intl && /^[6-9]\d{9}$/.test(n)) return `+91${n}`
  if (!intl && /^0[1-9]\d{9}$/.test(n)) return `+91${n.slice(1)}`
  if (!intl && /^[1-9]\d{9}$/.test(n)) return `+91${n}`
  if (/^00[1-9]\d{7,14}$/.test(n)) return `+${n.slice(2)}`
  if (/^[1-9]\d{10,14}$/.test(n)) return `+${n}`
  return null
}
