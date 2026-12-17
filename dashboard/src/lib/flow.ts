// The hero: everybody who was called today, flowing from "called" to "visit booked".
// The stream is as thick as the number of people still in it. Names ride on it, and leave at the step where they really left.
import { ANSWERED, count, DAY, LEADS, NOW, type Call } from '../data/day'

export const STEPS = [DAY.length, ANSWERED.length, LEADS.length, count('visit')]
export type Spot = { call: Call; x: number; y: number }
type Hooks = { counts: (n: number[]) => void; clock: (at: number | null) => void; ready: (done: boolean) => void; spot: (s: Spot | null) => void }

const FAINT = '#d3e8f8', LIGHT = '#8fc6f2', BLUE = '#2f8fdc', PINK = '#f4004d', INK = '#0b2030', SOFT = '#526979', GREY = '#bccbd6'
const FONT = "600 13px 'Schibsted Grotesk Variable', system-ui, sans-serif"
const PILL = 25
const POUR = 2.3 // seconds for the stream to cross the page when it opens
const RIDE = 10 // seconds for one person to cross it
const REPLAY = 15 // seconds for the whole day
const LANES = [-0.5, 0.42, -0.06, 0.78, -0.82, 0.2]

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t) }
/** The step somebody stops at: 1 nobody picked up, 2 no more calls, 3 still deciding, 4 a visit. */
const leaves = (c: Call) => (c.result === 'visit' ? 4 : LEADS.includes(c) ? 3 : c.result === 'none' ? 1 : 2)

type Rider = { call: Call; out: number; lane: number; u: number; step: number; fall: number; from: number; label: string; wide: number; x: number; y: number; near: number }
type Ring = { u: number; age: number }

export function startFlow(list: HTMLElement, canvas: HTMLCanvasElement, hooks: Hooks) {
  const g = canvas.getContext('2d')!
  let W = 0, H = 0, L = 0, down = false, mid = 0, thick = 0, gates = [0, 1, 2, 3, 4]
  let t = 0, last = 0, frame = 0, next = 0, wait = 0.2, lane = 0, speed = 1
  let mode: 'pour' | 'flow' | 'replay' = 'pour'
  let poured = 0, day = 0, moving = true, seen = true, dead = false
  let riders: Rider[] = []
  let rings: Ring[] = []
  let shown = [0, 0, 0, 0]
  let size = STEPS.map((n) => n / STEPS[0])
  const mouse = { x: -999, y: -999, on: 0, inside: false }
  let spot: Rider | null = null

  const measure = () => {
    const box = list.getBoundingClientRect()
    const steps = [...list.querySelectorAll('.f-band')].map((band) => ({ li: band.parentElement!.getBoundingClientRect(), band: band.getBoundingClientRect() }))
    W = box.width; H = box.height
    down = steps[1].li.top > steps[0].li.top + 5
    const b = steps[0].band, was = L
    if (down) {
      mid = b.left - box.left + b.width / 2; thick = b.width; L = H
      gates = [...steps.map((s) => s.li.top - box.top), H]
    } else {
      mid = b.top - box.top + b.height / 2; thick = b.height; L = W
      gates = [...steps.map((s) => s.li.left - box.left), W]
    }
    if (was && was !== L) for (const p of [...riders, ...rings]) p.u *= L / was // the page changed width: keep everybody at their step
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.font = FONT
  }

  const stepAt = (u: number) => (u < gates[1] ? 0 : u < gates[2] ? 1 : u < gates[3] ? 2 : 3)
  /** Half the thickness of the stream at a place along it. */
  const half = (u: number) => {
    const i = stepAt(u)
    const f = (u - gates[i]) / (gates[i + 1] - gates[i])
    const a = size[i], b = size[Math.min(3, i + 1)]
    let h = ((a + (b - a) * smooth((f - 0.36) / 0.64)) * thick) / 2
    if (mode === 'pour') h *= Math.sqrt(1 - (1 - clamp((poured * (L + 170) - u) / 170)) ** 2.4)
    return h
  }
  const ripple = (u: number, side: number) => {
    const calm = clamp(half(u) / 26)
    const pu = down ? mouse.y : mouse.x
    const swell = mouse.on * 13 * Math.exp(-(((u - pu) / 85) ** 2))
    return calm * (3.4 * Math.sin(u * 0.011 - t * 1.5 + side) + 2.2 * Math.sin(u * 0.023 - t * 2.4 + side * 2.1)) + swell * calm
  }
  const put = (u: number, v: number): [number, number] => (down ? [mid + v, u] : [u, mid + v])

  const stream = () => {
    const end = mode === 'pour' ? Math.min(L, poured * (L + 170)) : L
    if (end < 2) return
    const top: [number, number][] = [], low: [number, number][] = []
    for (let u = 0; ; u += end - u < 30 ? 1.5 : 7) {
      const at = Math.min(u, end), h = half(at)
      top.push(put(at, -h - ripple(at, 0))); low.push(put(at, h + ripple(at, 1.7)))
      if (at >= end) break
    }
    g.save()
    g.beginPath()
    top.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    low.reverse().forEach(([x, y]) => g.lineTo(x, y))
    g.closePath()
    const paint = down ? g.createLinearGradient(0, 0, 0, L) : g.createLinearGradient(0, 0, L, 0)
    const within = (i: number, f: number) => (gates[i] + (gates[i + 1] - gates[i]) * f) / L
    paint.addColorStop(0, FAINT); paint.addColorStop(within(0, 0.5), FAINT)
    paint.addColorStop(within(1, 0.08), LIGHT); paint.addColorStop(within(1, 0.5), LIGHT)
    paint.addColorStop(within(2, 0.08), BLUE); paint.addColorStop(within(3, 0), BLUE)
    paint.addColorStop(within(3, 0), PINK); paint.addColorStop(1, PINK)
    g.fillStyle = paint
    g.fill()
    g.clip()
    // currents inside the stream
    for (let k = 0; k < 5; k++) {
      g.beginPath()
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0, n = Math.ceil(end / 12); i <= n; i++) {
          const u = pass ? end - i * 12 : i * 12
          const v = -0.8 + k * 0.4 + 0.2 * Math.sin(u * 0.0052 - t * (0.5 + k * 0.09) + k * 1.9) + (pass ? 0.16 + 0.1 * Math.sin(u * 0.008 - t * 0.8 + k) : 0)
          const [x, y] = put(u, v * half(clamp(u, 0, L)))
          if (i || pass) g.lineTo(x, y); else g.moveTo(x, y)
        }
      }
      g.fillStyle = k % 2 ? 'rgba(13,98,166,0.07)' : 'rgba(255,255,255,0.2)'
      g.fill()
    }
    g.lineWidth = 1
    for (let k = 0; k < 13; k++) {
      g.beginPath()
      for (let u = 0, stop = k % 5 === 1 ? end : Math.min(end, gates[3]); u <= stop; u += 10) {
        const v = -0.92 + k * 0.153 + 0.09 * Math.sin(u * 0.0075 - t * (0.9 + (k % 4) * 0.16) + k * 1.31)
        const [x, y] = put(u, v * half(u))
        if (u) g.lineTo(x, y); else g.moveTo(x, y)
      }
      g.strokeStyle = `rgba(255,255,255,${0.26 + 0.2 * Math.sin(k * 2.2) ** 2})`
      g.stroke()
    }
    g.restore()
  }

  const join = (call: Call) => {
    const out = leaves(call)
    const r: Rider = { call, out, lane: LANES[lane++ % LANES.length], u: -10, step: -1, fall: 0, from: 0, label: call.name, wide: 0, x: 0, y: 0, near: 0 }
    r.wide = g.measureText(r.label).width + 22
    r.u = down ? 0 : -r.wide / 2
    riders.push(r)
    return r
  }

  const move = (r: Rider, dt: number) => {
    const pace = (L / (mode === 'replay' ? 5.4 : RIDE)) * speed
    if (!r.fall) {
      r.u += pace * dt
      const s = stepAt(r.u)
      if (s > r.step && r.u >= 0) {
        r.step = s
        if (mode === 'replay') { shown[s]++; hooks.counts(shown) }
        if (s === 3) {
          if (down || L > 1000) r.label = `${r.call.name}, ${r.call.visit![0].slice(0, 3)} ${r.call.visit![1]}`
          r.wide = g.measureText(r.label).width + 22
          rings.push({ u: gates[3], age: 0 })
        }
      }
      const room = Math.max(0, half(clamp(r.u, 0, L)) - PILL / 2 - 4)
      const across = r.lane * (down ? Math.max(0, room - 14) : room)
      ;[r.x, r.y] = put(r.u, across)
      if (r.out < 4 && r.u > gates[r.out] - (down ? 14 : r.wide / 2 + 6)) { r.fall = 1e-4; r.from = across }
    } else {
      r.fall += (dt * speed) / 1.25
      r.u += pace * dt * 0.3 * (1 - clamp(r.fall))
      const to = down ? thick / 2 + 26 : thick / 2 + 6
      ;[r.x, r.y] = put(r.u, r.from + (to - r.from) * clamp(r.fall) ** 1.9)
    }
    r.near += ((r === spot ? 1 : 0) - r.near) * Math.min(1, dt * 12)
  }

  const draw = (r: Rider) => {
    const fade = r.fall ? 1 - smooth((r.fall - 0.5) / 0.5) : Math.min(1, down ? r.u / 24 : 1)
    if (fade <= 0) return
    const s = 1 + r.near * 0.12
    const booked = r.step === 3
    g.save()
    g.globalAlpha = fade
    g.translate(clamp(r.x, down ? r.wide / 2 + 2 : -999, down ? W - r.wide / 2 - 4 : 9999), r.y)
    g.scale(s, s)
    g.beginPath()
    g.roundRect(-r.wide / 2, -PILL / 2, r.wide, PILL, PILL / 2)
    g.fillStyle = '#fff'
    g.shadowColor = 'rgba(11,32,48,0.16)'; g.shadowBlur = 8; g.shadowOffsetY = 2
    g.fill()
    g.shadowColor = 'transparent'
    if (booked || r.fall) {
      g.lineWidth = booked ? 2 : 1.25
      g.strokeStyle = booked ? PINK : r.out === 3 ? BLUE : GREY
      g.stroke()
    }
    g.fillStyle = r.fall && r.out < 3 ? SOFT : INK
    g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillText(r.label, 0, 1)
    g.restore()
  }

  const paint = () => {
    g.clearRect(0, 0, W, H)
    stream()
    for (const o of rings) {
      const [x, y] = put(o.u, 0)
      for (const lag of [0, 0.22]) {
        const p = clamp((o.age - lag) / 1.1)
        if (p <= 0 || p >= 1) continue
        g.beginPath(); g.arc(x, y, 12 + 62 * (1 - (1 - p) ** 3), 0, 7)
        g.strokeStyle = PINK; g.globalAlpha = 0.55 * (1 - p); g.lineWidth = 2.5 * (1 - p) + 0.5; g.stroke(); g.globalAlpha = 1
      }
    }
    for (const r of riders) if (r !== spot) draw(r)
    if (spot) draw(spot)
  }

  const under = (x: number, y: number) => riders.findLast((r) => (!r.fall || r.fall < 0.5) && Math.abs(x - r.x) < r.wide / 2 + 6 && Math.abs(y - r.y) < PILL / 2 + 6) ?? null

  const step = (dt: number) => {
    t += dt
    if (mode === 'pour') {
      poured = Math.min(1, poured + dt / POUR)
      const front = poured * (L + 170)
      const n = STEPS.map((total, i) => Math.round(total * (1 - (1 - clamp((front - gates[i] - 20) / (L * 0.3))) ** 3)))
      if (poured === 1) { mode = 'flow'; n.splice(0, 4, ...STEPS); hooks.ready(true) }
      if (n.some((x, i) => x !== shown[i])) { shown = n; hooks.counts(shown) }
      if (poured > 0.35) wait -= dt
    } else wait -= dt * speed
    if (mode === 'replay') {
      day += (dt * speed) / REPLAY
      const now = 10 + day * (NOW - 10)
      hooks.clock(Math.min(NOW, now))
      if (next < DAY.length && DAY[next].at <= now && wait <= 0) { join(DAY[next++]); wait = 0.3 }
      size = size.map((s, i) => s + (Math.max(shown[i] / STEPS[0], 0.035) - s) * Math.min(1, dt * 3.5))
      if (next >= DAY.length && riders.length === 0) { mode = 'flow'; next = 0; wait = 0.4; shown = [...STEPS]; hooks.counts(shown); hooks.clock(null); hooks.ready(true) }
    } else {
      size = size.map((s, i) => s + (STEPS[i] / STEPS[0] - s) * Math.min(1, dt * 3))
      if (wait <= 0) { join(DAY[next++ % DAY.length]); wait = RIDE / 10.5 }
    }
    for (const r of riders) move(r, dt)
    riders = riders.filter((r) => r.fall < 1 && r.u < L + r.wide / 2 + 4)
    rings.forEach((o) => { o.age += dt }); rings = rings.filter((o) => o.age < 1.4)
  }

  const look = () => {
    const found = mouse.inside ? under(mouse.x, mouse.y) : null
    if (found !== spot || found) { spot = found; hooks.spot(found && { call: found.call, x: found.x, y: found.y }) }
    canvas.style.cursor = found ? 'pointer' : ''
  }

  const loop = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now
    const flat = mouse.inside && Math.abs((down ? mouse.x : mouse.y) - mid) < thick / 2 + 10
    mouse.on += ((flat ? 1 : 0) - mouse.on) * Math.min(1, dt * 7)
    speed += ((spot ? 0 : flat && mode === 'flow' ? 0.5 : 1) - speed) * Math.min(1, dt * 9)
    step(dt); look(); paint()
    frame = requestAnimationFrame(loop)
  }
  const run = () => {
    cancelAnimationFrame(frame)
    if (dead) return
    if (moving && seen && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(loop) } else paint()
  }

  const onMove = (e: PointerEvent) => {
    const b = canvas.getBoundingClientRect()
    mouse.x = e.clientX - b.left; mouse.y = e.clientY - b.top; mouse.inside = e.pointerType === 'mouse'
    if (!moving) { look(); paint() }
  }
  const onLeave = () => { mouse.inside = false; if (!moving) { look(); paint() } }
  canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerleave', onLeave)
  document.addEventListener('visibilitychange', run)
  const resized = new ResizeObserver(() => { measure(); if (!moving) settle(); paint() })
  const eye = new IntersectionObserver(([e]) => { seen = e.isIntersecting; run() })
  /** Skips the opening: a full stream with people already on it. */
  const settle = () => {
    mode = 'flow'; poured = 1; shown = [...STEPS]; size = STEPS.map((n) => n / STEPS[0]); hooks.counts(shown); hooks.clock(null); hooks.ready(true)
    riders = []; rings = []; next = 0; wait = 0; speed = 1
    for (let i = 0; i < RIDE * 24; i++) step(0.05)
    rings = []
  }

  measure()
  return {
    begin(still: boolean) {
      if (dead) return
      measure(); moving = !still
      if (still) settle(); else hooks.counts(shown)
      resized.observe(list); eye.observe(list); run()
    },
    motion(on: boolean) {
      if (on === moving) return
      moving = on
      if (!on && mode !== 'flow') settle()
      run()
    },
    replay() { mode = 'replay'; riders = []; rings = []; next = 0; day = 0; wait = 0; shown = [0, 0, 0, 0]; hooks.counts(shown); hooks.ready(false); spot = null; hooks.spot(null) },
    finish() { settle(); if (!moving) paint() },
    at(x: number, y: number) { const b = canvas.getBoundingClientRect(); return under(x - b.left, y - b.top)?.call },
    end() {
      dead = true; cancelAnimationFrame(frame); resized.disconnect(); eye.disconnect()
      document.removeEventListener('visibilitychange', run)
      canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerleave', onLeave)
    },
  }
}
