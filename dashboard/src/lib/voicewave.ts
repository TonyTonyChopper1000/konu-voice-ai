import { createOrb } from './orb'

// Siri-like voice waves on a canvas. The page tells it how loud the voice is and who is speaking;
// it does the drawing, easing between voices and levels so nothing jumps.
type Who = 'agent' | 'client' | null

const PALETTE: Record<'agent' | 'client', [number, number, number][]> = {
  agent: [[98, 224, 255], [47, 143, 220], [124, 108, 255], [60, 200, 255]],
  client: [[255, 45, 111], [255, 122, 170], [178, 92, 255], [255, 160, 110]],
}
const mix = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x + (b[i] - x) * k))

export function startWaves(canvas: HTMLCanvasElement, read: (seconds: number) => { level: number; who: Who }) {
  const ctx = canvas.getContext('2d')!
  let w = 0, h = 0, dpr = 1, raf = 0, moving = false
  const orb = createOrb()
  let elapsed = 1, previous = 0, tilt = 0, targetTilt = 0
  const steer = (event: PointerEvent) => {
    targetTilt = event.offsetX / (w || 1) - 0.5
  }
  const reset = () => { targetTilt = 0 }
  canvas.addEventListener('pointermove', steer)
  canvas.addEventListener('pointerleave', reset)
  let level = 0.15, tone = 0 // tone 0 = agent colours, 1 = client colours
  const sparks: { x: number; y: number; vx: number; vy: number; life: number; c: number[] }[] = []

  const size = () => {
    const box = canvas.getBoundingClientRect()
    dpr = Math.min(2, window.devicePixelRatio || 1)
    w = box.width; h = box.height
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
    if (!moving) draw(elapsed)
  }
  const ro = new ResizeObserver(size)
  ro.observe(canvas)

  // each curve: how fast it moves, how many bumps, where its peak sits, how tall
  const CURVES = [
    { speed: 1.0, k: 2.2, c: 0.5, a: 1.0, off: 0 },
    { speed: 1.35, k: 3.1, c: 0.36, a: 0.75, off: 1.7 },
    { speed: 0.8, k: 2.7, c: 0.64, a: 0.8, off: 3.1 },
    { speed: 1.6, k: 4.0, c: 0.5, a: 0.5, off: 4.4 },
  ]

  function draw(s: number) {
    const { level: target, who } = read(s)
    level += (target - level) * 0.12
    if (who) tone += ((who === 'client' ? 1 : 0) - tone) * 0.06
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const mid = h / 2
    tilt += (targetTilt - tilt) * 0.08
    orb(ctx, w, h, s, level, tilt)

    // the quiet line
    const line = ctx.createLinearGradient(0, 0, w, 0)
    line.addColorStop(0, 'rgba(120,190,255,0)'); line.addColorStop(0.5, 'rgba(160,215,255,0.45)'); line.addColorStop(1, 'rgba(120,190,255,0)')
    ctx.strokeStyle = line; ctx.lineWidth = 1
    ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke()

    ctx.globalCompositeOperation = 'lighter'
    CURVES.forEach((cv, i) => {
      const col = mix(PALETTE.agent[i], PALETTE.client[i], tone)
      const breathe = 0.75 + 0.25 * Math.sin(s * 0.9 + cv.off)
      const amp = (h * 0.42) * cv.a * (0.08 + level * 0.92) * breathe
      const centre = cv.c + Math.sin(s * 0.35 + cv.off) * 0.12
      const steps = Math.max(80, Math.round(w / 4))
      const path = (sign: number) => {
        for (let j = 0; j <= steps; j++) {
          const u = j / steps
          const d = (u - centre) * 3.2
          const env = 1 / (1 + d * d * d * d)
          const y = mid + sign * amp * env * Math.abs(Math.sin(u * cv.k * Math.PI * 2 - s * cv.speed * 3 + cv.off))
          if (j === 0) ctx.moveTo(u * w, y); else ctx.lineTo(u * w, y)
        }
      }
      ctx.beginPath(); path(-1); for (let j = steps; j >= 0; j--) { const u = j / steps; const d = (u - centre) * 3.2; const env = 1 / (1 + d * d * d * d); ctx.lineTo(u * w, mid + amp * env * Math.abs(Math.sin(u * cv.k * Math.PI * 2 - s * cv.speed * 3 + cv.off))) }
      ctx.closePath()
      const g = ctx.createLinearGradient(0, mid - amp, 0, mid + amp)
      g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(0.5, `rgba(${col},0.55)`); g.addColorStop(1, `rgba(${col},0)`)
      ctx.fillStyle = g; ctx.fill()
      ctx.beginPath(); path(-1)
      ctx.strokeStyle = `rgba(${col},0.9)`; ctx.lineWidth = 1.4; ctx.stroke()
      ctx.beginPath(); path(1)
      ctx.strokeStyle = `rgba(${col},0.5)`; ctx.lineWidth = 1; ctx.stroke()
    })

    // sparks thrown off when the voice is loud
    if (moving && level > 0.35 && Math.random() < level * 0.6) {
      const x = w * (0.3 + Math.random() * 0.4)
      sparks.push({ x, y: mid, vx: (Math.random() - 0.5) * 1.2, vy: (Math.random() - 0.5) * 2.6 * level, life: 1, c: mix(PALETTE.agent[0], PALETTE.client[0], tone) })
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i]
      p.x += p.vx; p.y += p.vy; p.vy *= 0.985; p.life -= 0.012
      if (p.life <= 0) { sparks.splice(i, 1); continue }
      ctx.fillStyle = `rgba(${p.c},${p.life * 0.9})`
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 * p.life + 0.4, 0, Math.PI * 2); ctx.fill()
    }
    ctx.globalCompositeOperation = 'source-over'
    canvas.closest('section')?.style.setProperty('--lvl', level.toFixed(3))
  }

  const frame = (now: number) => {
    elapsed += Math.min(0.1, (now - previous) / 1000)
    previous = now
    draw(elapsed)
    raf = requestAnimationFrame(frame)
  }
  size()
  return {
    motion(on: boolean) {
      if (moving === on) return
      moving = on
      if (on) {
        previous = performance.now()
        raf = requestAnimationFrame(frame)
      } else cancelAnimationFrame(raf)
    },
    end() {
      cancelAnimationFrame(raf)
      ro.disconnect()
      canvas.removeEventListener('pointermove', steer)
      canvas.removeEventListener('pointerleave', reset)
    },
  }
}
