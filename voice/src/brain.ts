// The agent's next move. The model gets the agent's compiled instructions plus a short protocol, and
// answers with one JSON object: what to say, in which language, which tools to run, and whether to hang up.
// JSON-in-text (rather than provider tool calling) works the same on Sarvam and Claude.
import type { Config } from './config.ts'
import type { Fetch } from './konu.ts'
import type { Lang } from './speech.ts'
import { toLang } from './speech.ts'

export type Tool = { name: string; description?: string; parameters?: { properties?: Record<string, { type?: string; enum?: unknown[]; description?: string }>; required?: string[] } }
export type Action = { tool: string; args: Record<string, unknown> }
export type Reply = { say: string; lang: Lang | null; actions: Action[]; end: boolean }
export type Turn = { role: 'user' | 'assistant'; content: string }

export interface Brain {
  next(system: string, turns: Turn[]): Promise<string>
}

/** The tools as the model sees them. A calendar booking becomes two steps: get slots, then book one. */
export function modelTools(tools: Tool[]): Tool[] {
  const out: Tool[] = []
  for (const t of tools) {
    if (t.name === 'book_site_visit') {
      out.push({ name: 'get_visit_slots', description: 'Get the next free site-visit slots. Offer them to the caller.', parameters: { properties: {} } })
      out.push({ name: 'book_site_visit', description: 'Book one slot the caller chose (slot_id from get_visit_slots). Read it back to confirm only after the result says booked.', parameters: { properties: { slot_id: { type: 'string' } }, required: ['slot_id'] } })
    } else if (t.name.startsWith('webhook_')) continue
    else out.push(t)
  }
  return out
}

const describe = (t: Tool) => {
  const props = Object.entries(t.parameters?.properties ?? {}).map(([k, v]) => `${k}${v.enum ? ` (${v.enum.join('|')})` : v.type ? ` (${v.type})` : ''}`)
  return `- ${t.name}(${props.join(', ')}): ${t.description ?? ''}`
}

/** The agent's own instructions, what we know about this call, and how to reply. */
export function systemPrompt(agentPrompt: string, tools: Tool[], extra: { memory?: string | null; direction: 'inbound' | 'outbound'; now: Date; name?: string; project?: string }): string {
  const ist = extra.now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })
  const facts = [
    `It is ${ist} in Hyderabad (IST).`,
    extra.direction === 'inbound' ? 'The caller rang KONU.' : `You called ${extra.name || 'this person'}${extra.project ? ` about ${extra.project}` : ''}. Check you are speaking to the right person before naming their enquiry.`,
    extra.memory ? `Last time this caller said: ${extra.memory}` : '',
  ].filter(Boolean)
  return `${agentPrompt.trim()}

## This call
${facts.join('\n')}

## How to reply (a live phone call)
Reply with ONE JSON object and nothing else, no code fences:
{"say": "what you say next", "lang": "te" | "hi" | "en", "actions": [{"tool": "name", "args": {}}], "end": false}
- say: one or two short sentences, in the caller's current language and its own script (Telugu in Telugu script, Hindi in Devanagari). Ask one question at a time. Never ask again for something the caller already said. If the caller is unsure, note it as "pending" and move on.
- lang: the language of "say". If the caller switches language, switch with them.
- actions: tools to run now, possibly none:
${modelTools(tools).map(describe).join('\n')}
- end: true only once you have said goodbye.
- A message starting with TOOL_RESULT is a tool's answer, not the caller. Reply to it with JSON as usual.
- Say amounts in full with their unit ("sixty lakh rupees", "two hundred square yards"), and repeat a corrected amount once to confirm.
- If the caller asks to stop being called: apologise, confirm, run mark_dnc, end. If they are driving or busy: offer a call-back time and end quickly.
- Never ask for or accept an OTP, card number, PIN or password. If offered, stop them at once.
- Never promise prices, availability, approvals, returns or legal outcomes beyond the facts given.`
}

/** Reads the model's answer. Anything that is not the JSON shape is spoken as it is. */
export function parseReply(text: string): Reply {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const a = cleaned.indexOf('{'), z = cleaned.lastIndexOf('}')
  if (a >= 0 && z > a) {
    try {
      const j = JSON.parse(cleaned.slice(a, z + 1)) as Record<string, unknown>
      const actions = Array.isArray(j.actions) ? j.actions.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map((x) => ({ tool: String(x.tool ?? x.name ?? ''), args: (x.args && typeof x.args === 'object' ? x.args : {}) as Record<string, unknown> })).filter((x) => x.tool) : []
      return { say: speakable(String(j.say ?? '')), lang: toLang(j.lang), actions, end: j.end === true }
    } catch { /* fall through */ }
  }
  return { say: speakable(cleaned), lang: null, actions: [], end: false }
}

/** Removes what a voice should not read out: markdown, emoji, bracketed stage directions. */
export function speakable(s: string): string {
  return s.replace(/[*_#`>]+/g, '').replace(/\[[^\]]*\]/g, '').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim()
}

// ---------------------------------------------------------------- providers

/** Models want the first message from the user; a call starts with the agent speaking. */
const opened = (turns: Turn[]): Turn[] => {
  const t = turns[0]?.role === 'assistant' ? [{ role: 'user' as const, content: '(The call has connected.)' }, ...turns] : [...turns]
  // and no two messages in a row from the same side
  const out: Turn[] = []
  for (const x of t) { const last = out[out.length - 1]; if (last && last.role === x.role) last.content += `\n${x.content}`; else out.push({ ...x }) }
  return out
}

export class SarvamBrain implements Brain {
  constructor(private c: Config['sarvam'], private f: Fetch = fetch) {}
  async next(system: string, turns: Turn[]): Promise<string> {
    const r = await this.f('https://api.sarvam.ai/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(12_000),
      headers: { 'content-type': 'application/json', 'api-subscription-key': this.c.apiKey, authorization: `Bearer ${this.c.apiKey}` },
      body: JSON.stringify({ model: this.c.chatModel, temperature: 0.3, max_tokens: 400, messages: [{ role: 'system', content: system }, ...opened(turns)] }),
    })
    if (!r.ok) throw new Error(`sarvam chat ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] }
    return j.choices?.[0]?.message?.content ?? ''
  }
}

export class ClaudeBrain implements Brain {
  constructor(private key: string, private model: string, private f: Fetch = fetch) {}
  async next(system: string, turns: Turn[]): Promise<string> {
    const r = await this.f('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(12_000),
      headers: { 'content-type': 'application/json', 'x-api-key': this.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: this.model, system, max_tokens: 400, temperature: 0.3, messages: opened(turns) }),
    })
    if (!r.ok) throw new Error(`claude ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const j = (await r.json()) as { content?: { type: string; text?: string }[] }
    return (j.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('')
  }
}

/** For tests: answers from a function of the conversation so far. */
export class FakeBrain implements Brain {
  calls: { system: string; turns: Turn[] }[] = []
  constructor(public answer: (turns: Turn[]) => Reply | string, public delayMs = 0) {}
  async next(system: string, turns: Turn[]): Promise<string> {
    this.calls.push({ system, turns: turns.map((t) => ({ ...t })) })
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    const a = this.answer(turns)
    return typeof a === 'string' ? a : JSON.stringify(a)
  }
}
