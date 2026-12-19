// Phone audio: 8 kHz μ-law in and out. Inside the service everything is 16-bit PCM.

const BIAS = 0x84, CLIP = 32635

export function linearToMulaw(sample: number): number {
  let s = Math.max(-CLIP, Math.min(CLIP, Math.round(sample)))
  const sign = s < 0 ? 0x80 : 0
  if (sign) s = -s
  s += BIAS
  let exponent = 7
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; mask >>= 1) exponent--
  const mantissa = (s >> (exponent + 3)) & 0x0f
  return ~(sign | (exponent << 4) | mantissa) & 0xff
}

export function mulawToLinear(byte: number): number {
  const u = ~byte & 0xff
  const sign = u & 0x80, exponent = (u >> 4) & 0x07, mantissa = u & 0x0f
  const s = (((mantissa << 3) + BIAS) << exponent) - BIAS
  return sign ? -s : s
}

export function decodeMulaw(buf: Uint8Array): Int16Array {
  const out = new Int16Array(buf.length)
  for (let i = 0; i < buf.length; i++) out[i] = mulawToLinear(buf[i])
  return out
}

export function encodeMulaw(pcm: Int16Array): Uint8Array {
  const out = new Uint8Array(pcm.length)
  for (let i = 0; i < pcm.length; i++) out[i] = linearToMulaw(pcm[i])
  return out
}

/** Linear resampling: good enough for speech on a phone line. */
export function resample(pcm: Int16Array, from: number, to: number): Int16Array {
  if (from === to || pcm.length === 0) return pcm
  const n = Math.max(1, Math.round((pcm.length * to) / from))
  const out = new Int16Array(n)
  const step = from / to
  for (let i = 0; i < n; i++) {
    const x = i * step, j = Math.floor(x), k = Math.min(pcm.length - 1, j + 1), f = x - j
    out[i] = Math.round(pcm[j] * (1 - f) + pcm[k] * f)
  }
  return out
}

/** 16-bit mono PCM to a WAV file (for speech recognition). */
export function toWav(pcm: Int16Array, rate: number): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}

/** A WAV file to 16-bit mono PCM and its rate. Understands PCM16 and μ-law WAVs; stereo is mixed down. */
export function fromWav(buf: Buffer): { pcm: Int16Array; rate: number } {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file')
  let off = 12, format = 1, channels = 1, rate = 8000, bits = 16
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), size = buf.readUInt32LE(off + 4), body = off + 8
    if (id === 'fmt ') { format = buf.readUInt16LE(body); channels = buf.readUInt16LE(body + 2); rate = buf.readUInt32LE(body + 4); bits = buf.readUInt16LE(body + 14) }
    if (id === 'data') {
      const end = Math.min(buf.length, body + size)
      let mono: Int16Array
      if (format === 7 && bits === 8) mono = decodeMulaw(buf.subarray(body, end))
      else if (format === 1 && bits === 16) mono = new Int16Array(buf.buffer.slice(buf.byteOffset + body, buf.byteOffset + body + ((end - body) & ~1)))
      else throw new Error(`unsupported WAV format ${format}/${bits}`)
      if (channels > 1) {
        const out = new Int16Array(Math.floor(mono.length / channels))
        for (let i = 0; i < out.length; i++) { let s = 0; for (let c = 0; c < channels; c++) s += mono[i * channels + c]; out[i] = s / channels }
        mono = out
      }
      return { pcm: mono, rate }
    }
    off = body + size + (size & 1)
  }
  throw new Error('WAV has no data')
}

export function rms(pcm: Int16Array): number {
  if (!pcm.length) return 0
  let s = 0
  for (let i = 0; i < pcm.length; i++) s += pcm[i] * pcm[i]
  return Math.sqrt(s / pcm.length)
}

/** Milliseconds of audio in a PCM buffer. */
export const ms = (samples: number, rate: number) => (samples / rate) * 1000
