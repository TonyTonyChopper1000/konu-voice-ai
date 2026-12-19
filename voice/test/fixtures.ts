// Shared test data: a start request as n8n builds it, and an agent as agent-runtime returns it.
export const CALL_ID = '2f0c0000-0000-4000-8000-000000000001'

export const startBody = (over: Record<string, unknown> = {}) => ({
  konu_call_id: CALL_ID, call_id: CALL_ID, phone: '+919811112345', name: 'Ravi', project: 'IRA Moonglade', test: false, reason: 'new_lead', attempt: 1,
  agent_name: 'Preeti', agent_version: 3, language_hint: 'te', languages: ['te', 'en', 'hi'],
  system_prompt: 'You are Preeti, a voice agent for KONU.', opening_line: 'Namaskaram Ravi garu, Preeti from KONU here, about IRA Moonglade.', say_and_end: null,
  voice: { provider: 'sarvam', voice_id: 'anushka', language: 'te', speed: 1 },
  behaviour: { interruption: 0.6, silence_timeout_s: 8 }, limits: { max_call_s: 600, wrap_up_line: 'Thank you, goodbye.', silence_timeout_s: 8 },
  compliance: { recording_notice: 'This call may be recorded.', ai_disclosure: 'I am KONU\'s AI assistant.' },
  tools: [{ name: 'save_fields' }, { name: 'set_outcome' }, { name: 'mark_dnc' }, { name: 'end_call' }, { name: 'transfer_to_human' }, { name: 'book_site_visit' }],
  capture_schema: {},
  tool_urls: { save_answer: 'https://n8n.test/webhook/konu/tool/save-answer', slots: 'https://n8n.test/webhook/konu/tool/slots', book: 'https://n8n.test/webhook/konu/tool/book', transfer: 'https://n8n.test/webhook/konu/tool/transfer' },
  ended_url: 'https://n8n.test/webhook/konu/voice/call-ended',
  ...over,
})

export const runtimePayload = () => ({
  schema: 'konu.agent/1',
  agent: { id: 'a1', name: 'Preeti', role: 'Receptionist', job: 'inbound', version: 2 },
  language: { primary: 'te', also: ['en', 'hi'], switch_mid_call: true },
  voice: { provider: 'sarvam', voice_id: 'anushka', language: 'te' },
  behaviour: { interruption: 0.5, silence_timeout_s: 8 },
  opening_line: 'Namaskaram, this is {agent_name} from KONU, about {project}.',
  system_prompt: 'You are {agent_name}.',
  projects: [{ id: 'p1', name: 'IRA Moonglade', facts: [], brochure_path: null, location_pin: { maps_url: 'https://maps.test/x' } }],
  capture: { fields: [{ key: 'budget_range', label: 'Budget' }], json_schema: {} },
  outcomes: [{ key: 'qualified' }, { key: 'callback' }],
  tools: [{ name: 'save_fields' }, { name: 'transfer_to_human' }],
  job: { transfer: { enabled: true, number: '+914012345678' } },
  limits: { max_call_s: 600, wrap_up_line: 'Thanks, bye.', silence_timeout_s: 8 },
  compliance: { recording_notice: null, ai_disclosure: 'I am an AI assistant.' },
  say_and_end: null,
})
