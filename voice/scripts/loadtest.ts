// Load test, with no phone network or paid APIs: many calls are pushed at the service at once, as the
// console's queue would, with realistic delays for speech recognition, the model and the voice.
// Checks: never more than 4 calls at once, every call ends and is reported, and how long the caller waits
// for the agent's answer (the service's own share; the real APIs add their time on top).
//   node --experimental-transform-types scripts/loadtest.ts [calls=24] [turns=3]
import { App } from '../src/app.ts'
import { FakeBrain } from '../src/brain.ts'
import { loadConfig } from '../src/config.ts'
import type { Konu } from '../src/konu.ts'
import { FakeSpeech } from '../src/speech.ts'
import { FakeTelephony } from '../src/telephony/fake.ts'

process.env.LOG_SILENT = 'true'
const CALLS = Number(process.argv[2] ?? 24)
const TURNS = Number(process.argv[3] ?? 3)
const DELAY = { stt: 350, brain: 650, tts: 250 } // typical for streaming-free REST calls from India

const config = loadConfig({ VOICE_API_KEY: 'k'.repeat(32), KONU_SECRET: 's', KONU_SUPABASE_URL: 'https://sb.test', PUBLIC_URL: 'https://voice.test', TELEPHONY: 'fake', BRAIN: 'fake', OUTBOUND_PER_MINUTE: '1000' })
const ended: Record<string, unknown>[] = []
const konu = {
  async event() { return { ok: true } },
  async tool() { await new Promise((r) => setTimeout(r, 80)); return { saved: true } },
  async ended(_u: string, b: Record<string, unknown>) { ended.push(b); return true },
} as unknown as Konu

class SlowSpeech extends FakeSpeech {
  override async hear() { await new Promise((r) => setTimeout(r, DELAY.stt)); return { text: 'two BHK near Kokapet, around one crore', lang: 'en' as const } }
  override async say(text: string) { await new Promise((r) => setTimeout(r, DELAY.tts)); return super.say(text, 'en') }
}
const brain = new FakeBrain((turns) => {
  const userTurns = turns.filter((t) => t.role === 'user').length
  return userTurns >= TURNS
    ? { say: 'Thank you, someone from KONU will call you. Goodbye.', lang: 'en', actions: [{ tool: 'set_outcome', args: { outcome: 'interested' } }], end: true }
    : { say: 'Got it. What is your budget?', lang: 'en', actions: [{ tool: 'save_fields', args: { configuration: '2 BHK' } }], end: false }
}, DELAY.brain)

const telephony = new FakeTelephony()
const app = new App({ config, konu, speech: new SlowSpeech(), brain, telephony })
const waits: number[] = []
let maxLive = 0

telephony.onDial = async (id) => {
  const s = app.sessionByProvider(id)
  if (!s) return
  await app.ring(s)
  await new Promise((r) => setTimeout(r, 300 + Math.random() * 1200))
  await app.answer(s, id)
  maxLive = Math.max(maxLive, [...app.sessions.values()].filter((x) => x.status !== 'ended').length)
  let spokeAt = 0, plays = 0
  const link = { play() { plays++; if (spokeAt) { waits.push(Date.now() - spokeAt); spokeAt = 0 } }, clear() {} }
  const frame = app.media(s, link)
  const tone = Int16Array.from({ length: 160 }, (_, i) => Math.round(Math.sin(i / 3) * 6000)), hush = new Int16Array(160)
  // the caller answers each time the agent finishes, until the call ends
  for (let t = 0; t < TURNS && s.status !== 'ended'; t++) {
    // wait for the agent to have spoken (the opening line, then each reply) and finished
    while (plays <= t || s.agentSpeaking) await new Promise((r) => setTimeout(r, 20))
    await new Promise((r) => setTimeout(r, 200))
    for (let i = 0; i < 40; i++) frame(tone)
    for (let i = 0; i < 40; i++) frame(hush)
    spokeAt = Date.now()
    await new Promise((r) => { const iv = setInterval(() => { if (!spokeAt) { clearInterval(iv); r(null) } }, 20) })
  }
}
telephony.onHangup = (id) => { const s = app.sessionByProvider(id); if (s) void app.hangup(s, { cause: 'NORMAL_HANGUP' }) }

// The console's queue: start calls while it can, retry the refused ones a little later.
const started = Date.now()
const queue = Array.from({ length: CALLS }, (_, i) => `2f0c0000-0000-4000-8000-${String(i).padStart(12, '0')}`)
let refused = 0
while (queue.length || app.lines.count) {
  const id = queue[0]
  if (id) {
    const r = await app.start({ konu_call_id: id, phone: `+9198${String(10000000 + queue.length).slice(0, 8)}`, system_prompt: 'You are a test agent.', opening_line: 'Hello, this is KONU\'s AI assistant.', language_hint: 'en', languages: ['en'],
      behaviour: { interruption: 0.5, silence_timeout_s: 8 }, limits: { max_call_s: 300, wrap_up_line: 'Bye.' }, compliance: {}, tools: [{ name: 'save_fields' }, { name: 'set_outcome' }, { name: 'end_call' }],
      tool_urls: { save_answer: 'https://n8n.test/a', slots: 'https://n8n.test/b', book: 'https://n8n.test/c', transfer: 'https://n8n.test/d' }, ended_url: 'https://n8n.test/e' })
    if (r.status === 200) queue.shift(); else refused++
  }
  await new Promise((r) => setTimeout(r, 100))
}
await new Promise((r) => setTimeout(r, 500))

waits.sort((a, b) => a - b)
const p = (q: number) => waits[Math.min(waits.length - 1, Math.floor(waits.length * q))]
const result = {
  calls: CALLS, reported: ended.length, all_answered: ended.every((e) => e.pickup === 'answered'),
  peak_lines: app.lines.peak, max_live_calls: maxLive, refused_and_retried: refused,
  turn_wait_ms: { p50: p(0.5), p95: p(0.95), max: waits.at(-1) }, expected_wait_ms: DELAY.stt + DELAY.brain + DELAY.tts,
  seconds: Math.round((Date.now() - started) / 100) / 10,
}
console.log(JSON.stringify(result, null, 2))
const ok = result.reported === CALLS && result.peak_lines <= 4 && result.max_live_calls <= 4 && result.turn_wait_ms.p50 >= result.expected_wait_ms && result.turn_wait_ms.p95 < result.expected_wait_ms + 400
console.log(ok ? 'PASS' : 'FAIL')
process.exit(ok ? 0 : 1)
