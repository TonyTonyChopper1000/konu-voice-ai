import { createOrb } from './orb'

// Voice ribbons on a canvas. The page tells it how loud the voice is and who is speaking;
// it does the drawing, easing between voices and levels so nothing jumps. Ribbons fade to
// nothing at both ends, glow where they cross, and a ring goes out each time the speaker changes.
// Drawing stops while the canvas is off screen or the tab is hidden.
export type Who = 'agent' | 'client' | null

type RGB = [number, number, number]
const PALETTE: Record<'agent' | 'client', RGB[]> = {
  agent: [[98, 224, 255], [47, 143, 240], [124, 108, 255], [60, 200, 255], [170, 240, 255]],
  client: [[255, 45, 111], [255, 122, 170], [178, 92, 255], [255, 160, 110], [255, 200, 220]],
}
const mix = (a: RGB, b: RGB, k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(',')

// each ribbon: speed, waves across the width, where its peak sits, how tall, phase, how wide its hump is
const RIBBONS = [
  { speed: 1.0, k: 1.6, c: 0.5, a: 1.0, off: 0, s: 0.2 },
  { speed: -1.3, k: 2.3, c: 0.42, a: 0.78, off: 1.7, s: 0.17 },
  { speed: 0.8, k: 1.9, c: 0.58, a: 0.86, off: 3.1, s: 0.19 },
  { speed: 1.7, k: 3.2, c: 0.5, a: 0.52, off: 4.4, s: 0.14 },
  { speed: -0.6, k: 1.2, c: 0.5, a: 0.4, off: 5.3, s: 0.26 },
]

export type Tune = { speed: number; amplitude: number; bursts: boolean }

export function startWaves(canvas: HTMLCanvasElement, read: (seconds: number) => { level: number; who: Who }, onWho?: (who: Who) => void, tune: () => Tune = () => ({ speed: 1, amplitude: 1, bursts: true })) {
  const ctx = canvas.getContext('2d')!
  let w = 0, h = 0, dpr = 1, raf = 0, moving = false, seen = true
  const orb = createOrb()
  let elapsed = 1, previous = 0, tilt = 0, targetTilt = 0
  let level = 0.15, tone = 0 // tone 0 = agent colours, 1 = client colours
  let lastWho: Who = null
  const rings: { r: number; life: number; c: string }[] = []
  const sparks: { x: number; y: number; vx: number; vy: number; life: number; c: string }[] = []

  const steer = (event: PointerEvent) => { targetTilt = event.offsetX / (w || 1) - 0.5 }
  const reset = () => { targetTilt = 0 }
  canvas.addEventListener('pointermove', steer)
  canvas.addEventListener('pointerleave', reset)

  const size = () => {
    const box = canvas.getBoundingClientRect()
    dpr = Math.min(2, window.devicePixelRatio || 1)
    w = box.width; h = box.height
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
    if (!moving || !seen) draw(elapsed)
  }
  const ro = new ResizeObserver(size)
  ro.observe(canvas)

  function ribbon(i: number, s: number, col: string) {
    const r = RIBBONS[i]
    const mid = h / 2
    const breathe = 0.72 + 0.28 * Math.sin(s * 0.9 + r.off)
    const amp = h * 0.48 * r.a * (0.1 + level * 0.9) * breathe
    const centre = r.c + Math.sin(s * 0.33 + r.off) * 0.1
    const steps = Math.max(90, Math.round(w / 5))
    const ys: number[] = []
    for (let j = 0; j <= steps; j++) {
      const u = j / steps
      const d = (u - centre) / (r.s * 1.35)
      const env = Math.exp(-d * d) * (0.85 + 0.15 * Math.sin(u * 9 + s * 2 + r.off))
      ys.push(amp * env * Math.sin(u * r.k * Math.PI * 2 - s * r.speed * 2.4 + r.off))
    }
    // a filled lens between the curve and its mirror
    ctx.beginPath()
    ys.forEach((y, j) => { const x = (j / steps) * w; if (j) ctx.lineTo(x, mid - y); else ctx.moveTo(x, mid - y) })
    for (let j = steps; j >= 0; j--) ctx.lineTo((j / steps) * w, mid + ys[j] * 0.55)
    ctx.closePath()
    const g = ctx.createLinearGradient(0, mid - amp, 0, mid + amp)
    g.addColorStop(0, `rgba(${col},0.05)`); g.addColorStop(0.5, `rgba(${col},${0.26 + level * 0.2})`); g.addColorStop(1, `rgba(${col},0.03)`)
    ctx.fillStyle = g; ctx.fill()
    // the edge: a wide soft stroke for glow, then a fine bright one
    ctx.beginPath()
    ys.forEach((y, j) => { const x = (j / steps) * w; if (j) ctx.lineTo(x, mid - y); else ctx.moveTo(x, mid - y) })
    ctx.strokeStyle = `rgba(${col},0.14)`; ctx.lineWidth = 7; ctx.stroke()
    ctx.strokeStyle = `rgba(${col},0.95)`; ctx.lineWidth = 1.3; ctx.stroke()
  }

  function draw(s: number) {
    const t = tune()
    const { level: raw, who } = read(s)
    const target = raw * t.amplitude
    level += (target - level) * 0.1
    if (who) tone += ((who === 'client' ? 1 : 0) - tone) * 0.05
    if (who && who !== lastWho) {
      if (lastWho && t.bursts) rings.push({ r: 0, life: 1, c: mix(PALETTE.agent[0], PALETTE.client[0], who === 'client' ? 1 : 0) })
      lastWho = who
      onWho?.(who)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, w, h)
    const mid = h / 2
    tilt += (targetTilt - tilt) * 0.08

    // a soft halo behind the centre that swells with the voice
    const halo = ctx.createRadialGradient(w / 2, mid, 0, w / 2, mid, Math.max(40, h * (0.5 + level * 0.25)))
    const hc = mix(PALETTE.agent[1], PALETTE.client[0], tone)
    halo.addColorStop(0, `rgba(${hc},${0.18 + level * 0.2})`); halo.addColorStop(1, `rgba(${hc},0)`)
    ctx.fillStyle = halo; ctx.fillRect(0, 0, w, h)

    orb(ctx, w, h, s, level, tilt)

    ctx.globalCompositeOperation = 'lighter'
    for (let i = RIBBONS.length - 1; i >= 0; i--) ribbon(i, s, mix(PALETTE.agent[i], PALETTE.client[i], tone))

    // the bright core line
    const core = ctx.createLinearGradient(0, 0, w, 0)
    const cc = mix(PALETTE.agent[4], PALETTE.client[4], tone)
    core.addColorStop(0, `rgba(${cc},0)`); core.addColorStop(0.5, `rgba(${cc},${0.55 + level * 0.4})`); core.addColorStop(1, `rgba(${cc},0)`)
    ctx.strokeStyle = core
    ctx.lineWidth = 6 + level * 6; ctx.globalAlpha = 0.18; ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke()
    ctx.lineWidth = 1.2; ctx.globalAlpha = 1; ctx.stroke()

    // a ring each time the speaker changes
    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i]
      ring.r += (h * 0.9 - ring.r) * 0.06; ring.life -= 0.022
      if (ring.life <= 0) { rings.splice(i, 1); continue }
      ctx.strokeStyle = `rgba(${ring.c},${ring.life * 0.6})`; ctx.lineWidth = 1.5 + ring.life * 2
      ctx.beginPath(); ctx.ellipse(w / 2, mid, ring.r * 1.6, ring.r * 0.6, 0, 0, Math.PI * 2); ctx.stroke()
    }

    // sparks thrown off when the voice is loud, drifting outwards
    if (moving && t.bursts && level > 0.3 && Math.random() < level * 0.7) {
      const dir = Math.random() < 0.5 ? -1 : 1
      sparks.push({ x: w / 2 + dir * Math.random() * w * 0.08, y: mid + (Math.random() - 0.5) * h * 0.3 * level, vx: dir * (0.6 + Math.random() * 1.8), vy: (Math.random() - 0.5) * 0.8, life: 1, c: mix(PALETTE.agent[0], PALETTE.client[0], tone) })
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i]
      p.x += p.vx; p.y += p.vy; p.vx *= 0.995; p.life -= 0.01
      if (p.life <= 0) { sparks.splice(i, 1); continue }
      ctx.fillStyle = `rgba(${p.c},${p.life * 0.9})`
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.8 * p.life + 0.4, 0, Math.PI * 2); ctx.fill()
    }

    // fade both ends to nothing, so the ribbons never stop at a hard edge
    ctx.globalCompositeOperation = 'destination-in'
    const fade = ctx.createLinearGradient(0, 0, w, 0)
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(0.14, 'rgba(0,0,0,1)'); fade.addColorStop(0.86, 'rgba(0,0,0,1)'); fade.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = fade; ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'source-over'
    canvas.closest('section')?.style.setProperty('--lvl', level.toFixed(3))
  }

  const frame = (now: number) => {
    elapsed += Math.min(0.1, (now - previous) / 1000) * tune().speed
    previous = now
    draw(elapsed)
    raf = requestAnimationFrame(frame)
  }
  const run = () => {
    cancelAnimationFrame(raf)
    if (moving && seen && !document.hidden) { previous = performance.now(); raf = requestAnimationFrame(frame) }
  }
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; run() })
  io.observe(canvas)
  document.addEventListener('visibilitychange', run)
  size()
  return {
    motion(on: boolean) {
      if (moving === on) return
      moving = on
      run()
    },
    end() {
      cancelAnimationFrame(raf)
      ro.disconnect(); io.disconnect()
      document.removeEventListener('visibilitychange', run)
      canvas.removeEventListener('pointermove', steer)
      canvas.removeEventListener('pointerleave', reset)
    },
  }
}
