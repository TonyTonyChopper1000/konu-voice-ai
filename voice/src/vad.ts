// Who is talking: an energy detector with an adaptive noise floor, fed 20 ms frames.
// It decides when the caller starts speaking (for barge-in) and when they have finished (end of turn).
import { rms } from './audio.ts'

export type VadEvent = 'speech_start' | 'speech_end' | null

export type VadOptions = {
  frameMs?: number
  startMs?: number       // this much voiced audio in a row starts speech
  endMs?: number         // this much quiet after speech ends the turn
  minSpeechMs?: number   // shorter bursts (a cough, a click) are ignored
  ratio?: number         // how far above the noise floor counts as voice
  minLevel?: number      // and never below this level
}

export class Vad {
  private floor = 200
  private voiced = 0
  private quiet = 0
  private speechMs = 0
  speaking = false
  readonly o: Required<VadOptions>

  constructor(o: VadOptions = {}) {
    this.o = { frameMs: 20, startMs: 120, endMs: 700, minSpeechMs: 240, ratio: 3, minLevel: 500, ...o }
  }

  /** Feeds one frame. Returns speech_start once voice is sure, speech_end once the caller has stopped. */
  push(frame: Int16Array): VadEvent {
    const level = rms(frame)
    const isVoice = level > Math.max(this.o.minLevel, this.floor * this.o.ratio)
    // the floor follows the background slowly, and only while nobody speaks
    if (!isVoice) this.floor = this.floor * 0.95 + Math.max(50, level) * 0.05
    if (isVoice) { this.voiced += this.o.frameMs; this.quiet = 0 } else { this.quiet += this.o.frameMs; this.voiced = Math.max(0, this.voiced - this.o.frameMs) }
    if (this.speaking) this.speechMs += this.o.frameMs
    if (!this.speaking && this.voiced >= this.o.startMs) { this.speaking = true; this.speechMs = this.voiced; return 'speech_start' }
    if (this.speaking && this.quiet >= this.o.endMs) {
      this.speaking = false
      const long = this.speechMs - this.quiet >= this.o.minSpeechMs
      this.speechMs = 0; this.voiced = 0
      return long ? 'speech_end' : null
    }
    return null
  }

  reset() { this.voiced = 0; this.quiet = 0; this.speechMs = 0; this.speaking = false }
}

/** Barge-in sensitivity from the agent's "interruption" setting (0 = never, 1 = at the first syllable). */
export function bargeInMs(interruption: number): number {
  if (!(interruption > 0)) return Infinity
  return Math.round(120 + (1 - Math.min(1, interruption)) * 480)
}
