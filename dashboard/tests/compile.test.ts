import { describe, expect, it } from 'vitest'
import { compileAgent, fill, loadCompileInput, projectFacts, type CompileInput, type ProjectRow } from '../supabase/functions/_shared/compile'
import { fakeDb } from './fakedb'

const project: ProjectRow = {
  id: 'p1', name: 'IRA Moonglade', developer: 'IRA Realty', location: 'Kokapet, Hyderabad',
  configurations: [{ bhk: '3 BHK', size_sqft_min: 1800, size_sqft_max: 2400 }], price_band: '₹1.6–2.4 Cr',
  possession_date: '2028-12', amenities: ['Clubhouse', 'Pool'], rera_no: 'P02400001234', location_pin: { maps_url: 'https://maps.example/x' },
  visit_slots: [{ day: 'Sat', start: '10:00', end: '17:00' }], status: 'active', notes: null, brochure_path: null,
}
const base = (): CompileInput => ({
  agent: {
    id: 'a1', name: 'Priya', role: 'KONU sales associate', job: 'instant', description: 'Call new Moonglade leads and book visits',
    primary_language: 'te', languages: ['te', 'en', 'hi'], voice: { provider: 'piper', voice_id: 'te_IN-padmavathi', language: 'te' },
    behaviour: { interruption: 0.6 }, job_config: { transfer: { enabled: true, number: '+919876543210', when: 'asks for price negotiation' } },
    actions: { enabled: true, whatsapp: { enabled: true, send: ['location', 'brochure'] }, calendar: { enabled: true } }, config: { max_call_s: 420 },
  },
  script: { opening_line: 'Namaskaram {name}, KONU nunchi Priya.', steps: [{ id: 's1', name: 'Confirm interest', instruction: 'Ask if they still want a 3 BHK', example: 'Meeru 3 BHK chustunnara?' }], end_rule: 'End once a visit is booked or they decline.', variables: ['name', 'project'], strictness: 80, raw_prompt: null },
  projects: [project],
  knowledge: [
    { type: 'rule', body: 'Never quote a final price.', tag: 'pricing', agent_id: null, project_id: null, active: true },
    { type: 'rule', body: 'Old rule, switched off.', tag: null, agent_id: null, project_id: null, active: false },
    { type: 'fact', body: 'Site office open 10 to 6.', tag: null, agent_id: 'a1', project_id: null, active: true },
    { type: 'fact', body: 'Another agent only.', tag: null, agent_id: 'a2', project_id: null, active: true },
    { type: 'fact', body: 'For a project this agent does not sell.', tag: null, agent_id: null, project_id: 'p9', active: true },
  ],
  capture_fields: [{ key: 'budget_range', label: 'Budget range', type: 'select', options: ['₹1–1.5Cr', '₹1.5–2Cr'] }, { key: 'visit_booked', label: 'Visit booked', type: 'boolean', required: true }],
  outcomes: [{ key: 'qualified', label: 'Qualified', description: 'Visit booked' }, { key: 'not_interested', label: 'Not interested', description: '' }],
  settings: { business_name: 'KONU', consent_text: 'This call is recorded.', ai_disclosure_text: 'I am an AI assistant.', calling_window_start: '10:00', calling_window_end: '19:00', timezone: 'Asia/Kolkata' },
  version: 3,
})

describe('compileAgent', () => {
  const out = compileAgent(base())
  it('names the agent and version', () => expect(out.agent).toMatchObject({ id: 'a1', job: 'instant', version: 3 }))
  it('keeps the opening line verbatim, with its variables', () => expect(out.opening_line).toBe('Namaskaram {name}, KONU nunchi Priya.'))
  it('speaks Telugu first and switches', () => { expect(out.language).toEqual({ primary: 'te', also: ['en', 'hi'], switch_mid_call: true }); expect(out.system_prompt).toContain('Speak Telugu first') })
  it('includes project facts', () => { expect(out.system_prompt).toContain('IRA Moonglade by IRA Realty, in Kokapet'); expect(out.system_prompt).toContain('3 BHK, 1800–2400 sq ft') })
  it('only active rules that apply', () => { expect(out.knowledge.rules).toEqual(['Never quote a final price.']); expect(out.knowledge.facts).toEqual(['Site office open 10 to 6.']) })
  it('discloses AI and recording', () => expect(out.system_prompt).toContain('I am an AI assistant. This call is recorded.'))
  it('makes a JSON schema for capture', () => expect(out.capture.json_schema).toMatchObject({ properties: { budget_range: { enum: ['₹1–1.5Cr', '₹1.5–2Cr'] }, visit_booked: { type: 'boolean' } }, required: ['visit_booked'] }))
  it('turns actions into tools', () => expect(out.tools.map((t) => t.name)).toEqual(['save_fields', 'set_outcome', 'mark_dnc', 'end_call', 'transfer_to_human', 'whatsapp_send', 'book_site_visit']))
  it('strict scripts say so', () => expect(out.system_prompt).toContain('keep close to the example lines'))
  it('limits', () => expect(out.limits.max_call_s).toBe(420))
  it('fills what it already knows and leaves the lead\'s variables', () => {
    const b = base(); b.script.opening_line = 'Hi {name}, {agent_name} from {project}.'; b.script.variables = ['name', 'project', 'agent_name']
    const o = compileAgent(b)
    expect(o.opening_line).toBe('Hi {name}, Priya from IRA Moonglade.')
    expect(o.variables).toEqual(['name'])
  })

  it('drops disclosure only when switched off', () => {
    const b = base(); b.agent.config = { ai_disclosure: false }
    expect(compileAgent(b).compliance.ai_disclosure).toBeNull()
  })
  it('raw prompt mode still appends the KONU rules', () => {
    const b = base(); b.agent.config = { raw_prompt_mode: true }; b.script.raw_prompt = 'CUSTOM PROMPT'
    const p = compileAgent(b).system_prompt
    expect(p.startsWith('CUSTOM PROMPT')).toBe(true)
    expect(p).toContain('Never quote a final price.')
  })
  it('no tools beyond the basics when actions are off', () => {
    const b = base(); b.agent.actions = { enabled: false }; b.agent.job_config = {}
    expect(compileAgent(b).tools.map((t) => t.name)).toEqual(['save_fields', 'set_outcome', 'mark_dnc', 'end_call'])
  })
})

describe('projectFacts', () => {
  it('warns about sold out projects', () => expect(projectFacts({ ...project, status: 'sold_out' }).join(' ')).toContain('Do not pitch it'))
  it('pre-launch collects EOI', () => expect(projectFacts({ ...project, status: 'pre_launch' }).join(' ')).toContain('expression of interest'))
})

describe('fill', () => {
  it('fills known variables only', () => expect(fill('Hi {name}, about {project} {x}', { name: 'Ravi', project: 'Moonglade' })).toBe('Hi Ravi, about Moonglade {x}'))
})

describe('loadCompileInput', () => {
  it('reads an agent with its projects and knowledge', async () => {
    const b = base()
    const db = fakeDb({
      agents: [{ ...b.agent, current_version: 2, published_version: 1, status: 'draft', taking_calls: false }],
      scripts: [{ agent_id: 'a1', ...b.script }],
      agent_projects: [{ agent_id: 'a1', project_id: 'p1' }],
      projects: [project],
      capture_fields: b.capture_fields.map((f, i) => ({ ...f, agent_id: 'a1', sort: i })),
      outcome_definitions: b.outcomes,
      settings: [{ id: 1, ...b.settings }],
      knowledge_items: b.knowledge,
    })
    const input = await loadCompileInput(db, 'a1')
    expect(input.projects.map((p) => p.name)).toEqual(['IRA Moonglade'])
    expect(input.knowledge.some((k) => k.agent_id === 'a2')).toBe(false)
    expect(input.capture_fields[0]).not.toHaveProperty('sort')
    expect(compileAgent(input).agent.version).toBe(2)
  })
})
