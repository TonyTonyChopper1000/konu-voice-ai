// Never more calls at once than the console allows (4), and outbound starts spread out.

export class Lines {
  private active = new Set<string>()
  constructor(readonly max: number) {}
  take(id: string): boolean {
    if (this.active.has(id)) return true
    if (this.active.size >= this.max) return false
    this.active.add(id)
    return true
  }
  free(id: string) { this.active.delete(id) }
  get count() { return this.active.size }
  /** The most that were ever busy at once (for the load test). */
  peak = 0
  note() { this.peak = Math.max(this.peak, this.active.size) }
}

/** At most `perMinute` starts in any minute, and at least `gapMs` between two. */
export class Throttle {
  private stamps: number[] = []
  constructor(readonly perMinute: number, readonly gapMs = 1000, private now = () => Date.now()) {}
  /** Milliseconds to wait before the next start is allowed. Records the start when it is 0. */
  take(): number {
    const t = this.now()
    this.stamps = this.stamps.filter((s) => t - s < 60_000)
    const last = this.stamps[this.stamps.length - 1]
    const gap = last !== undefined ? Math.max(0, this.gapMs - (t - last)) : 0
    const full = this.stamps.length >= this.perMinute ? 60_000 - (t - this.stamps[0]) : 0
    const wait = Math.max(gap, full)
    if (wait === 0) this.stamps.push(t)
    return wait
  }
}
