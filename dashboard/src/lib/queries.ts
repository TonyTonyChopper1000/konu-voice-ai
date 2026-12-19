import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId } from 'react'
import type { AgentNav, LeadHit, LineRow, NotificationRow } from './db'
import { useAuth } from './auth'
import { supabase } from './supabase'

/** True when the app can talk to the database: signed in for real, not the local preview. */
export function useOnline() {
  const { auth } = useAuth()
  return auth.status === 'signed_in' && !auth.preview
}

/** Refetches the given queries whenever a row in `table` changes (Supabase Realtime). */
export function useRealtime(table: string, keys: readonly (readonly unknown[])[], enabled: boolean) {
  const qc = useQueryClient()
  const id = JSON.stringify(keys)
  // Each subscriber gets its own channel: two parts of one page watching the same table would
  // otherwise share a name, and adding to an already-subscribed channel throws.
  const own = useId()
  useEffect(() => {
    if (!enabled) return
    const channel = supabase.channel(`rt-${table}-${id}-${own}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, () => { keys.forEach((k) => qc.invalidateQueries({ queryKey: k })) })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [table, id, enabled, qc, own])
}

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

export const LINES_KEY = ['call_lines'] as const
export function useLines() {
  const online = useOnline()
  useRealtime('call_lines', [LINES_KEY], online)
  return useQuery({
    queryKey: LINES_KEY,
    enabled: online,
    queryFn: async () => must(await supabase.from('call_lines').select('id, state, since, agent:agents(name), lead:leads(name, phone)').order('id')) as unknown as LineRow[],
  })
}

/** Calls started in the last 10 minutes, as calls per minute. */
export const RATE_KEY = ['calls', 'rate'] as const
export function useCallRate() {
  const online = useOnline()
  useRealtime('calls', [RATE_KEY], online)
  return useQuery({
    queryKey: RATE_KEY,
    enabled: online,
    refetchInterval: 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 10 * 60_000).toISOString()
      const { count, error } = await supabase.from('calls').select('id', { count: 'exact', head: true }).gte('started_at', since)
      if (error) throw new Error(error.message)
      return (count ?? 0) / 10
    },
  })
}

export const AGENTS_NAV_KEY = ['agents', 'nav'] as const
export function useAgentsNav() {
  const online = useOnline()
  return useQuery({
    queryKey: AGENTS_NAV_KEY,
    enabled: online,
    queryFn: async () => must(await supabase.from('agents').select('id, name, status, job').neq('status', 'archived').order('name')) as AgentNav[],
  })
}

export function useAgent(id: string) {
  const online = useOnline()
  return useQuery({
    queryKey: ['agents', id],
    enabled: online,
    queryFn: async () => must(await supabase.from('agents').select('id, name, status, job').eq('id', id).maybeSingle()) as AgentNav | null,
  })
}

export const NOTES_KEY = ['notifications'] as const
export function useNotifications() {
  const online = useOnline()
  useRealtime('notifications', [NOTES_KEY], online)
  return useQuery({
    queryKey: NOTES_KEY,
    enabled: online,
    queryFn: async () => must(await supabase.from('notifications').select('id, kind, title, body, link, read_at, created_at').order('created_at', { ascending: false }).limit(30)) as NotificationRow[],
  })
}
export async function markRead(ids: string[]) {
  if (!ids.length) return
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)
  if (error) throw new Error(error.message)
}

/** Leads by name or phone, for the command palette. */
export async function findLeads(q: string): Promise<LeadHit[]> {
  const words = q.replace(/[^\p{L}\p{N} +]/gu, ' ').trim()
  if (words.length < 2) return []
  const digits = words.replace(/\D/g, '')
  const or = [`name.ilike.%${words}%`]
  if (digits.length >= 3) or.push(`phone.like.%${digits}%`)
  return must(await supabase.from('leads').select('id, name, phone, stage').or(or.join(',')).order('updated_at', { ascending: false }).limit(8)) as LeadHit[]
}
