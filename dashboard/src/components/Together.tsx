import { HALVES, NOW, PEAK } from '../data/day'
import { onNow, useLines } from '../lib/live'
import { clock } from '../lib/time'

/** The most calls at once in each half hour, as stacked lines: three is every calling line in use. */
export function Together() {
  const on = onNow(useLines()).length
  const last = HALVES.findIndex((h) => NOW < h.from + 0.5)
  return (
    <div className="together">
      <p className="sr">The most at once today was {PEAK}. {on} on now.</p>
      <ol aria-hidden="true">
        {HALVES.map((h, i) => {
          const n = i === last ? Math.max(h.most, on) : h.most
          return (
            <li key={h.from} data-now={i === last} title={`${clock(h.from)}: ${n} at once`}>
              {[3, 2, 1].map((k) => <i key={k} data-on={k <= n} />)}
            </li>
          )
        })}
      </ol>
      <div className="together-hours" aria-hidden="true"><span>10 am</span><span>2 pm</span><span>Now</span></div>
    </div>
  )
}
