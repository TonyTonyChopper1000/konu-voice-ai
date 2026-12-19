import { AlertTriangle, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function Loading({ rows = 3, label = 'Loading' }: { rows?: number; label?: string }) {
  return <div className="skeleton" role="status" aria-label={label}>{Array.from({ length: rows }, (_, i) => <span key={i} />)}</div>
}

/** An empty state: a tinted 48px icon, a title, one line of help and an action. `size="page"` centres it in the rest of the screen. */
export function Empty({ icon: Icon, title, text, action, size = 'page' }: { icon: LucideIcon; title: string; text: string; action?: ReactNode; size?: 'page' | 'inline' }) {
  return (
    <div className={`empty ${size === 'page' ? 'empty-page' : 'empty-inline'}`}>
      <span className="empty-icon" aria-hidden="true"><Icon size={22} /></span>
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  )
}

export function Failed({ what, retry }: { what: string; retry?: () => void }) {
  return (
    <div className="empty" role="alert">
      <span className="empty-icon is-bad" aria-hidden="true"><AlertTriangle size={22} /></span>
      <h2>Could not load {what}</h2>
      <p>Check the connection and try again.</p>
      {retry && <button type="button" className="btn" onClick={retry}>Try again</button>}
    </div>
  )
}
