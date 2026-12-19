// The console side of api/agent-ai.js. Every call carries the admin's session token.
import type { CaptureField, Step } from '../../supabase/functions/_shared/compile'
import { accessToken } from './supabase'

export type DraftScript = { opening_line: string; steps: (Omit<Step, 'id' | 'example'> & { example: string | null })[]; end_rule: string; variables: string[] }
export type Draft = { name: string; role: string; description: string; script: DraftScript; facts: string[]; rules: string[]; capture_fields: (CaptureField & { options: string[]; required: boolean })[] }
export type Edit = { script: DraftScript; summary: string }
export type Turn = { reply: string; captured: { key: string; value: string }[]; outcome: string | null; end_call: boolean }
export type Extracted = {
  facts: string[]
  project: null | { name: string | null; developer: string | null; location: string | null; price_band: string | null; possession_date: string | null; rera_no: string | null; amenities: string[]; configurations: { bhk: string; size_sqft_min: number | null; size_sqft_max: number | null; price: string | null }[] }
}

type Modes = {
  draft: { in: { description: string; job: string; languages: string[]; template: string | null; projects: { name: string; facts: string[] }[] }; out: Draft }
  edit: { in: { instruction: string; script: DraftScript }; out: Edit }
  chat: { in: { system_prompt: string; message: string; history: { role: 'user' | 'assistant'; content: string }[]; test?: boolean }; out: Turn }
  extract: { in: { image: string; media_type: string; hint?: string }; out: Extracted }
  say_as: { in: { text: string; language: 'te' | 'hi' | 'en' }; out: { text: string } }
  judge: { in: { scenario: string; expected: string; checks: string[]; caller: string; reply: string; captured: { key: string; value: string }[]; language: string }; out: Verdict }
}

export type Verdict = { pass: boolean; intent_ok: boolean | null; amount_ok: boolean | null; unit_ok: boolean | null; locality_ok: boolean | null; notes: string }

/** ok: the answer. off: Claude is not switched on in Vercel, so the console works without it. */
export type AiResult<T> = { ok: true; data: T } | { ok: false; off: boolean; error: string }

export async function agentAi<M extends keyof Modes>(mode: M, body: Modes[M]['in']): Promise<AiResult<Modes[M]['out']>> {
  const token = await accessToken()
  if (!token) return { ok: false, off: false, error: 'Sign in again to use the KONU assistant.' }
  let res: Response
  try {
    res = await fetch('/api/agent-ai', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ mode, ...body }) })
  } catch {
    return { ok: false, off: false, error: 'Could not reach the server.' }
  }
  // In local dev there is no serverless function, so a 404 means the same as "off".
  if (res.status === 501 || res.status === 404) return { ok: false, off: true, error: 'The KONU assistant is not switched on yet. Ask KONU support to turn it on.' }
  const data = await res.json().catch(() => null)
  if (!res.ok) return { ok: false, off: false, error: (data && typeof data.error === 'string' && data.error) || 'Something went wrong.' }
  return { ok: true, data }
}

/** Shrinks a photo to at most `max` px on its long side and returns it as base64 JPEG, small enough to send. */
export async function imageForClaude(file: File, max = 1600): Promise<{ image: string; media_type: string }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const url = canvas.toDataURL('image/jpeg', 0.86)
  return { image: url.slice(url.indexOf(',') + 1), media_type: 'image/jpeg' }
}
