// Turns what n8n sends (POST /calls/start) or what agent-runtime returns (incoming calls) into one CallSpec.
import type { Tool } from './brain.ts'
import type { CallSpec } from './session.ts'
import { toLang, type Lang } from './speech.ts'

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))
const langs = (v: unknown, primary: Lang): Lang[] => {
  const l = (Array.isArray(v) ? v : []).map(toLang).filter((x): x is Lang => !!x)
  return [...new Set([primary, ...l])]
}
export const fill = (t: string, vars: Record<string, string>) => t.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] ? vars[k] : m))

const behaviourOf = (b: Obj, limits: Obj) => ({
  interruption: typeof b.interruption === 'number' ? b.interruption : 0.5,
  silence_timeout_s: Number(b.silence_timeout_s ?? limits.silence_timeout_s ?? 8),
})
const limitsOf = (l: Obj) => ({
  max_call_s: Number(l.max_call_s ?? 600),
  wrap_up_line: str(l.wrap_up_line) || 'Thank you for your time. Someone from KONU will follow up. Have a good day.',
})
const complianceOf = (c: Obj) => ({ recording_notice: str(c.recording_notice) || null, ai_disclosure: str(c.ai_disclosure) || null })

/** POST /calls/start from n8n's "Build voice request". Returns the spec or what is wrong with the request. */
export function fromStart(body: unknown): { spec: CallSpec } | { errors: string[] } {
  const b = obj(body)
  const errors: string[] = []
  const konuCallId = str(b.konu_call_id || b.call_id)
  const phone = str(b.phone)
  if (!/^[0-9a-f-]{36}$/i.test(konuCallId)) errors.push('konu_call_id')
  if (!/^\+\d{8,15}$/.test(phone)) errors.push('phone (E.164)')
  if (!str(b.system_prompt)) errors.push('system_prompt')
  const urls = obj(b.tool_urls)
  for (const k of ['save_answer', 'slots', 'book', 'transfer']) if (!/^https?:\/\//.test(str(urls[k]))) errors.push(`tool_urls.${k}`)
  if (!/^https?:\/\//.test(str(b.ended_url))) errors.push('ended_url')
  if (errors.length) return { errors }
  const primary = toLang(b.language_hint) ?? 'te'
  const limits = obj(b.limits)
  return {
    spec: {
      konuCallId, phone, name: str(b.name), project: str(b.project), direction: 'outbound', test: b.test === true,
      systemPrompt: str(b.system_prompt), openingLine: str(b.opening_line), sayAndEnd: str(b.say_and_end) || null,
      voice: obj(b.voice), languageHint: primary, languages: langs(b.languages, primary),
      behaviour: behaviourOf(obj(b.behaviour), limits), limits: limitsOf(limits), compliance: complianceOf(obj(b.compliance)),
      tools: (Array.isArray(b.tools) ? b.tools : []) as Tool[],
      toolUrls: { save_answer: str(urls.save_answer), slots: str(urls.slots), book: str(urls.book), transfer: str(urls.transfer) },
      endedUrl: str(b.ended_url), memory: null,
      context: { direction: 'outbound', queue_id: b.queue_id ?? null, lead_id: b.lead_id ?? null, campaign_id: b.campaign_id ?? null },
    },
  }
}

/** An incoming call: the agent from agent-runtime, the caller's memory, and n8n's webhooks for tools and the end. */
export function fromRuntime(rt: unknown, call: { konuCallId: string; from: string; memory: { summary?: string } | null; n8nUrl: string }): CallSpec {
  const p = obj(rt)
  const agent = obj(p.agent), language = obj(p.language), limits = obj(p.limits), capture = obj(p.capture), job = obj(p.job)
  const projects = (Array.isArray(p.projects) ? p.projects : []).map(obj)
  const project = str(projects[0]?.name)
  const vars = { agent_name: str(agent.name), project, name: '' }
  const primary = toLang(language.primary) ?? 'te'
  const T = `${call.n8nUrl}/webhook/konu/tool`
  const transfer = obj(job.transfer)
  const tools = (Array.isArray(p.tools) ? p.tools : []) as Tool[]
  return {
    konuCallId: call.konuCallId, phone: call.from, name: '', project, direction: 'inbound',
    systemPrompt: fill(str(p.system_prompt), vars), openingLine: fill(str(p.opening_line), vars), sayAndEnd: p.say_and_end ? fill(str(p.say_and_end), vars) : null,
    voice: obj(p.voice), languageHint: primary, languages: langs(language.also, primary),
    behaviour: behaviourOf(obj(p.behaviour), limits), limits: limitsOf(limits), compliance: complianceOf(obj(p.compliance)),
    tools,
    toolUrls: { save_answer: `${T}/save-answer`, slots: `${T}/slots`, book: `${T}/book`, transfer: `${T}/transfer` },
    endedUrl: `${call.n8nUrl}/webhook/konu/voice/call-ended`,
    memory: call.memory?.summary ?? null,
    // n8n remembers this for outgoing calls when it starts them; an incoming call brings it along instead.
    context: {
      direction: 'inbound', agent: str(agent.name), phone: call.from, name: '', project, test: false,
      outcomes: (Array.isArray(p.outcomes) ? p.outcomes : []).map((o) => str(obj(o).key)).filter(Boolean),
      fields: (Array.isArray(capture.fields) ? capture.fields : []).map((f) => str(obj(f).key)).filter(Boolean),
      maps: str(obj(projects[0]?.location_pin).maps_url),
      transfer: transfer.enabled && transfer.number ? str(transfer.number) : null,
      whatsapp: tools.some((t) => t.name === 'whatsapp_send'),
    },
  }
}
