import { useLines, type Live } from '../lib/live'
import { usePaused } from '../lib/motion'
import { length } from '../lib/time'

/** A phone line that trembles while somebody talks on it. Plain CSS, so it costs nothing while the page works. */
export function Cord({ state }: { state: Live['state'] }) {
  const paused = usePaused()
  return (
    <span className="cord" data-state={state} data-paused={paused} aria-hidden="true">
      <svg viewBox="0 0 480 24" preserveAspectRatio="none"><path d={CORD} /></svg>
    </span>
  )
}
const CORD = `M0 12${Array.from({ length: 240 }, (_, i) => {
  const x = (i + 1) * 2
  // repeats every 240 units, so sliding it by half its width has no seam
  const w = (2 * Math.PI * x) / 240
  const loud = 0.45 + 0.55 * Math.sin(w * 2 + 0.6) ** 2
  return `L${x} ${(12 + 8.5 * loud * Math.sin(w * 9) * Math.cos(w * 4 + 1)).toFixed(2)}`
}).join('')}`

export function LiveLines({ brief = false }: { brief?: boolean }) {
  const lines = useLines()
  return (
    <ol className="lines" data-brief={brief}>
      {lines.map((l) => (
        <li key={l.line} data-state={l.state}>
          <b className="line-no">Line {l.line}</b>
          {l.name
            ? <span className="line-who"><b>{l.name}</b><span>{l.state === 'ringing' ? `${l.agent} is calling` : `With ${l.agent}. ${l.about}.`}</span></span>
            : <span className="line-who"><span>{l.state === 'kept' ? 'Kept free for people who call back' : 'Next call starting'}</span></span>}
          <Cord state={l.state} />
          <span className="line-time">{l.state === 'talking' ? length(l.seconds) : l.state === 'ringing' ? 'Ringing' : 'Free'}</span>
        </li>
      ))}
    </ol>
  )
}

