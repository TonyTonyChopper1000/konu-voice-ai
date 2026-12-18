// The radar at the top of Today. Every blip is a real row of the sample day:
// its angle is the time the call started, and how close it sits to the core is how far the call got.
import { DAY, LEADS, NOW, type Call } from '../data/day'
import { linesNow } from './live'

const START = 10
const END = 18
const GAP = 0.78
const A0 = -Math.PI / 2 + GAP / 2
const SPAN = Math.PI * 2 - GAP
export const angleAt = (hour: number) => A0 + ((hour - START) / (END - START)) * SPAN

/** Ring edges, as a share of the radius: called, picked up, still interested, visit booked, core. */
export const RINGS = [1, 0.8, 0.6, 0.38, 0.15]
export const BANDS = ['Called', 'Picked up', 'Interested', 'Visit']
const depth = (c: Call) => (c.result === 'none' ? 0 : ['no', 'stop'].includes(c.result) ? 1 : c.result === 'visit' ? 3 : 2)

const C = {
  ring: 'rgba(120, 190, 255, 0.16)',
  ringFirm: 'rgba(120, 190, 255, 0.32)',
  text: 'rgba(190, 222, 250, 0.62)',
  blue: '#3aa6ff',
  cyan: '#62e0ff',
  grey: '#6f8aa3',
  pink: '#ff2d6f',
  white: '#eaf6ff',
}

type Blip = { call: Call; a: number; r: number; kind: 'visit' | 'spoke' | 'missed'; born: number }
type Spark = { a: number; from: number; to: number; born: number; life: number; color: string }
export type Spot = { call: Call; x: number; y: number }

type Hooks = {
  counts: (n: number[]) => void
  clock: (hour: number | null) => void
  spot: (s: Spot | null) => void
  event: (c: Call) => void
}

const hash = (s: string) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7)

export const countsAt = (hour: number) => {
  const seen = DAY.filter((c) => c.at <= hour + 1e-6)
  return [seen.length, seen.filter((c) => c.result !== 'none').length, LEADS.filter((c) => c.at <= hour + 1e-6).length, seen.filter((c) => c.result === 'visit').length]
}

export function startRadar(canvas: HTMLCanvasElement, hooks: Hooks) {
  const ctx = canvas.getContext('2d')!
  let w = 0, h = 0, cx = 0, cy = 0, R = 0, dpr = 1
  let raf = 0
  let moving = true
  let play: { from: number; ms: number; to: number } | null = null
  let shown = NOW
  let hover: Blip | null = null
  let lastSpark = 0
  const sparks: Spark[] = []

  const blips: Blip[] = DAY.map((call) => {
    const d = depth(call)
    const inner = RINGS[d + 1], outer = RINGS[d]
    const j = (hash(call.id) % 1000) / 1000
    return { call, a: angleAt(call.at) + (j - 0.5) * 0.05, r: inner + (outer - inner) * (0.28 + j * 0.44), kind: d === 3 ? 'visit' : d === 0 ? 'missed' : 'spoke', born: -1e9 }
  })

  const size = () => {
    const box = canvas.getBoundingClientRect()
    dpr = Math.min(2, window.devicePixelRatio || 1)
    w = box.width; h = box.height
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
    cx = w / 2; cy = h / 2
    R = Math.max(40, Math.min(w, h) / 2 - 38)
    if (!moving) draw(performance.now())
  }
  const ro = new ResizeObserver(size)
  ro.observe(canvas)

  const xy = (a: number, r: number) => [cx + Math.cos(a) * r * R, cy + Math.sin(a) * r * R] as const

  function sweepAngle(t: number) {
    if (play) return angleAt(shown)
    return A0 + ((t / 5200) % 1) * Math.PI * 2
  }

  function draw(t: number) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const sweep = sweepAngle(t)

    // rings and the hour spokes
    ctx.lineWidth = 1
    RINGS.forEach((r, i) => {
      ctx.beginPath(); ctx.arc(cx, cy, r * R, 0, Math.PI * 2)
      ctx.strokeStyle = i === 0 ? C.ringFirm : C.ring
      ctx.setLineDash(i === 0 || i === 4 ? [] : [2, 5]); ctx.stroke()
    })
    ctx.setLineDash([])
    ctx.font = "600 11px 'Schibsted Grotesk Variable', system-ui, sans-serif"
    ctx.textBaseline = 'middle'
    for (let hr = START; hr <= END; hr++) {
      const a = angleAt(hr)
      const [x1, y1] = xy(a, RINGS[4]); const [x2, y2] = xy(a, 1.02)
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2)
      ctx.strokeStyle = hr % 2 === 0 ? 'rgba(120,190,255,0.1)' : 'rgba(120,190,255,0.05)'; ctx.stroke()
      if (hr % 2 === 0) {
        const [lx, ly] = xy(a, 1.11)
        ctx.fillStyle = C.text; ctx.textAlign = 'center'
        ctx.fillText(hr === 12 ? '12 pm' : `${hr % 12 || 12} ${hr < 12 ? 'am' : 'pm'}`, lx, ly)
      }
    }
    // band names, in the gap at the top
    ctx.textAlign = 'center'; ctx.font = "600 10px 'Schibsted Grotesk Variable', system-ui, sans-serif"
    BANDS.forEach((b, i) => {
      const r = (RINGS[i] + RINGS[i + 1]) / 2
      ctx.fillStyle = i === 3 ? 'rgba(255,140,175,0.95)' : C.text
      ctx.fillText(b.toUpperCase(), cx, cy - r * R)
    })

    // the sweep
    if (moving || play) {
      const trail = 1.1
      const g = ctx.createConicGradient(sweep - trail, cx, cy)
      const f = trail / (Math.PI * 2)
      g.addColorStop(0, 'rgba(58,166,255,0)')
      g.addColorStop(f * 0.85, 'rgba(58,166,255,0.13)')
      g.addColorStop(f, 'rgba(98,224,255,0.32)')
      g.addColorStop(Math.min(1, f + 0.001), 'rgba(58,166,255,0)')
      g.addColorStop(1, 'rgba(58,166,255,0)')
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill()
      const [ex, ey] = xy(sweep, 1)
      const lg = ctx.createLinearGradient(cx, cy, ex, ey)
      lg.addColorStop(0, 'rgba(98,224,255,0)'); lg.addColorStop(1, 'rgba(98,224,255,0.85)')
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ex, ey); ctx.strokeStyle = lg; ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = 1
    }

    // sparks: a call dropping in from the edge to where it ended
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]
      const p = (t - s.born) / s.life
      if (p >= 1) { sparks.splice(i, 1); continue }
      const e = 1 - (1 - p) ** 3
      const r1 = s.from + (s.to - s.from) * e
      const r0 = s.from + (s.to - s.from) * Math.max(0, e - 0.18)
      const [x0, y0] = xy(s.a, r0); const [x1, y1] = xy(s.a, r1)
      const lg = ctx.createLinearGradient(x0, y0, x1, y1)
      lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(1, s.color)
      ctx.globalAlpha = 1 - p * 0.6
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.strokeStyle = lg; ctx.lineWidth = 2; ctx.stroke()
      ctx.beginPath(); ctx.arc(x1, y1, 2, 0, Math.PI * 2); ctx.fillStyle = s.color; ctx.fill()
      ctx.globalAlpha = 1; ctx.lineWidth = 1
    }

    // the blips
    for (const b of blips) {
      if (b.call.at > shown + 1e-6) continue
      const [x, y] = xy(b.a, b.r)
      const since = ((sweep - b.a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)
      const lit = moving || play ? Math.exp(-since * 1.5) : 0.35
      const age = (t - b.born) / 520
      const pop = age < 1 ? 1 + Math.sin(age * Math.PI) * 0.9 : 1
      const color = b.kind === 'visit' ? C.pink : b.kind === 'spoke' ? C.blue : C.grey
      const base = b.kind === 'visit' ? 4.6 : b.kind === 'spoke' ? 3.6 : 2.8
      const rad = base * pop * (b === hover ? 1.5 : 1)
      if (b.kind !== 'missed' || lit > 0.3) {
        const glow = ctx.createRadialGradient(x, y, 0, x, y, rad * (3.2 + lit * 3))
        glow.addColorStop(0, b.kind === 'visit' ? `rgba(255,45,111,${0.35 + lit * 0.4})` : `rgba(58,166,255,${0.18 + lit * 0.45})`)
        glow.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, rad * (3.2 + lit * 3), 0, Math.PI * 2); ctx.fill()
      }
      ctx.globalAlpha = b.kind === 'missed' ? 0.45 + lit * 0.5 : 0.75 + lit * 0.25
      ctx.fillStyle = lit > 0.6 && b.kind !== 'visit' ? C.white : color
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill()
      ctx.globalAlpha = 1
      if (b.kind === 'visit') {
        const ring = moving ? (t / 1600 + (hash(b.call.id) % 10) / 10) % 1 : 0.4
        ctx.beginPath(); ctx.arc(x, y, rad + 3 + ring * 12, 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(255,45,111,${0.7 * (1 - ring)})`; ctx.stroke()
        ctx.font = "600 11.5px 'Schibsted Grotesk Variable', system-ui, sans-serif"
        ctx.textAlign = x < cx ? 'right' : 'left'
        ctx.fillStyle = '#ffd3e1'
        ctx.fillText(b.call.name, x + (x < cx ? -10 : 10), y)
      }
      if (b === hover) {
        ctx.beginPath(); ctx.arc(x, y, rad + 6, 0, Math.PI * 2); ctx.strokeStyle = C.white; ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = 1
      }
    }

    // the core, breathing with the voices on the line now
    const live = linesNow()
    const talking = live.filter((l) => l.state === 'talking').length
    const coreR = RINGS[4] * R
    if (moving) {
      for (let k = 0; k < 3; k++) {
        const p = ((t / 2400) + k / 3) % 1
        ctx.beginPath(); ctx.arc(cx, cy, coreR * (1 + p * 1.5), 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(98,224,255,${0.35 * (1 - p)})`; ctx.stroke()
      }
    }
    const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR)
    cg.addColorStop(0, 'rgba(98,224,255,0.55)'); cg.addColorStop(0.55, 'rgba(36,120,220,0.35)'); cg.addColorStop(1, 'rgba(10,40,80,0.9)')
    ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, Math.PI * 2); ctx.fillStyle = cg; ctx.fill()
    ctx.strokeStyle = 'rgba(140,220,255,0.6)'; ctx.stroke()
    // a little voice wave across the core
    ctx.beginPath()
    const span = coreR * 1.25
    for (let i = 0; i <= 48; i++) {
      const u = i / 48
      const env = Math.sin(u * Math.PI)
      const amp = (moving ? 0.25 + 0.15 * talking : 0.3) * coreR * 0.45
      const yv = Math.sin(u * 18 + t / 140) * Math.cos(u * 7 - t / 330) * amp * env
      const px = cx - span / 2 + u * span
      if (i === 0) ctx.moveTo(px, cy + yv); else ctx.lineTo(px, cy + yv)
    }
    ctx.strokeStyle = C.white; ctx.lineWidth = 1.6; ctx.stroke(); ctx.lineWidth = 1
    if (coreR > 34) {
      ctx.font = "600 10px 'Schibsted Grotesk Variable', system-ui, sans-serif"; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(220,240,255,0.85)'
      ctx.fillText('KONU AI', cx, cy - coreR * 0.52)
      ctx.fillText(`${talking} on call`, cx, cy + coreR * 0.55)
    }

    // the agents on the phone now, circling the core
    const busy = live.filter((l) => l.state === 'talking' || l.state === 'ringing')
    busy.forEach((l, i) => {
      const a = (moving ? t / 9000 : 0) * Math.PI * 2 + (i / Math.max(1, busy.length)) * Math.PI * 2 + 0.4
      const orbit = RINGS[4] * 1.18
      const [x, y] = xy(a, orbit)
      const ring = l.state === 'ringing'
      ctx.beginPath(); ctx.arc(x, y, ring ? 3.5 + Math.sin(t / 120) * 1.2 : 3.6, 0, Math.PI * 2)
      ctx.fillStyle = ring ? '#ffd166' : C.cyan; ctx.fill()
    })
  }

  function frame(t: number) {
    raf = 0
    if (play) {
      const p = Math.min(1, (t - play.from) / play.ms)
      const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2
      const next = START + (play.to - START) * (play.ms < 4000 ? e : p)
      for (const b of blips) {
        if (b.call.at > shown + 1e-6 && b.call.at <= next + 1e-6) {
          b.born = t
          sparks.push({ a: b.a, from: 1.06, to: b.r, born: t, life: 650, color: b.kind === 'visit' ? C.pink : b.kind === 'spoke' ? C.cyan : C.grey })
          hooks.event(b.call)
        }
      }
      if (next !== shown) { shown = next; hooks.counts(countsAt(shown)); hooks.clock(p < 1 && play.ms > 4000 ? shown : null) }
      if (p >= 1) { play = null; hooks.clock(null) }
    } else if (moving && t - lastSpark > 900) {
      // calls still coming in now: a faint line from the edge towards the core
      lastSpark = t
      sparks.push({ a: Math.random() * Math.PI * 2, from: 1.08, to: 0.42 + Math.random() * 0.4, born: t, life: 1500, color: 'rgba(98,224,255,0.7)' })
    }
    draw(t)
    if (moving || play) raf = requestAnimationFrame(frame)
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame) }

  function run(ms: number) {
    shown = START - 0.01
    blips.forEach((b) => { b.born = -1e9 })
    hooks.counts(countsAt(shown))
    play = { from: performance.now(), ms, to: NOW }
    kick()
  }

  return {
    begin(still: boolean) {
      size()
      if (still) { moving = false; shown = NOW; hooks.counts(countsAt(NOW)); draw(performance.now()) } else run(2600)
    },
    replay: () => run(17000),
    finish() {
      if (!play) return
      play = { ...play, ms: 1, from: performance.now() - 2 }
      kick()
    },
    motion(on: boolean) {
      moving = on
      if (on) kick()
      else if (!play) { cancelAnimationFrame(raf); raf = 0; draw(performance.now()) }
    },
    at(clientX: number, clientY: number): Spot | null {
      const box = canvas.getBoundingClientRect()
      const px = clientX - box.left, py = clientY - box.top
      let best: Blip | null = null, d = 14
      for (const b of blips) {
        if (b.call.at > shown + 1e-6) continue
        const [x, y] = xy(b.a, b.r)
        const dd = Math.hypot(x - px, y - py)
        if (dd < d) { d = dd; best = b }
      }
      hover = best
      if (!moving) draw(performance.now())
      if (!best) return null
      const [x, y] = xy(best.a, best.r)
      return { call: best.call, x, y }
    },
    end() { cancelAnimationFrame(raf); ro.disconnect() },
  }
}
