import { Pause, Play } from 'lucide-react'
import { useLines, type Live } from '../lib/live'
import { setPaused, usePaused } from '../lib/motion'
import { length } from '../lib/time'

const CORD = `M0 12${Array.from({ length: 240 }, (_, i) => {
  const x = (i + 1) * 2
  // repeats every 240 units, so sliding it by half its width has no seam
  const w = (2 * Math.PI * x) / 240
  const loud = 0.45 + 0.55 * Math.sin(w * 2 + 0.6) ** 2
  return `L${x} ${(12 + 8.5 * loud * Math.sin(w * 9) * Math.cos(w * 4 + 1)).toFixed(2)}`
}).join('')}`

/** A phone line that trembles while somebody talks on it. */
function Cord({ state }: { state: Live['state'] }) {
  const paused = usePaused()
  return (
    <span className="cord" data-state={state} data-paused={paused} aria-hidden="true">
      <svg viewBox="0 0 480 24" preserveAspectRatio="none"><path d={CORD} /></svg>
    </span>
  )
}

export function LiveLines() {
  const lines = useLines()
  return (
    <ol className="lines">
      {lines.map((l) => (
        <li key={l.line} data-state={l.state}>
          <span className="line-no" aria-label={`Line ${l.line}`}>{l.line}</span>
          {l.name
            ? <span className="line-who"><b>{l.name}</b><span>{l.state === 'ringing' ? `${l.agent} is calling` : `With ${l.agent}. ${l.about}.`}</span></span>
            : <span className="line-who"><span>{l.state === 'kept' ? 'Kept free for people who call back' : 'Next call starting'}</span></span>}
          <span className="line-time">{l.state === 'talking' ? length(l.seconds) : l.state === 'ringing' ? 'Ringing' : 'Free'}</span>
          <Cord state={l.state} />
        </li>
      ))}
    </ol>
  )
}

export function MotionButton() {
  const paused = usePaused()
  const Icon = paused ? Play : Pause
  return <button type="button" className="quiet" onClick={() => setPaused(!paused)}><Icon size={13} aria-hidden="true" />{paused ? 'Start motion' : 'Stop motion'}</button>
}
