import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { startWaves } from '../lib/voicewave'

export function Theatre() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const waves = useRef<ReturnType<typeof startWaves> | null>(null)
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setPlaying(!reduced.matches)
    reduced.addEventListener('change', change)
    const animation = startWaves(canvas.current!, s => {
      const turn = s % 9
      const who = turn < 5 ? 'agent' : 'client'
      const gap = (turn < 5 ? turn : turn - 5) < 0.5 ? 0.25 : 1
      const level = (0.45 + 0.3 * Math.abs(Math.sin(s * 2.3)) + 0.2 * Math.abs(Math.sin(s * 5.1 + 1))) * gap
      return { level, who }
    })
    waves.current = animation
    return () => {
      reduced.removeEventListener('change', change)
      animation.end()
      waves.current = null
    }
  }, [])

  useEffect(() => { waves.current?.motion(playing) }, [playing])

  return (
    <section className="hero rh vt vt-only" aria-labelledby="hero-title">
      <div className="vt-hero-text">
        <p className="rh-live"><i aria-hidden="true" />KONU AI Voice Agent</p>
        <h2 id="hero-title">Today’s conversations</h2>
      </div>
      <canvas ref={canvas} aria-hidden="true" />
      <button className="motion-toggle" aria-label={playing ? 'Pause animation' : 'Play animation'}
        onClick={() => setPlaying(value => !value)}>
        {playing ? <Pause size={16} /> : <Play size={16} />}
      </button>
    </section>
  )
}
