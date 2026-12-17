import { Pause, Play } from 'lucide-react'
import { useMemo, type CSSProperties } from 'react'
import type { Conversation } from '../data/day'
import { seek, toggle, usePlayer } from '../lib/player'
import { length } from '../lib/time'

export function PlayButton({ call, big = false }: { call: Conversation; big?: boolean }) {
  const { playing } = usePlayer(call.id)
  const Icon = playing ? Pause : Play
  return (
    <button type="button" className="play" data-big={big} data-playing={playing} onClick={() => toggle(call.id)} aria-label={`${playing ? 'Pause' : 'Play'} the call with ${call.client}`}>
      <Icon size={big ? 26 : 18} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
    </button>
  )
}

/** Both sides of a call on one horizon: the agent above the line, the client below it. */
export function Wave({ call, tall = false }: { call: Conversation; tall?: boolean }) {
  const { time } = usePlayer(call.id)
  const { agent, client } = useMemo(() => {
    const n = call.loud.length
    const lanes = { agent: '', client: '' }
    call.loud.forEach((v, i) => {
      const at = ((i + 0.5) / n) * call.seconds
      const turn = call.turns.find((t) => at >= t.from - 0.1 && at <= t.to + 0.1)
      if (!turn) return
      const h = 6 + v * 0.42
      const x = ((i + 0.5) / n) * 600
      lanes[turn.who] += turn.who === 'agent' ? `M${x} 47V${(47 - h).toFixed(1)}` : `M${x} 53V${(53 + h).toFixed(1)}`
    })
    return lanes
  }, [call])
  const lanes = (
    <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">
      <path className="lane-agent" d={agent} /><path className="lane-client" d={client} />
    </svg>
  )
  return (
    <div className="wave" data-tall={tall} style={{ '--done': `${(time / call.seconds) * 100}%` } as CSSProperties}>
      <div className="wave-rest">{lanes}</div>
      <div className="wave-done">{lanes}</div>
      <input
        type="range" min={0} max={call.seconds} step={0.1} value={time}
        aria-label={`Place in the call with ${call.client}`} aria-valuetext={`${length(time)} of ${length(call.seconds)}`}
        onChange={(e) => seek(call.id, Number(e.target.value))}
      />
    </div>
  )
}
