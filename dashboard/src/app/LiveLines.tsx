import { PhoneCall } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { duration } from '../lib/format'
import type { LineRow } from '../lib/db'
import { showPhone } from '../lib/phone'
import { useCallRate, useLines, useOnline } from '../lib/queries'
import { useDismiss } from './useDismiss'

const STATE_NAME = { idle: 'Idle', reserved: 'Dialling', ringing: 'Ringing', talking: 'Talking', wrap_up: 'Wrapping up' } as const

function useTick(on: boolean) {
  const [, set] = useState(0)
  useEffect(() => { if (!on) return; const t = setInterval(() => set((n) => n + 1), 1000); return () => clearInterval(t) }, [on])
}

export function LineSlots({ lines }: { lines: LineRow[] }) {
  useTick(lines.some((l) => l.state !== 'idle'))
  return (
    <ol className="slots">
      {lines.map((l) => (
        <li key={l.id} data-state={l.state}>
          <span className="slot-no">Line {l.id}</span>
          <span className="slot-state"><i aria-hidden="true" />{STATE_NAME[l.state]}{l.since && l.state !== 'idle' && <time className="num"> · {duration((Date.now() - Date.parse(l.since)) / 1000)}</time>}</span>
          {l.state !== 'idle' && <span className="slot-who">{l.lead?.name || showPhone(l.lead?.phone) || 'Unknown caller'}{l.agent && <small> with {l.agent.name}</small>}</span>}
        </li>
      ))}
    </ol>
  )
}

/** "2 on calls · 4 lines · 0.6/min", opening the 4 lines live. */
export function LivePill() {
  const online = useOnline()
  const lines = useLines()
  const rate = useCallRate()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useDismiss(open, () => setOpen(false), box, button)

  const rows = lines.data ?? []
  const busy = rows.filter((l) => l.state !== 'idle').length
  const total = rows.length || 4
  const label = !online ? 'Offline' : lines.isError ? 'Lines unknown' : `${busy} on call${busy === 1 ? '' : 's'}`
  const short = !online ? '–' : lines.isError ? '?' : String(busy)

  return (
    <div className="pop-wrap">
      <button ref={button} type="button" className="live-pill" data-busy={busy > 0} aria-label={`${label}, ${total} lines. Show the lines.`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <i aria-hidden="true" /><b className="live-long">{label}</b><b className="live-short" aria-hidden="true">{short}</b>
        <span className="live-more"> · {total} lines{busy > 0 && rate.data !== undefined && <> · {rate.data.toFixed(1)}/min</>}</span>
      </button>
      {open && (
        <div ref={box} className="pop live-pop" role="dialog" aria-label="Lines right now">
          <header><h2><PhoneCall size={16} aria-hidden="true" /> {busy} of {total} lines busy</h2></header>
          {!online ? <p className="pop-note">The local preview is not connected to the database.</p>
            : lines.isPending ? <p className="pop-note">Loading…</p>
            : lines.isError ? <p className="pop-note">Could not read the lines.</p>
            : <LineSlots lines={rows} />}
          <p className="pop-foot">At most 4 calls run at once. A 5th waits in its queue for a free line.</p>
        </div>
      )}
    </div>
  )
}
