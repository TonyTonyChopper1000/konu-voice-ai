import { useEffect, useRef } from 'react'
import { startWaves } from '../lib/voicewave'

const LINKS = [
  { name: 'Zoho CRM', does: 'Leads and status' },
  { name: 'WhatsApp', does: 'Brochures and reminders' },
  { name: 'Sarvam', does: 'Telugu and Hindi voices' },
  { name: 'n8n', does: 'Call workflow' },
  { name: 'Supabase', does: 'Calls and live data' },
]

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
    w.begin(false)
    return () => w.end()
  }, [])

  return (
    <section className="hero rh vt vt-only" aria-labelledby="hero-title">
      <div className="vt-hero-text">
        <p className="rh-live"><i aria-hidden="true" />KONU AI Voice Agent</p>
        <h2 id="hero-title">Calls every lead, in their language</h2>
      </div>
      <canvas ref={canvas} aria-hidden="true" />
      <ul className="vt-links" aria-label="Connected to">
        {LINKS.map((l, i) => (
          <li key={l.name} style={{ animationDelay: `${i * 0.6}s` }}><b>{l.name}</b><small>{l.does}</small></li>
        ))}
      </ul>
    </section>
  )
}
