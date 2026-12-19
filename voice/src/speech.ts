// Speech to text and text to speech. Sarvam for real calls (Saarika recognises Telugu, Hindi, English
// and mixes of them; Bulbul speaks them); a fake for tests and the load test.
// Request shapes follow Sarvam's REST API; check them against the docs when the key is first set.
import { fromWav, resample, toWav } from './audio.ts'
import type { Config } from './config.ts'
import type { Fetch } from './konu.ts'

export type Lang = 'te' | 'hi' | 'en'
export type Heard = { text: string; lang: Lang | null }
export type VoiceSpec = { provider?: string; voice_id?: string; language?: string; speed?: number; pitch?: number }

export interface Speech {
  /** 8 kHz PCM of one caller turn to text. */
  hear(pcm8k: Int16Array, hint?: Lang): Promise<Heard>
  /** Text to 8 kHz PCM, in the given language and voice. */
  say(text: string, lang: Lang, voice: VoiceSpec): Promise<Int16Array>
}

const BCP47: Record<Lang, string> = { te: 'te-IN', hi: 'hi-IN', en: 'en-IN' }
export const toLang = (code: unknown): Lang | null => {
  const c = String(code ?? '').slice(0, 2).toLowerCase()
  return c === 'te' || c === 'hi' || c === 'en' ? c : null
}

/** Splits a reply into pieces the voice engine accepts, at sentence ends where it can. */
export function chunkText(text: string, max = 450): string[] {
  const parts = text.match(/[^.!?।]+[.!?।]*\s*/g) ?? [text]
  const out: string[] = []
  let cur = ''
  for (const p of parts) {
    if ((cur + p).length > max && cur) { out.push(cur.trim()); cur = '' }
    if (p.length > max) { for (let i = 0; i < p.length; i += max) out.push(p.slice(i, i + max).trim()); continue }
    cur += p
  }
  if (cur.trim()) out.push(cur.trim())
  return out.filter(Boolean)
}

export class SarvamSpeech implements Speech {
  private cache = new Map<string, Int16Array>()
  constructor(private c: Config['sarvam'], private f: Fetch = fetch) {}

  private headers(json = true): Record<string, string> {
    return { 'api-subscription-key': this.c.apiKey, ...(json ? { 'content-type': 'application/json' } : {}) }
  }

  async hear(pcm8k: Int16Array, hint?: Lang): Promise<Heard> {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(toWav(resample(pcm8k, 8000, 16000), 16000))], { type: 'audio/wav' }), 'turn.wav')
    form.append('model', this.c.sttModel)
    form.append('language_code', 'unknown') // the caller may switch language at any time
    void hint
    const r = await this.f('https://api.sarvam.ai/speech-to-text', { method: 'POST', headers: this.headers(false), body: form, signal: AbortSignal.timeout(10_000) })
    if (!r.ok) throw new Error(`sarvam stt ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const j = (await r.json()) as { transcript?: string; language_code?: string }
    return { text: (j.transcript ?? '').trim(), lang: toLang(j.language_code) }
  }

  async say(text: string, lang: Lang, voice: VoiceSpec): Promise<Int16Array> {
    const speaker = voice.provider === 'sarvam' && voice.voice_id ? voice.voice_id : this.c.defaultSpeaker
    const key = `${lang}|${speaker}|${voice.speed ?? 1}|${text}`
    const hit = this.cache.get(key)
    if (hit) return hit
    const pieces: Int16Array[] = []
    for (const part of chunkText(text)) {
      const r = await this.f('https://api.sarvam.ai/text-to-speech', {
        method: 'POST', headers: this.headers(), signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({ text: part, target_language_code: BCP47[lang], speaker, model: this.c.ttsModel, speech_sample_rate: 8000, pace: Math.min(2, Math.max(0.5, voice.speed ?? 1)), enable_preprocessing: true }),
      })
      if (!r.ok) throw new Error(`sarvam tts ${r.status}: ${(await r.text()).slice(0, 200)}`)
      const j = (await r.json()) as { audios?: string[] }
      for (const b64 of j.audios ?? []) { const w = fromWav(Buffer.from(b64, 'base64')); pieces.push(resample(w.pcm, w.rate, 8000)) }
    }
    const out = concat(pieces)
    if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value as string)
    if (text.length < 300) this.cache.set(key, out)
    return out
  }
}

export function concat(parts: Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

/**
 * For tests and the load test. A caller turn is "heard" as the next line in `script`; speech is
 * 60 ms of quiet tone per word, so timing behaves like the real thing without any network.
 */
export class FakeSpeech implements Speech {
  heard: string[] = []
  spoken: { text: string; lang: Lang }[] = []
  constructor(public script: (string | Heard)[] = [], public delayMs = 0) {}
  async hear(): Promise<Heard> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    const next = this.script.shift() ?? ''
    const h = typeof next === 'string' ? { text: next, lang: null } : next
    this.heard.push(h.text)
    return h
  }
  async say(text: string, lang: Lang): Promise<Int16Array> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs))
    this.spoken.push({ text, lang })
    const n = Math.max(1, text.split(/\s+/).length) * 480
    const pcm = new Int16Array(n)
    for (let i = 0; i < n; i++) pcm[i] = Math.round(Math.sin(i / 6) * 300)
    return pcm
  }
}
