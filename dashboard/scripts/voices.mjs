// Makes the audio for the sample calls.
//   SARVAM_API_KEY=... npm run voices     real Sarvam voices
//   npm run voices -- --from <folder>     joins ready-made lines, <folder>/<call>/<line>.wav
// With neither, it leaves the audio that is already there. `npm run build` runs it first.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { Mp3Encoder } from '@breezystack/lamejs'

const root = new URL('..', import.meta.url)
const file = (p) => new URL(p, root)
const calls = JSON.parse(readFileSync(file('src/data/conversations.json'), 'utf8'))
const key = process.env.SARVAM_API_KEY
const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : null
const URL_ = process.env.SARVAM_URL ?? 'https://api.sarvam.ai/text-to-speech'
const MODEL = 'bulbul:v3'
const GAP = 0.32
const BARS = 150

if (!key && !from) {
  console.log('voices: no SARVAM_API_KEY, keeping the audio that is already here')
  process.exit(0)
}

/** 16-bit mono samples out of a WAV file. */
function readWav(buf) {
  let rate = 0
  for (let at = 12; at + 8 <= buf.length;) {
    const id = buf.toString('latin1', at, at + 4)
    const size = buf.readUInt32LE(at + 4)
    const body = at + 8
    if (id === 'fmt ') {
      if (buf.readUInt16LE(body + 2) !== 1 || buf.readUInt16LE(body + 14) !== 16) throw new Error('expected 16-bit mono WAV')
      rate = buf.readUInt32LE(body + 4)
    }
    if (id === 'data') {
      const bytes = buf.subarray(body, Math.min(body + size, buf.length))
      const pcm = new Int16Array(bytes.length >> 1)
      for (let i = 0; i < pcm.length; i++) pcm[i] = bytes.readInt16LE(i * 2)
      return { rate, pcm }
    }
    at = body + size + (size % 2)
  }
  throw new Error('no sound in WAV')
}

async function sarvam(text, language_code, speaker) {
  const body = JSON.stringify({ text, language_code, speaker, model: MODEL, speech_sample_rate: 24000, output_audio_codec: 'wav' })
  const dir = file('node_modules/.cache/konu-voices/') // Vercel keeps this folder between builds, so lines are paid for once
  const saved = new URL(`${createHash('sha256').update(body).digest('hex').slice(0, 24)}.wav`, dir)
  if (existsSync(saved)) return readFileSync(saved)
  const res = await fetch(URL_, { method: 'POST', headers: { 'api-subscription-key': key, 'content-type': 'application/json' }, body })
  if (!res.ok) throw new Error(`Sarvam answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const wav = Buffer.from((await res.json()).audios[0], 'base64')
  mkdirSync(dir, { recursive: true })
  writeFileSync(saved, wav)
  return wav
}

async function make(call) {
  const lines = []
  for (const [i, turn] of call.turns.entries()) {
    const wav = from ? readFileSync(`${from}/${call.id}/${i}.wav`) : await sarvam(turn.text, call.code, call.voices[turn.who])
    lines.push({ who: turn.who, ...readWav(wav) })
  }
  const rate = lines[0].rate
  const gap = Math.round(GAP * rate)
  const all = new Int16Array(lines.reduce((n, l) => n + l.pcm.length + gap, gap))
  const turns = []
  let at = gap
  for (const l of lines) {
    all.set(l.pcm, at)
    turns.push([at / rate, (at + l.pcm.length) / rate].map((s) => Math.round(s * 100) / 100))
    at += l.pcm.length + gap
  }

  const step = all.length / BARS
  const loud = Array.from({ length: BARS }, (_, b) => {
    let sum = 0
    const a = Math.floor(b * step)
    const z = Math.floor((b + 1) * step)
    for (let i = a; i < z; i++) sum += all[i] ** 2
    return Math.sqrt(sum / (z - a))
  })
  const top = Math.max(...loud)

  const enc = new Mp3Encoder(1, rate, 56)
  const mp3 = []
  for (let i = 0; i < all.length; i += 1152) mp3.push(Buffer.from(enc.encodeBuffer(all.subarray(i, i + 1152))))
  mp3.push(Buffer.from(enc.flush()))
  return { mp3: Buffer.concat(mp3), seconds: Math.round((all.length / rate) * 10) / 10, turns, loud: loud.map((v) => Math.round((v / top) * 100)) }
}

try {
  const made = []
  for (const call of calls) made.push([call.id, await make(call)])
  // only now replace the old audio, so a failure half way leaves a working site
  mkdirSync(file('public/audio/'), { recursive: true })
  const info = { voices: from ? 'open' : 'sarvam', calls: {} }
  for (const [id, { mp3, ...rest }] of made) {
    writeFileSync(file(`public/audio/${id}.mp3`), mp3)
    info.calls[id] = { ...rest, mark: createHash('sha256').update(mp3).digest('hex').slice(0, 8) }
    console.log(`voices: ${id} ${rest.seconds}s ${Math.round(mp3.length / 1024)} KB`)
  }
  writeFileSync(file('src/data/audio.json'), JSON.stringify(info) + '\n')
} catch (err) {
  console.warn(`voices: ${err.message}. Keeping the audio that is already here.`)
}
