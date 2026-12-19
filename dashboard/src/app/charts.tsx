// Small single-series charts for the reports. One hue (the accent blue, checked against both
// surfaces), thin marks rounded at the data end, a 2px gap between bars, a tooltip on hover and
// keyboard focus, and a table view for every chart so no number is behind a hover.
import { BarChart3, Table2 } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Ticker } from './Ticker'

export type Point = { label: string; value: number; sub?: string }

/** Wraps a chart with its title and a "Table" toggle that shows the same numbers as rows. */
export function ChartCard({ title, note, rows, columns, children }: { title: string; note?: string; rows: (string | number)[][]; columns: string[]; children: ReactNode }) {
  const [table, setTable] = useState(false)
  return (
    <section className="chart-card">
      <header>
        <h3>{title}</h3>
        <div className="view-toggle" role="group" aria-label={`${title}: show as`}>
          <button type="button" aria-pressed={!table} aria-label="Chart" title="Chart" onClick={() => setTable(false)}><BarChart3 size={15} aria-hidden="true" /></button>
          <button type="button" aria-pressed={table} aria-label="Table" title="Table" onClick={() => setTable(true)}><Table2 size={15} aria-hidden="true" /></button>
        </div>
      </header>
      {note && <p className="muted small">{note}</p>}
      {table ? (
        <div className="table-wrap"><table className="table compact"><thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j ? 'num right' : undefined}>{v}</td>)}</tr>)}</tbody></table></div>
      ) : children}
    </section>
  )
}

/** Vertical bars on one baseline. `format` writes the value for the tooltip and the axis. */
export function Columns({ data, format = String, height = 160, labelEvery = 1, max: forcedMax, empty }: { data: Point[]; format?: (n: number) => string; height?: number; labelEvery?: number; max?: number; empty?: string }) {
  const id = useId()
  const [hover, setHover] = useState<number | null>(null)
  // at most 6 labels along the bottom, so they never run into each other
  labelEvery = Math.max(labelEvery, Math.ceil(data.length / 6))
  if (empty && data.every((d) => !d.value)) return <div className="columns-empty" style={{ height }}><span>{empty}</span></div>
  const max = forcedMax ?? Math.max(1, ...data.map((d) => d.value))
  const w = 100 / Math.max(1, data.length)
  const tip = hover === null ? null : data[hover]
  return (
    <div className="columns" style={{ height }} onPointerLeave={() => setHover(null)}>
      <span className="columns-max muted small" aria-hidden="true">{format(max)}</span>
      <div className="columns-plot" role="list" aria-label="Bars">
        {data.map((d, i) => (
          <div key={i} role="listitem" className="column" style={{ width: `${w}%` }} tabIndex={0} aria-describedby={hover === i ? id : undefined}
            aria-label={`${d.label}: ${format(d.value)}${d.sub ? `, ${d.sub}` : ''}`}
            onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} data-on={hover === i || undefined}>
            <i style={{ height: `${(d.value / max) * 100}%` }} data-zero={d.value === 0 || undefined} />
            {i % labelEvery === 0 && <span className="column-label">{d.label}</span>}
          </div>
        ))}
      </div>
      {tip && (
        <div id={id} role="tooltip" className="chart-tip" style={{ left: `${(hover! + 0.5) * w}%` }}>
          <b>{format(tip.value)}</b><span>{tip.label}</span>{tip.sub && <span className="muted">{tip.sub}</span>}
        </div>
      )}
    </div>
  )
}

/** Horizontal bars with the name and value beside each: for lists such as outcomes or agents. */
export function Bars({ data, format = String, max: forcedMax }: { data: (Point & { kind?: string })[]; format?: (n: number) => string; max?: number }) {
  const max = forcedMax ?? Math.max(1, ...data.map((d) => d.value))
  return (
    <ul className="hbars">
      {data.map((d) => (
        <li key={d.label} title={`${d.label}: ${format(d.value)}${d.sub ? `, ${d.sub}` : ''}`}>
          <span className="hbar-name">{d.label}</span>
          <span className="hbar-track"><i style={{ width: `${Math.max(d.value ? 1.5 : 0, (d.value / max) * 100)}%` }} data-kind={d.kind} /></span>
          <span className="hbar-value num">{format(d.value)}{d.sub && <small className="muted"> {d.sub}</small>}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * A headline number. Always three rows (label, value, sub-line) so a row of them lines up. `vs` names what the
 * change compares against ("vs yesterday"); with no earlier number the change reads +0. `pending` shows "—" with a
 * tooltip, for ratios that need a first call before they mean anything.
 */
export function Kpi({ label, value, hint, change, goodWhenUp = true, vs, pending }: { label: string; value: string | number; hint?: string; change?: { text: string; up: boolean } | null; goodWhenUp?: boolean; vs?: string; pending?: string }) {
  const shown = change ?? (vs ? { text: '+0', up: true, flat: true } : null)
  const flat = !change
  return (
    <div className="tile kpi">
      <span className="kpi-label">{label}</span>
      {pending ? <b className="num kpi-value" title={pending} aria-label={`${label}: no data yet. ${pending}`}>—</b> : <b className="num kpi-value"><Ticker value={value} /></b>}
      <small className="kpi-sub">
        {shown && <span className={flat ? 'muted' : shown.up === goodWhenUp ? 'good-text' : 'bad-text'}>{flat ? '' : shown.up ? '▲ ' : '▼ '}{shown.text}{vs ? ` ${vs}` : ''}</span>}
        {shown && hint ? <span className="muted"> · </span> : ''}{hint && <span className="muted">{hint}</span>}
        {!shown && !hint && '\u00a0'}
      </small>
    </div>
  )
}
