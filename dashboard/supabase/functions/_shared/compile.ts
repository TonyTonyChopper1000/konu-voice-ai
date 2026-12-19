// The agent compiler. Turns an agent's script, knowledge, projects, rules, capture fields and
// voice into the one payload the call engine (n8n) runs. Plain TypeScript with no imports, so
// the console (publish, preview) and the agent-runtime edge function (Deno) share it exactly.

export type Job = 'inbound' | 'instant' | 'campaign'
export type Step = { id: string; name: string; instruction: string; example?: string }
export type FieldType = 'text' | 'number' | 'select' | 'boolean' | 'date'
export type CaptureField = { key: string; label: string; type: FieldType; options?: string[]; required?: boolean }
export type Voice = { provider: string; voice_id: string; language: string; speed?: number; pitch?: number; ambient?: string; ambient_volume?: number }
export type Behaviour = { interruption?: number; silence_timeout_s?: number }
export type Hours = { always: boolean; days?: number[]; start?: string; end?: string }
export type JobConfig = {
  hours?: Hours
  callback_missed?: { enabled: boolean; within_hours?: number }
  transfer?: { enabled: boolean; number?: string; when?: string }
  sources?: string[]
  speed_target_s?: number
  retries_min?: number[]
  max_attempts?: number
}
export type Actions = {
  enabled: boolean
  whatsapp?: { enabled: boolean; send?: ('location' | 'brochure' | 'price_sheet')[]; when?: string }
  calendar?: { enabled: boolean; duration_min?: number }
  webhooks?: { url: string; when?: string }[]
}
export type AgentConfig = {
  recording_notice?: boolean
  ai_disclosure?: boolean
  max_call_s?: number
  wrap_up_line?: string
  say_and_end?: { enabled: boolean; message?: string }
  raw_prompt_mode?: boolean
  post_call_webhooks?: { url: string; outcomes?: string[] }[]
  last_rehearsed_at?: string
  test_phone?: string
}
export type AgentRow = {
  id: string
  name: string
  role: string | null
  job: Job
  description: string | null
  primary_language: string
  languages: string[]
  voice: Voice
  behaviour: Behaviour
  job_config: JobConfig
  actions: Actions
  config: AgentConfig
}
export type ScriptRow = { opening_line: string; steps: Step[]; end_rule: string; variables: string[]; strictness: number; raw_prompt: string | null }
export type ProjectRow = {
  id: string
  name: string
  developer: string | null
  location: string | null
  configurations: { bhk?: string; size_sqft_min?: number; size_sqft_max?: number; price?: string }[]
  price_band: string | null
  possession_date: string | null
  amenities: string[]
  rera_no: string | null
  location_pin: { lat?: number; lng?: number; maps_url?: string } | null
  visit_slots: { day?: string; start?: string; end?: string }[]
  status: 'active' | 'pre_launch' | 'sold_out' | 'inactive'
  notes: string | null
  brochure_path: string | null
}
export type KnowledgeRow = { type: 'fact' | 'rule'; body: string; tag: string | null; agent_id: string | null; project_id: string | null; active: boolean }
export type OutcomeRow = { key: string; label: string; description: string }
export type SettingsRow = { business_name: string; consent_text: string; ai_disclosure_text: string; calling_window_start: string; calling_window_end: string; timezone: string }

/** What a version stores so it can be restored later (see restore_agent_version). */
export type AgentSource = {
  agent: Omit<AgentRow, 'id' | 'job'> & { id?: string; job?: Job }
  script: ScriptRow
  project_ids: string[]
  capture_fields: CaptureField[]
}

export type CompileInput = {
  agent: AgentRow
  script: ScriptRow
  projects: ProjectRow[]
  knowledge: KnowledgeRow[]
  capture_fields: CaptureField[]
  outcomes: OutcomeRow[]
  settings: SettingsRow
  version: number
}

export type Tool = { name: string; description: string; parameters: Record<string, unknown> }

export type RuntimePayload = {
  schema: 'konu.agent/1'
  agent: { id: string; name: string; role: string | null; job: Job; version: number }
  language: { primary: string; also: string[]; switch_mid_call: true }
  voice: Voice
  behaviour: Required<Behaviour>
  opening_line: string
  system_prompt: string
  variables: string[]
  steps: Step[]
  end_rule: string
  knowledge: { facts: string[]; rules: string[] }
  projects: { id: string; name: string; facts: string[]; brochure_path: string | null; location_pin: ProjectRow['location_pin'] }[]
  capture: { fields: CaptureField[]; json_schema: Record<string, unknown> }
  outcomes: OutcomeRow[]
  tools: Tool[]
  job: JobConfig
  limits: { max_call_s: number; wrap_up_line: string; silence_timeout_s: number }
  compliance: { recording_notice: string | null; ai_disclosure: string | null; calling_window: { start: string; end: string; timezone: string } }
  say_and_end: string | null
}

export const LANGUAGE_NAME: Record<string, string> = { te: 'Telugu', en: 'English', hi: 'Hindi' }
const lang = (c: string) => LANGUAGE_NAME[c] ?? c

const GOAL: Record<Job, string> = {
  inbound: 'You answer calls to KONU. Find out what the caller wants, answer from the facts below, capture their details, and book a site visit when they are interested.',
  instant: 'You are calling a person who just asked about a property (they left their number on an ad, a website or a property portal). Call them while their interest is fresh, confirm what they want, qualify them, and book a site visit.',
  campaign: 'You are calling a person from a KONU calling list. Be brief and respectful of their time, check their interest, qualify them, and book a site visit when they are interested.',
}

function strictness(n: number): string {
  if (n >= 75) return 'Follow the steps in order and keep close to the example lines. Do not improvise beyond the facts.'
  if (n >= 40) return 'Follow the steps in order, in your own natural words. Answer side questions briefly, then come back to the next step.'
  return 'Use the steps as a guide. Keep the conversation natural and follow the caller; still cover every step before ending.'
}

const money = (s: string | null) => (s ? s.trim() : '')

/** The facts an agent may say about one project. */
export function projectFacts(p: ProjectRow): string[] {
  const f: string[] = []
  f.push(`${p.name}${p.developer ? ` by ${p.developer}` : ''}${p.location ? `, in ${p.location}` : ''}.`)
  if (p.status === 'sold_out') f.push(`${p.name} is sold out. Do not pitch it; offer KONU's other projects instead.`)
  if (p.status === 'pre_launch') f.push(`${p.name} is in pre-launch. Collect an expression of interest (EOI); do not promise units or final prices.`)
  for (const c of p.configurations ?? []) {
    const size = c.size_sqft_min && c.size_sqft_max ? `${c.size_sqft_min}–${c.size_sqft_max} sq ft` : c.size_sqft_min ? `from ${c.size_sqft_min} sq ft` : ''
    const bits = [c.bhk ? `${c.bhk}` : '', size, c.price ? `around ${c.price}` : ''].filter(Boolean)
    if (bits.length) f.push(`Configuration: ${bits.join(', ')}.`)
  }
  if (money(p.price_band)) f.push(`Published price band: ${money(p.price_band)}. This is a range, not a quote.`)
  if (p.possession_date) f.push(`Possession expected: ${p.possession_date}.`)
  if (p.amenities?.length) f.push(`Amenities: ${p.amenities.join(', ')}.`)
  if (p.rera_no) f.push(`RERA registration: ${p.rera_no}.`)
  const slots = (p.visit_slots ?? []).filter((s) => s.day || s.start).map((s) => `${s.day ?? 'any day'} ${s.start ?? ''}${s.end ? `–${s.end}` : ''}`.trim())
  if (slots.length) f.push(`Site visits can be booked: ${slots.join('; ')}.`)
  if (p.location_pin?.maps_url) f.push(`A location pin can be sent on WhatsApp.`)
  if (p.notes?.trim()) f.push(p.notes.trim())
  return f
}

function jsonSchema(fields: CaptureField[]): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  for (const f of fields) {
    const base = { description: f.label }
    properties[f.key] = f.type === 'number' ? { ...base, type: 'number' }
      : f.type === 'boolean' ? { ...base, type: 'boolean' }
      : f.type === 'date' ? { ...base, type: 'string', format: 'date-time' }
      : f.type === 'select' && f.options?.length ? { ...base, type: 'string', enum: f.options }
      : { ...base, type: 'string' }
  }
  return { type: 'object', properties, required: fields.filter((f) => f.required).map((f) => f.key), additionalProperties: false }
}

function tools(a: AgentRow, outcomes: OutcomeRow[], fields: CaptureField[]): Tool[] {
  const t: Tool[] = [
    { name: 'save_fields', description: 'Save what you learned about the caller. Call it whenever you learn something new.', parameters: jsonSchema(fields) },
    { name: 'set_outcome', description: 'Set how the call ended, just before ending it.', parameters: { type: 'object', properties: { outcome: { type: 'string', enum: outcomes.map((o) => o.key) }, note: { type: 'string' } }, required: ['outcome'] } },
    { name: 'mark_dnc', description: 'The person asked never to be called again. Apologise, confirm, then call this and end the call.', parameters: { type: 'object', properties: {} } },
    { name: 'end_call', description: 'End the call after saying goodbye.', parameters: { type: 'object', properties: {} } },
  ]
  const tr = a.job_config?.transfer
  if (tr?.enabled && tr.number) t.push({ name: 'transfer_to_human', description: `Transfer the call to a KONU person. Do it when: ${tr.when || 'the caller asks for a person'}. Tell the caller first.`, parameters: { type: 'object', properties: { reason: { type: 'string' } }, required: ['reason'] } })
  if (a.actions?.enabled) {
    const wa = a.actions.whatsapp
    if (wa?.enabled && wa.send?.length) t.push({ name: 'whatsapp_send', description: `Send the caller a WhatsApp message with: ${wa.send.join(', ')}.${wa.when ? ` Do it when: ${wa.when}.` : ''} Ask before sending.`, parameters: { type: 'object', properties: { kind: { type: 'string', enum: wa.send }, project_id: { type: 'string' } }, required: ['kind'] } })
    if (a.actions.calendar?.enabled) t.push({ name: 'book_site_visit', description: 'Book a site visit once the caller agrees a day and time. Read the slot back to confirm.', parameters: { type: 'object', properties: { project_id: { type: 'string' }, starts_at: { type: 'string', format: 'date-time' }, people: { type: 'number' } }, required: ['starts_at'] } })
    for (const [i, w] of (a.actions.webhooks ?? []).entries()) {
      if (w.url) t.push({ name: `webhook_${i + 1}`, description: `Notify the KONU system${w.when ? ` when: ${w.when}` : ''}.`, parameters: { type: 'object', properties: { summary: { type: 'string' } } } })
    }
  }
  return t
}

/** Puts {name}, {project}… into a line. Unknown variables are left as they are. */
export function fill(line: string, vars: Record<string, string | undefined>): string {
  return line.replace(/\{(\w+)\}/g, (all, k: string) => (vars[k] !== undefined && vars[k] !== '' ? String(vars[k]) : all))
}

export function compileAgent(input: CompileInput): RuntimePayload {
  const { agent: a, script: s, settings } = input
  const live = (k: KnowledgeRow) => k.active && (k.agent_id === null || k.agent_id === a.id) && (k.project_id === null || input.projects.some((p) => p.id === k.project_id))
  const rules = input.knowledge.filter((k) => k.type === 'rule' && live(k)).map((k) => k.body.trim())
  const facts = input.knowledge.filter((k) => k.type === 'fact' && live(k)).map((k) => k.body.trim())
  const projects = input.projects.map((p) => ({ id: p.id, name: p.name, facts: projectFacts(p), brochure_path: p.brochure_path, location_pin: p.location_pin }))
  const also = a.languages.filter((l) => l !== a.primary_language)
  const cfg = a.config ?? {}
  const disclosure = cfg.ai_disclosure !== false ? settings.ai_disclosure_text : null
  const notice = cfg.recording_notice !== false ? settings.consent_text : null
  const maxCall = cfg.max_call_s ?? 600
  const wrap = cfg.wrap_up_line?.trim() || 'Thank you for your time. Someone from KONU will follow up. Have a good day.'
  const sayAndEnd = cfg.say_and_end?.enabled ? cfg.say_and_end.message?.trim() || null : null
  const toolList = tools(a, input.outcomes, input.capture_fields)
  // Values known now are filled in here; the rest ({name}, {source}…) come from the lead at call time.
  const known: Record<string, string> = { agent_name: a.name, business: settings.business_name, ...(projects.length === 1 ? { project: projects[0].name } : {}) }
  const f = (t: string) => fill(t, known)
  const steps = s.steps.map((st) => ({ ...st, instruction: f(st.instruction), ...(st.example ? { example: f(st.example) } : {}) }))
  const variables = s.variables.filter((v) => !(v in known))

  const sections: string[] = []
  if (cfg.raw_prompt_mode && s.raw_prompt?.trim()) {
    sections.push(f(s.raw_prompt.trim()))
  } else {
    sections.push(`You are ${a.name}${a.role ? `, ${a.role}` : ''}, a voice agent for ${settings.business_name}, a real-estate sales and marketing firm in Hyderabad.`)
    sections.push(GOAL[a.job])
    if (a.description?.trim()) sections.push(`Your job, in the owner's words: ${a.description.trim()}`)
    sections.push(`Speak ${lang(a.primary_language)} first.${also.length ? ` You also speak ${also.map(lang).join(' and ')}: if the caller switches language, switch with them for the rest of the call.` : ''} Keep sentences short; this is a phone call.`)
    if (steps.length) {
      sections.push(`## Steps\n${strictness(s.strictness)}\n${steps.map((st, i) => `${i + 1}. ${st.name}: ${st.instruction}${st.example ? `\n   Example: "${st.example}"` : ''}`).join('\n')}`)
    }
    if (s.end_rule.trim()) sections.push(`## Ending the call\n${f(s.end_rule.trim())}`)
  }
  if (disclosure || notice) sections.push(`## Say near the start\n${[disclosure, notice].filter(Boolean).join(' ')}`)
  if (projects.length) sections.push(`## Projects you represent\n${projects.map((p) => `### ${p.name}\n${p.facts.map((f) => `- ${f}`).join('\n')}`).join('\n')}`)
  if (facts.length) sections.push(`## Facts\n${facts.map((f) => `- ${f}`).join('\n')}`)
  sections.push(`## Rules (always)\n${[...rules, 'Only state facts given here. If you do not know, say a KONU person will call back with the answer, and save the question in caller_question.'].map((r) => `- ${r}`).join('\n')}`)
  if (input.capture_fields.length) sections.push(`## Find out, naturally during the call\n${input.capture_fields.map((f) => `- ${f.label}${f.type === 'select' && f.options?.length ? ` (${f.options.join(' / ')})` : ''}`).join('\n')}\nSave answers with save_fields as you learn them.`)
  sections.push(`## Outcomes\nBefore ending, set one outcome with set_outcome:\n${input.outcomes.map((o) => `- ${o.key}: ${o.description || o.label}`).join('\n')}`)
  sections.push(`## Time\nKeep the call under ${Math.round(maxCall / 60)} minutes. When time is nearly up, say: "${wrap}"`)
  if (variables.length) sections.push(`## About this person (filled in before the call)\n${variables.map((v) => `- ${v}: {${v}}`).join('\n')}`)

  return {
    schema: 'konu.agent/1',
    agent: { id: a.id, name: a.name, role: a.role, job: a.job, version: input.version },
    language: { primary: a.primary_language, also, switch_mid_call: true },
    voice: a.voice,
    behaviour: { interruption: a.behaviour?.interruption ?? 0.5, silence_timeout_s: a.behaviour?.silence_timeout_s ?? 8 },
    opening_line: f(s.opening_line),
    system_prompt: sections.join('\n\n'),
    variables,
    steps,
    end_rule: f(s.end_rule),
    knowledge: { facts, rules },
    projects,
    capture: { fields: input.capture_fields, json_schema: jsonSchema(input.capture_fields) },
    outcomes: input.outcomes,
    tools: toolList,
    job: a.job_config ?? {},
    limits: { max_call_s: maxCall, wrap_up_line: wrap, silence_timeout_s: a.behaviour?.silence_timeout_s ?? 8 },
    compliance: { recording_notice: notice, ai_disclosure: disclosure, calling_window: { start: settings.calling_window_start, end: settings.calling_window_end, timezone: settings.timezone } },
    say_and_end: sayAndEnd,
  }
}

/** The restorable part of an agent, kept inside each saved version. */
export function sourceOf(input: Pick<CompileInput, 'agent' | 'script' | 'projects' | 'capture_fields'>): AgentSource {
  const a = input.agent
  const agent = { name: a.name, role: a.role, description: a.description, primary_language: a.primary_language, languages: a.languages, voice: a.voice, behaviour: a.behaviour, job_config: a.job_config, actions: a.actions, config: a.config }
  const { opening_line, steps, end_rule, variables, strictness, raw_prompt } = input.script
  return { agent, script: { opening_line, steps, end_rule, variables, strictness, raw_prompt }, project_ids: input.projects.map((p) => p.id), capture_fields: input.capture_fields }
}

// ---------------------------------------------------------------- loading from the database

/** Just the part of a Supabase client this needs, so the console and Deno can both pass theirs. */
// deno-lint-ignore no-explicit-any
export type Db = { from: (table: string) => any }

const must = <T,>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`)
  return r.data as T
}

/** Reads everything the compiler needs for one agent, as whoever the client is signed in as. */
export async function loadCompileInput(db: Db, agentId: string): Promise<CompileInput & { current_version: number; published_version: number | null; status: string; taking_calls: boolean }> {
  const agent = must(await db.from('agents').select('*').eq('id', agentId).maybeSingle(), 'agent') as (AgentRow & { current_version: number; published_version: number | null; status: string; taking_calls: boolean }) | null
  if (!agent) throw new Error('No such agent')
  const [script, links, fields, outcomes, settings] = await Promise.all([
    db.from('scripts').select('opening_line, steps, end_rule, variables, strictness, raw_prompt').eq('agent_id', agentId).maybeSingle(),
    db.from('agent_projects').select('project_id').eq('agent_id', agentId),
    db.from('capture_fields').select('key, label, type, options, required, sort').eq('agent_id', agentId).order('sort'),
    db.from('outcome_definitions').select('key, label, description').order('sort'),
    db.from('settings').select('business_name, consent_text, ai_disclosure_text, calling_window_start, calling_window_end, timezone').eq('id', 1).maybeSingle(),
  ])
  const ids = (must(links, 'projects') as { project_id: string }[]).map((l) => l.project_id)
  const projects = ids.length ? must(await db.from('projects').select('*').in('id', ids).order('name'), 'projects') as ProjectRow[] : []
  const knowledge = must(await db.from('knowledge_items').select('type, body, tag, agent_id, project_id, active').or(`agent_id.is.null,agent_id.eq.${agentId}`), 'knowledge') as KnowledgeRow[]
  const sc = must(script, 'script') as ScriptRow | null
  return {
    agent,
    script: sc ?? { opening_line: '', steps: [], end_rule: '', variables: [], strictness: 50, raw_prompt: null },
    projects,
    knowledge,
    capture_fields: (must(fields, 'capture fields') as (CaptureField & { sort: number })[]).map(({ sort: _s, ...f }) => f),
    outcomes: must(outcomes, 'outcomes') as OutcomeRow[],
    settings: (must(settings, 'settings') as SettingsRow | null) ?? { business_name: 'KONU', consent_text: '', ai_disclosure_text: '', calling_window_start: '10:00', calling_window_end: '19:00', timezone: 'Asia/Kolkata' },
    version: agent.current_version,
    current_version: agent.current_version,
    published_version: agent.published_version,
    status: agent.status,
    taking_calls: agent.taking_calls,
  }
}
