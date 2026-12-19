// Runs the KONU test scenarios against an agent's draft: say the caller's line in the language, get the agent's
// reply (the same rehearsal the console uses), grade it, and keep the result. Three short requests per case.
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fill } from '../../supabase/functions/_shared/compile'
import type { Scenario } from '../data/scenarios'
import { agentAi, type Verdict } from './agentAi'
import { previewCompiled } from './agents'
import { supabase } from './supabase'

export type Lang = 'te' | 'hi' | 'en'
export type Outcome = { caller: string; reply: string; captured: { key: string; value: string }[]; verdict: Verdict | null; error: string | null }
export type RunRow = { id: string; languages: Lang[]; scenario_ids: number[]; status: 'running' | 'done' | 'stopped'; started_at: string; finished_at: string | null }
export type ScoreRow = { run_id: string; lang: Lang; graded: number; passed: number; intent_ok: number; intent_n: number; amount_ok: number; amount_n: number; unit_ok: number; unit_n: number; locality_ok: number; locality_n: number }
export type ResultRow = { scenario_id: number; lang: Lang; caller: string; reply: string | null; pass: boolean | null; verdict: Verdict | null; error: string | null }

const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

/** The agent's draft, compiled, with sample values for the variables the call engine fills. */
export async function draftPrompt(agentId: string, agentName: string) {
  const c = await previewCompiled(agentId)
  const sample = { name: 'Ravi', agent_name: agentName, project: c.projects[0]?.name ?? 'our project', source: 'Facebook' }
  return { system: fill(c.system_prompt, sample), opening: fill(c.opening_line, sample) || 'Hello?' }
}

/** One scenario in one language. Never throws: a failure is kept as the result's error. */
export async function runOne(prompt: { system: string; opening: string }, sc: Scenario, lang: Lang): Promise<Outcome> {
  let caller = sc.caller
  if (lang !== 'en') {
    const said = await agentAi('say_as', { text: sc.caller, language: lang })
    if (!said.ok) return { caller, reply: '', captured: [], verdict: null, error: said.error }
    caller = said.data.text
  }
  const turn = await agentAi('chat', { system_prompt: prompt.system, message: caller, history: [{ role: 'user', content: '(The call connects.)' }, { role: 'assistant', content: prompt.opening }], test: true })
  if (!turn.ok) return { caller, reply: '', captured: [], verdict: null, error: turn.error }
  const judged = await agentAi('judge', { scenario: `${sc.title}: ${sc.caller}`, expected: sc.expected, checks: sc.checks, caller, reply: turn.data.reply, captured: turn.data.captured, language: lang })
  return { caller, reply: turn.data.reply, captured: turn.data.captured, verdict: judged.ok ? judged.data : null, error: judged.ok ? null : judged.error }
}

export async function startRun(agentId: string, version: number | null, languages: Lang[], ids: number[]): Promise<string> {
  const row = must(await supabase.from('scenario_runs').insert({ agent_id: agentId, agent_version: version, languages, scenario_ids: ids }).select('id').single()) as { id: string }
  return row.id
}

export async function saveResult(runId: string, sc: Scenario, lang: Lang, o: Outcome) {
  must(await supabase.from('scenario_results').upsert({ run_id: runId, scenario_id: sc.id, lang, caller: o.caller, reply: o.reply || null, captured: o.captured, verdict: o.verdict, pass: o.verdict ? o.verdict.pass : null, error: o.error }, { onConflict: 'run_id,scenario_id,lang' }))
}

export async function finishRun(runId: string, status: 'done' | 'stopped') {
  must(await supabase.from('scenario_runs').update({ status, finished_at: new Date().toISOString() }).eq('id', runId))
}

export function useRuns(agentId: string) {
  return useQuery({
    queryKey: ['scenario_runs', agentId],
    queryFn: async () => must(await supabase.from('scenario_runs').select('id, languages, scenario_ids, status, started_at, finished_at').eq('agent_id', agentId).order('started_at', { ascending: false }).limit(10)) as RunRow[],
  })
}

export function useRunDetail(runId: string | null) {
  return useQuery({
    queryKey: ['scenario_run', runId],
    enabled: Boolean(runId),
    queryFn: async () => ({
      scores: must(await supabase.from('scenario_scores').select('*').eq('run_id', runId!)) as ScoreRow[],
      results: must(await supabase.from('scenario_results').select('scenario_id, lang, caller, reply, pass, verdict, error').eq('run_id', runId!).order('scenario_id')) as ResultRow[],
    }),
  })
}

export const useRunsRefresh = () => { const qc = useQueryClient(); return () => { void qc.invalidateQueries({ queryKey: ['scenario_runs'] }); void qc.invalidateQueries({ queryKey: ['scenario_run'] }) } }

export const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null)
