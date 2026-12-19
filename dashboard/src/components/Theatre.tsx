import { useEffect, useRef } from 'react'
import { startWaves } from '../lib/voicewave'

/** Hero: just the voice waves, moving on their own. The AI (blue) and the client (pink) take turns. */
export function Theatre() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const t0 = performance.now()
    const w = startWaves(canvas.current!, () => {
      const s = (performance.now() - t0) / 1000
      const turn = s % 9 // 5 s AI, 4 s client
      const who = turn < 5 ? 'agent' : 'client'
      const gap = turn % (who === 'agent' ? 5 : 4) < 0.5 ? 0.25 : 1 // brief breath between turns
      const level = (0.45 + 0.3 * Math.abs(Math.sin(s * 2.3)) + 0.2 * Math.abs(Math.sin(s * 5.1 + 1))) * gap
      return { level: Math.min(1, level), who }
    })
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => w.motion(!reduced.matches)
    w.begin(reduced.matches)
    reduced.addEventListener('change', change)
    return () => { reduced.removeEventListener('change', change); w.end() }
  }, [])

  return (
    <section className="hero rh vt vt-only" aria-labelledby="hero-title">
      <div className="vt-hero-text">
        <p className="rh-live"><i aria-hidden="true" />KONU AI Voice Agent</p>
        <h2 id="hero-title">Today’s conversations</h2>
      </div>
      <div className="orb" aria-hidden="true" onPointerMove={e => {
        const box = e.currentTarget.getBoundingClientRect()
        e.currentTarget.style.setProperty('--spin', ((e.clientX - box.left) / box.width - .5) * 80 + 'deg')
      }} onPointerLeave={e => e.currentTarget.style.removeProperty('--spin')}>
        <div>{Array.from({length: 16}, (_, i) => <i key={i} style={{transform: `rotateY(${i * 11.25}deg)`}} />)}</div>
      </div>
      <canvas ref={canvas} aria-hidden="true" />
    </section>
  )
}
