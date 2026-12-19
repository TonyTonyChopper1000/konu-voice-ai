import { useEffect, useRef } from 'react'
import { CANVAS, motionLevel } from '../lib/motionPref'

export type Pulse = { current: number }

/**
 * Glowing voice ribbons for the sign-in panel, on a canvas. They breathe on their own, swell for a
 * moment with each key you press (`pulse`), surge while `busy`, and lean towards the pointer.
 * Both ends fade out. Slow and small in reduced motion, still when motion is off; paused when the tab is hidden.
 */
export function VoiceField({ pulse, busy }: { pulse: Pulse; busy: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const busyRef = useRef(busy)
  busyRef.current = busy
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const tune = () => CANVAS[motionLevel()]
    const still = tune().still
    let clock = 0, last = 0
    let raf = 0, w = 0, h = 0, dpr = 1, energy = 0.5, lean = 0.5, leanTo = 0.5
    const RIBBONS = [
      { a: 1.0, k: 1.4, speed: 1.0, c: 0.5, s: 0.3, col: '255,255,255', fill: 0.16, line: 0.95, width: 2 },
      { a: 0.75, k: 2.1, speed: -1.4, c: 0.44, s: 0.24, col: '255,200,220', fill: 0.14, line: 0.7, width: 1.4 },
      { a: 0.9, k: 1.1, speed: 0.7, c: 0.56, s: 0.34, col: '255,150,190', fill: 0.12, line: 0.45, width: 1.2 },
      { a: 0.5, k: 3.1, speed: 2.0, c: 0.5, s: 0.2, col: '255,255,255', fill: 0.08, line: 0.5, width: 1 },
      { a: 0.62, k: 1.7, speed: -0.6, c: 0.5, s: 0.28, col: '255,220,235', fill: 0.1, line: 0.3, width: 5 },
    ]
    const size = () => {
      const r = canvas.getBoundingClientRect()
      dpr = Math.min(2, devicePixelRatio || 1); w = r.width; h = r.height
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr)
      if (still) draw(0)
    }
    const point = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); leanTo = Math.min(0.75, Math.max(0.25, (e.clientX - r.left) / (r.width || 1))) }
    const draw = (now: number) => {
      const k = tune()
      clock += last ? Math.min(0.1, (now - last) / 1000) * (k.still ? 0 : k.speed) : 0
      last = now
      const t = clock + 2
      pulse.current *= 0.93
      lean += (leanTo - lean) * 0.04
      const talk = 0.42 + 0.42 * Math.abs(Math.sin(t * 1.1)) * Math.abs(Math.sin(t * 2.7))
      const want = (k.still ? 0.7 : Math.min(1.5, talk + pulse.current + (busyRef.current ? 0.6 + 0.3 * Math.sin(t * 9) : 0))) * k.amplitude
      energy += (want - energy) * 0.1
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.clearRect(0, 0, w, h)
      const mid = h / 2
      // a glow behind the centre that swells with the voice
      const g = ctx.createRadialGradient(w * lean, mid, 0, w * lean, mid, h * (0.45 + energy * 0.2))
      g.addColorStop(0, `rgba(255,190,215,${0.16 + energy * 0.12})`); g.addColorStop(1, 'rgba(255,190,215,0)')
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'
      const steps = Math.max(80, Math.round(w / 5))
      for (const r of RIBBONS) {
        const centre = r.c + (lean - 0.5) * 0.5 + Math.sin(t * 0.4 + r.k) * 0.06
        const amp = h * 0.42 * r.a * energy * (0.8 + 0.2 * Math.sin(t * 0.9 + r.k))
        const ys: number[] = []
        for (let j = 0; j <= steps; j++) {
          const u = j / steps, d = (u - centre) / r.s
          ys.push(Math.exp(-d * d) * amp * Math.sin(u * Math.PI * 2 * r.k - t * r.speed * 2.2 + r.k))
        }
        ctx.beginPath()
        ys.forEach((y, j) => { const x = (j / steps) * w; if (j) ctx.lineTo(x, mid - y); else ctx.moveTo(x, mid - y) })
        for (let j = steps; j >= 0; j--) ctx.lineTo((j / steps) * w, mid + ys[j] * 0.5)
        ctx.closePath()
        const f = ctx.createLinearGradient(0, mid - amp, 0, mid + amp)
        f.addColorStop(0, `rgba(${r.col},0)`); f.addColorStop(0.5, `rgba(${r.col},${r.fill})`); f.addColorStop(1, `rgba(${r.col},0)`)
        ctx.fillStyle = f; ctx.fill()
        ctx.beginPath()
        ys.forEach((y, j) => { const x = (j / steps) * w; if (j) ctx.lineTo(x, mid - y); else ctx.moveTo(x, mid - y) })
        ctx.lineCap = 'round'
        ctx.strokeStyle = `rgba(${r.col},${r.line * 0.25})`; ctx.lineWidth = r.width + 6; ctx.stroke()
        ctx.strokeStyle = `rgba(${r.col},${r.line})`; ctx.lineWidth = r.width; ctx.stroke()
      }
      // the bright core line
      const core = ctx.createLinearGradient(0, 0, w, 0)
      core.addColorStop(0, 'rgba(255,255,255,0)'); core.addColorStop(lean, `rgba(255,255,255,${0.5 + energy * 0.3})`); core.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.strokeStyle = core; ctx.lineWidth = 1.2
      ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(w, mid); ctx.stroke()
      // fade both ends
      ctx.globalCompositeOperation = 'destination-in'
      const fade = ctx.createLinearGradient(0, 0, w, 0)
      fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(0.16, '#000'); fade.addColorStop(0.84, '#000'); fade.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = fade; ctx.fillRect(0, 0, w, h)
      if (!still && !document.hidden) raf = requestAnimationFrame(draw)
    }
    const wake = () => { cancelAnimationFrame(raf); if (!still && !document.hidden) raf = requestAnimationFrame(draw) }
    size()
    const ro = new ResizeObserver(size); ro.observe(canvas)
    window.addEventListener('pointermove', point, { passive: true })
    document.addEventListener('visibilitychange', wake)
    wake()
    return () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('pointermove', point); document.removeEventListener('visibilitychange', wake) }
  }, [pulse])
  return <canvas ref={ref} className="si-field-canvas" aria-hidden="true" />
}
