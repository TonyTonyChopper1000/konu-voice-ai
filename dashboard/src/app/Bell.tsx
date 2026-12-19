import { useQueryClient } from '@tanstack/react-query'
import { Bell as BellIcon, CheckCheck } from 'lucide-react'
import { useRef, useState } from 'react'
import { ago } from '../lib/format'
import { markRead, NOTES_KEY, useNotifications, useOnline } from '../lib/queries'
import { go } from '../lib/router'
import { useDismiss } from './useDismiss'

export function Bell() {
  const online = useOnline()
  const notes = useNotifications()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useDismiss(open, () => setOpen(false), box, button)

  const list = notes.data ?? []
  const unread = list.filter((n) => !n.read_at)
  const read = async (ids: string[]) => { try { await markRead(ids) } finally { void qc.invalidateQueries({ queryKey: NOTES_KEY }) } }

  return (
    <div className="pop-wrap">
      <button ref={button} type="button" className="icon-btn" aria-label={unread.length ? `Notifications, ${unread.length} unread` : 'Notifications'} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <BellIcon size={19} aria-hidden="true" />
        {unread.length > 0 && <span className="count num" aria-hidden="true">{unread.length > 9 ? '9+' : unread.length}</span>}
      </button>
      {open && (
        <div ref={box} className="pop note-pop" role="dialog" aria-label="Notifications">
          <header>
            <h2>Notifications</h2>
            {unread.length > 0 && <button type="button" className="quiet" onClick={() => read(unread.map((n) => n.id))}><CheckCheck size={15} aria-hidden="true" />Mark all read</button>}
          </header>
          {!online ? <p className="pop-note">The local preview is not connected to the database.</p>
            : notes.isPending ? <div className="skeleton"><span /><span /></div>
            : notes.isError ? <p className="pop-note">Could not load notifications.</p>
            : list.length === 0 ? <div className="pop-empty"><span className="empty-icon" aria-hidden="true"><CheckCheck size={20} /></span><b>You're all caught up</b><span className="muted small">Hot leads, booked visits and callback requests show here.</span></div>
            : (
              <ul className="notes">
                {list.map((n) => (
                  <li key={n.id} data-unread={!n.read_at}>
                    <button type="button" onClick={() => { void read([n.id]); setOpen(false); if (n.link) go(n.link) }}>
                      <b>{n.title}</b>{n.body && <span>{n.body}</span>}<time>{ago(n.created_at)}</time>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  )
}
