/** Bar heights for a call's waveform strip: decorative, stable per call (the recording itself is not decoded). */
export function waveBars(seed: string, n = 64): number[] {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return Array.from({ length: n }, (_, i) => {
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
    const env = 0.55 + 0.45 * Math.sin((i / n) * Math.PI)
    return Math.round((0.25 + (h % 1000) / 1333) * env * 100) / 100
  })
}
