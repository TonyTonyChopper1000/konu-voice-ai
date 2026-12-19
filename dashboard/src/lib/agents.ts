// Reading and changing agents and projects. Every write goes through Supabase as the signed-in
// admin, so the database's own rules (RLS, the DNC and audit triggers) still apply.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  compileAgent, loadCompileInput, sourceOf,
  type Actions, type AgentConfig, type Behaviour, type CaptureField, type Job, type JobConfig, type ProjectRow, type ScriptRow, type Voice,
} from '../../supabase/functions/_shared/compile'
import { dispatch } from './calls'
import type { AgentStatus } from './db'
import { useOnline, useRealtime } from './queries'
import { supabase } from './supabase'

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

// ---------------------------------------------------------------- projects

export type Project = ProjectRow & { slug: string; price_min_inr: number | null; price_max_inr: number | null; updated_at: string }
export const PROJECTS_KEY = ['projects'] as const

export function useProjects() {
  const online = useOnline()
  useRealtime('projects', [PROJECTS_KEY], online)
  return useQuery({ queryKey: PROJECTS_KEY, enabled: online, queryFn: async () => must(await supabase.from('projects').select('*').order('name')) as Project[] })
}

export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'project'

export async function saveProject(p: Partial<Project> & { name: string }): Promise<string> {
  const { id, updated_at: _u, ...rest } = p
  if (id) {
    must(await supabase.from('projects').update(rest).eq('id', id))
    return id
  }
  const row = { ...rest, slug: rest.slug || `${slugify(p.name)}-${Math.random().toString(36).slice(2, 6)}` }
  return (must(await supabase.from('projects').insert(row).select('id').single()) as { id: string }).id
}

/** Uploads a brochure PDF into the private bucket and returns its path. */
export async function uploadBrochure(projectId: string, file: File): Promise<string> {
  const safe = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, '-')
  const path = `${projectId}/${Date.now()}-${safe}`
  const { error } = await supabase.storage.from('brochures').upload(path, file, { contentType: file.type || 'application/pdf', upsert: false })
  if (error) throw new Error(error.message)
  return path
}

/** A short-lived link to open a private brochure. */
export async function brochureLink(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('brochures').createSignedUrl(path, 300)
  if (error) throw new Error(error.message)
  return data.signedUrl
}

// ---------------------------------------------------------------- agents list

export type AgentCard = {
  id: string; name: string; role: string | null; job: Job; status: AgentStatus; taking_calls: boolean
  primary_language: string; languages: string[]; voice: Voice; config: AgentConfig; current_version: number; published_version: number | null
  updated_at: string; number: { e164: string; label: string } | null
  projects: { project: { id: string; name: string } | null }[]
  stats: { calls_today: number; leads_today: number; qualified_today: number; seconds_total: number }
}
export const AGENTS_KEY = ['agents', 'list'] as const

export function useAgents() {
  const online = useOnline()
  useRealtime('agents', [AGENTS_KEY], online)
  return useQuery({
    queryKey: AGENTS_KEY,
    enabled: online,
    queryFn: async () => {
      const [agents, stats] = await Promise.all([
        supabase.from('agents').select('id, name, role, job, status, taking_calls, primary_language, languages, voice, config, current_version, published_version, updated_at, number:numbers(e164, label), projects:agent_projects(project:projects(id, name))').neq('status', 'archived').order('updated_at', { ascending: false }),
        supabase.from('agent_stats').select('*'),
      ])
      const byAgent = new Map((must(stats) as (AgentCard['stats'] & { agent_id: string })[]).map((s) => [s.agent_id, s]))
      const zero = { calls_today: 0, leads_today: 0, qualified_today: 0, seconds_total: 0 }
      return (must(agents) as unknown as Omit<AgentCard, 'stats'>[]).map((a) => ({ ...a, stats: byAgent.get(a.id) ?? zero })) as AgentCard[]
    },
  })
}

// ---------------------------------------------------------------- one agent, everything the tabs need

export type KnowledgeItem = { id: string; agent_id: string | null; project_id: string | null; type: 'fact' | 'rule'; tag: string | null; body: string; source: string; active: boolean; created_at: string }
export type FieldRow = CaptureField & { id: string; sort: number; options: string[]; required: boolean }
export type Version = { id: string; version: number; note: string | null; created_by: string | null; created_at: string }
export type AgentFull = {
  id: string; name: string; role: string | null; job: Job; status: AgentStatus; taking_calls: boolean; description: string | null; template: string | null
  primary_language: string; languages: string[]; voice: Voice; behaviour: Behaviour; job_config: JobConfig; actions: Actions; config: AgentConfig
  number_id: string | null; current_version: number; published_version: number | null; updated_at: string
}
export type AgentDetail = {
  agent: AgentFull
  script: ScriptRow
  project_ids: string[]
  fields: FieldRow[]
  knowledge: KnowledgeItem[]
  versions: Version[]
  /** True when something changed since the last saved version. */
  dirty: boolean
  struggles: { id: string; started_at: string; insights: unknown }[]
}

export const agentKey = (id: string) => ['agents', id, 'detail'] as const

export function useAgentDetail(id: string) {
  const online = useOnline()
  const key = agentKey(id)
  useRealtime('agents', [key], online)
  return useQuery({
    queryKey: key,
    enabled: online,
    queryFn: async (): Promise<AgentDetail | null> => {
      const agent = must(await supabase.from('agents').select('*').eq('id', id).maybeSingle()) as (AgentFull & { archived_at: string | null }) | null
      if (!agent) return null
      const [script, links, fields, knowledge, versions, struggles] = await Promise.all([
        supabase.from('scripts').select('opening_line, steps, end_rule, variables, strictness, raw_prompt, updated_at').eq('agent_id', id).maybeSingle(),
        supabase.from('agent_projects').select('project_id').eq('agent_id', id),
        supabase.from('capture_fields').select('id, key, label, type, options, required, sort').eq('agent_id', id).order('sort'),
        supabase.from('knowledge_items').select('id, agent_id, project_id, type, tag, body, source, active, created_at').eq('agent_id', id).order('created_at'),
        supabase.from('agent_versions').select('id, version, note, created_by, created_at').eq('agent_id', id).order('version', { ascending: false }),
        supabase.from('calls').select('id, started_at, insights').eq('agent_id', id).not('insights', 'is', null).order('started_at', { ascending: false }).limit(20),
      ])
      const sc = must(script) as (ScriptRow & { updated_at: string }) | null
      const vs = must(versions) as Version[]
      const lastSaved = vs[0]?.created_at
      const changed = [agent.updated_at, sc?.updated_at].filter(Boolean).sort().at(-1)
      return {
        agent,
        script: sc ?? { opening_line: '', steps: [], end_rule: '', variables: [], strictness: 50, raw_prompt: null },
        project_ids: (must(links) as { project_id: string }[]).map((l) => l.project_id),
        fields: must(fields) as FieldRow[],
        knowledge: must(knowledge) as KnowledgeItem[],
        versions: vs,
        dirty: !lastSaved || Boolean(changed && changed > lastSaved),
        struggles: must(struggles) as AgentDetail['struggles'],
      }
    },
  })
}

/** Refreshes everything that shows agents after a change. */
export function useAgentRefresh() {
  const qc = useQueryClient()
  return (id?: string) => {
    void qc.invalidateQueries({ queryKey: ['agents'] })
    if (id) void qc.invalidateQueries({ queryKey: agentKey(id) })
  }
}

// ---------------------------------------------------------------- changes

export type AgentPatch = Partial<Pick<AgentFull, 'name' | 'role' | 'description' | 'job' | 'primary_language' | 'languages' | 'voice' | 'behaviour' | 'job_config' | 'actions' | 'config' | 'number_id' | 'status' | 'taking_calls'>>

export async function updateAgent(id: string, patch: AgentPatch) {
  must(await supabase.from('agents').update(patch).eq('id', id))
}

export async function updateScript(id: string, patch: Partial<ScriptRow>) {
  must(await supabase.from('scripts').update(patch).eq('agent_id', id))
}

export async function setAgentProjects(id: string, projectIds: string[]) {
  must(await supabase.from('agent_projects').delete().eq('agent_id', id))
  if (projectIds.length) must(await supabase.from('agent_projects').insert(projectIds.map((project_id) => ({ agent_id: id, project_id }))))
}

/** Replaces the agent's capture fields with this list, in this order. */
export async function saveFields(id: string, fields: CaptureField[]) {
  must(await supabase.from('capture_fields').delete().eq('agent_id', id))
  if (fields.length) {
    must(await supabase.from('capture_fields').insert(fields.map((f, i) => ({
      agent_id: id, key: f.key, label: f.label, type: f.type, options: f.options ?? [], required: f.required ?? false, sort: i + 1,
    }))))
  }
}

export async function addKnowledge(agentId: string, type: 'fact' | 'rule', body: string, source: 'text' | 'photo' | 'voice' = 'text', tag: string | null = null) {
  must(await supabase.from('knowledge_items').insert({ agent_id: agentId, type, body: body.trim(), source, tag }))
}
export async function updateKnowledge(itemId: string, patch: Partial<Pick<KnowledgeItem, 'body' | 'active' | 'tag'>>) {
  must(await supabase.from('knowledge_items').update(patch).eq('id', itemId))
}
export async function deleteKnowledge(itemId: string) {
  must(await supabase.from('knowledge_items').delete().eq('id', itemId))
}

export type NewAgent = {
  name: string; role: string; job: Job; description: string; template: string | null
  primary_language: string; languages: string[]; voice: Voice; project_ids: string[]; job_config?: JobConfig
  script: { opening_line: string; steps: { id: string; name: string; instruction: string; example?: string }[]; end_rule: string; variables: string[]; strictness: number }
  capture_fields: CaptureField[]
  facts: { body: string; tag?: string | null }[]
  rules: { body: string; tag?: string | null }[]
}
export async function createAgent(a: NewAgent): Promise<string> {
  return must(await supabase.rpc('create_agent', { p: a })) as string
}

export async function duplicateAgent(id: string): Promise<string> {
  return must(await supabase.rpc('duplicate_agent', { p_agent: id })) as string
}

export async function archiveAgent(id: string) {
  must(await supabase.from('agents').update({ status: 'archived', taking_calls: false, archived_at: new Date().toISOString() }).eq('id', id))
}

/** Compiles the working copy and stores it as the next version. With publish, callers get it right away. */
export async function saveVersion(id: string, opts: { publish: boolean; note?: string }): Promise<number> {
  const input = await loadCompileInput(supabase, id)
  const version = input.current_version + 1
  const compiled = compileAgent({ ...input, version })
  const snapshot = { compiled, source: sourceOf(input) }
  return must(await supabase.rpc('save_agent_version', { p_agent: id, p_snapshot: snapshot, p_note: opts.note ?? null, p_publish: opts.publish })) as number
}

/**
 * Publishes and tells n8n. The sync is a courtesy: n8n fetches the agent by version at call
 * time anyway, so a failed sync (n8n not set up yet) never blocks publishing. It shows in the
 * event log on Numbers & lines.
 */
export async function publishAgent(id: string, note: string): Promise<number> {
  const version = await saveVersion(id, { publish: true, note })
  void dispatch('agent_sync', { agent_id: id, version })
  return version
}

/** The compiled payload for the working copy, as the call engine would get it with draft=1. */
export async function previewCompiled(id: string) {
  const input = await loadCompileInput(supabase, id)
  return compileAgent({ ...input, version: input.current_version })
}

export async function restoreVersion(id: string, version: number) {
  must(await supabase.rpc('restore_agent_version', { p_agent: id, p_version: version }))
}

/** Pausing keeps the agent live in the database but stops it taking calls. */
export async function setTakingCalls(a: Pick<AgentFull, 'id' | 'status' | 'published_version'>, on: boolean) {
  if (on && a.published_version == null) throw new Error('Publish the agent once before it can take calls.')
  await updateAgent(a.id, on ? { status: 'live', taking_calls: true } : { status: 'paused', taking_calls: false })
}

export async function defaultFields(): Promise<FieldRow[]> {
  return must(await supabase.from('capture_fields').select('id, key, label, type, options, required, sort').is('agent_id', null).order('sort')) as FieldRow[]
}

export function useDefaultFields() {
  const online = useOnline()
  return useQuery({ queryKey: ['capture_fields', 'defaults'], enabled: online, queryFn: defaultFields, staleTime: 5 * 60_000 })
}

export function useOutcomes() {
  const online = useOnline()
  return useQuery({
    queryKey: ['outcome_definitions'],
    enabled: online,
    staleTime: 5 * 60_000,
    queryFn: async () => must(await supabase.from('outcome_definitions').select('key, label, description, kind, sort').order('sort')) as { key: string; label: string; description: string; kind: 'positive' | 'neutral' | 'negative'; sort: number }[],
  })
}

export function useNumbers() {
  const online = useOnline()
  return useQuery({
    queryKey: ['numbers'],
    enabled: online,
    queryFn: async () => must(await supabase.from('numbers').select('id, e164, label, kind, inbound_enabled').order('label')) as { id: string; e164: string; label: string; kind: string; inbound_enabled: boolean }[],
  })
}

export function useGlobalRules() {
  const online = useOnline()
  return useQuery({
    queryKey: ['knowledge', 'global'],
    enabled: online,
    queryFn: async () => must(await supabase.from('knowledge_items').select('id, agent_id, project_id, type, tag, body, source, active, created_at').is('agent_id', null).order('created_at')) as KnowledgeItem[],
  })
}

/** Minutes this agent has spent on calls, all time. */
export function useAgentMinutes(id: string) {
  const online = useOnline()
  return useQuery({
    queryKey: ['agents', id, 'minutes'],
    enabled: online,
    queryFn: async () => {
      const rows = must(await supabase.from('agent_stats').select('seconds_total, calls_today').eq('agent_id', id)) as { seconds_total: number; calls_today: number }[]
      return { minutes: Math.round((rows[0]?.seconds_total ?? 0) / 60), calls_today: rows[0]?.calls_today ?? 0 }
    },
  })
}
