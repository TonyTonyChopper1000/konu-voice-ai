// Shared building blocks for every page: alerts, section headers, info tips, disabled-with-a-reason,
// a date-range picker and the 404 page.
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Info, MapPinOff, SlidersHorizontal, XCircle, type LucideIcon } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { Link } from '../lib/router'
import { useDismiss } from './useDismiss'

// ---------------------------------------------------------------- alert

const TONE_ICON: Record<'info' | 'warning' | 'danger' | 'success', LucideIcon> = { info: Info, warning: AlertTriangle, danger: XCircle, success: CheckCircle2 }

/** A rounded banner: icon, title and text, and an optional action on the right. */
export function Alert({ tone = 'info', title, children, action, icon }: { tone?: 'info' | 'warning' | 'danger' | 'success'; title?: ReactNode; children?: ReactNode; action?: ReactNode; icon?: LucideIcon }) {
  const Icon = icon ?? TONE_ICON[tone]
  return (
    <div className="alert" data-tone={tone} role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}>
      <span className="alert-icon" aria-hidden="true"><Icon size={18} /></span>
      <div className="alert-body">{title && <b>{title}</b>}{children && <p>{children}</p>}</div>
      {action && <div className="alert-action">{action}</div>}
    </div>
  )
}

// ---------------------------------------------------------------- section header

/** Icon + title + count on the left, actions on the right, centred on one line. */
export function SectionHead({ id, icon: Icon, title, count, tip, actions, as: Tag = 'h2' }: { id?: string; icon?: LucideIcon; title: ReactNode; count?: number | string | null; tip?: string; actions?: ReactNode; as?: 'h2' | 'h3' }) {
  return (
    <div className="section-head">
      <Tag id={id}>
        {Icon && <Icon size={17} aria-hidden="true" />}
        <span>{title}</span>
        {count !== undefined && count !== null && <span className="count-badge num">{count}</span>}
        {tip && <InfoTip text={tip} />}
      </Tag>
      {actions && <div className="section-actions">{actions}</div>}
    </div>
  )
}

// ---------------------------------------------------------------- info tip

/** A small (i) that shows a note on hover or focus. */
export function InfoTip({ text, label = 'More information' }: { text: string; label?: string }) {
  const id = useId()
  return (
    <span className="info-tip">
      <button type="button" aria-label={label} aria-describedby={id}><Info size={14} aria-hidden="true" /></button>
      <span role="tooltip" id={id}>{text}</span>
    </span>
  )
}

// ---------------------------------------------------------------- disabled, with a reason

/** Wraps a control that may be disabled, so a tooltip says why (a disabled button shows no tooltip of its own). */
export function Why({ why, children, block }: { why?: string | false | null; children: ReactNode; block?: boolean }) {
  if (!why) return <>{children}</>
  return <span className={`why${block ? ' why-block' : ''}`} data-why={why} title={why}>{children}</span>
}

// ---------------------------------------------------------------- date range

const DAY = 86_400_000
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fromIso = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
const short = (s: string) => fromIso(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

/**
 * One button, "Custom range ▾" or "12 Dec – 19 Dec", that opens a month calendar: click the first day, then the
 * last, then Apply. Dates are yyyy-mm-dd in local (India) time.
 */
export function DateRange({ from, to, onApply, max = iso(new Date()), active }: { from?: string; to?: string; onApply: (from: string, to: string) => void; max?: string; active?: boolean }) {
  const [open, setOpen] = useState(false)
  const [a, setA] = useState<string | null>(from ?? null)
  const [b, setB] = useState<string | null>(to ?? null)
  const [month, setMonth] = useState(() => { const d = to ? fromIso(to) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useDismiss(open, () => setOpen(false), box, button)

  const first = month.getDay()
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [...Array.from({ length: first }, () => null), ...Array.from({ length: days }, (_, i) => iso(new Date(month.getFullYear(), month.getMonth(), i + 1)))]
  const pick = (d: string) => {
    if (!a || (a && b)) { setA(d); setB(null); return }
    if (d < a) { setB(a); setA(d) } else setB(d)
  }
  const label = from && to ? `${short(from)} – ${short(to)}` : 'Custom range'
  const lo = a, hi = b ?? a

  return (
    <div className="pop-wrap date-range">
      <button ref={button} type="button" className="btn range-btn" data-active={active || undefined} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <CalendarDays size={16} aria-hidden="true" />{label}<ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && (
        <div ref={box} className="pop cal-pop" role="dialog" aria-label="Pick a date range">
          <div className="cal-head">
            <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={17} /></button>
            <b>{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</b>
            <button type="button" className="icon-btn" aria-label="Next month" disabled={iso(new Date(month.getFullYear(), month.getMonth() + 1, 1)) > max} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={17} /></button>
          </div>
          <div className="cal-grid" role="grid">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i} className="cal-dow" aria-hidden="true">{d}</span>)}
            {cells.map((d, i) => d === null ? <span key={`e${i}`} /> : (
              <button key={d} type="button" className="cal-day num" disabled={d > max} aria-pressed={d === lo || d === hi}
                data-in={lo && hi && d > lo && d < hi ? true : undefined} data-edge={d === lo || d === hi ? true : undefined}
                aria-label={fromIso(d).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} onClick={() => pick(d)}>
                {Number(d.slice(8))}
              </button>
            ))}
          </div>
          <div className="cal-foot">
            <span className="muted small">{lo ? `${short(lo)} – ${hi ? short(hi) : '…'}${lo && hi ? ` · ${Math.round((fromIso(hi).getTime() - fromIso(lo).getTime()) / DAY) + 1} days` : ''}` : 'Pick the first day'}</span>
            <Why why={!(lo && hi) && 'Pick both dates'}>
              <button type="button" className="btn btn-primary btn-small" disabled={!(lo && hi)} onClick={() => { if (lo && hi) { onApply(lo, hi); setOpen(false) } }}>Apply</button>
            </Why>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- 404

export function NotFound() {
  return (
    <div className="page">
      <div className="empty empty-page not-found">
        <img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="92" height="22" alt="KONU" className="nf-logo" />
        <span className="empty-icon" aria-hidden="true"><MapPinOff size={24} /></span>
        <h1>This page doesn’t exist</h1>
        <p>The address may be old, or the page was moved.</p>
        <Link to="/" className="btn btn-primary">Back to Home</Link>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- more filters

/** A "Filters" button with a count, opening the less-used filters, so a filter row never wraps. */
export function MoreFilters({ count, children }: { count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useDismiss(open, () => setOpen(false), box, button)
  return (
    <div className="pop-wrap">
      <button ref={button} type="button" className="btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={16} aria-hidden="true" />Filters{count > 0 && <span className="count-badge num">{count}</span>}
      </button>
      {open && <div ref={box} className="pop filter-pop" role="dialog" aria-label="More filters">{children}</div>}
    </div>
  )
}
