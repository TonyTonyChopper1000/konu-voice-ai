import { Bot, LogOut, Moon, Phone, Plus, Search, User } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKey } from 'react'
import { useAuth } from '../lib/auth'
import type { LeadHit } from '../lib/db'
import { showPhone } from '../lib/phone'
import { findLeads, useAgentsNav, useOnline } from '../lib/queries'
import { go } from '../lib/router'
import { toggleTheme } from '../lib/theme'
import { ALL_ITEMS } from './nav'

type Hit = { id: string; group: string; label: string; hint?: string; icon: typeof Bot; run: () => void }

const fits = (q: string, ...text: (string | undefined)[]) => {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const hay = text.join(' ').toLowerCase()
  return words.every((w) => hay.includes(w))
}

/** ⌘K / Ctrl+K anywhere: jump to a page, an agent, a lead or a phone number. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const [leads, setLeads] = useState<LeadHit[]>([])
  const [looking, setLooking] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const agents = useAgentsNav()
  const online = useOnline()
  const { signOut } = useAuth()

  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) { d.showModal(); setQ(''); setAt(0); setLeads([]); requestAnimationFrame(() => field.current?.focus()) }
    if (!open && d.open) d.close()
  }, [open])

  useEffect(() => {
    if (!online || q.trim().length < 2) { setLeads([]); return }
    let live = true
    setLooking(true)
    const t = setTimeout(() => {
      findLeads(q).then((r) => { if (live) setLeads(r) }).catch(() => { if (live) setLeads([]) }).finally(() => { if (live) setLooking(false) })
    }, 180)
    return () => { live = false; clearTimeout(t) }
  }, [q, online])

  const hits = useMemo<Hit[]>(() => {
    const out: Hit[] = []
    const term = q.trim()
    const pages = ALL_ITEMS.filter((i) => !term || fits(term, i.name, i.keywords))
    out.push(...pages.slice(0, term ? 8 : 20).map((i) => ({ id: `p${i.to}`, group: 'Pages', label: i.name, icon: i.icon, run: () => go(i.to) })))
    out.push(...(agents.data ?? []).filter((a) => term && fits(term, a.name)).slice(0, 6).map((a) => ({ id: `a${a.id}`, group: 'Agents', label: a.name, hint: a.status, icon: Bot, run: () => go(`/agents/${a.id}`) })))
    out.push(...leads.map((l) => ({ id: `l${l.id}`, group: 'Leads', label: l.name || showPhone(l.phone), hint: l.name ? showPhone(l.phone) : undefined, icon: l.name ? User : Phone, run: () => go(`/leads?lead=${l.id}`) })))
    const actions: Hit[] = [
      { id: 'x-new', group: 'Actions', label: 'Create a new agent', icon: Plus, run: () => go('/agents/new') },
      { id: 'x-theme', group: 'Actions', label: 'Switch light or dark theme', icon: Moon, run: toggleTheme },
      { id: 'x-out', group: 'Actions', label: 'Sign out', icon: LogOut, run: () => void signOut() },
    ]
    out.push(...actions.filter((a) => !term || fits(term, a.label)))
    return out
  }, [q, agents.data, leads, signOut])

  useEffect(() => { setAt((n) => Math.min(n, Math.max(0, hits.length - 1))) }, [hits.length])

  const pick = (h: Hit) => { onClose(); h.run() }
  const key = (e: ReactKey) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((n) => (n + 1) % Math.max(1, hits.length)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => (n - 1 + hits.length) % Math.max(1, hits.length)) }
    else if (e.key === 'Enter' && hits[at]) { e.preventDefault(); pick(hits[at]) }
  }
  useEffect(() => { document.getElementById(`cmd-${hits[at]?.id}`)?.scrollIntoView({ block: 'nearest' }) }, [at, hits])

  let last = ''
  return (
    <dialog ref={dialog} className="cmdk" aria-label="Go to" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose() }}>
      <div className="cmdk-field">
        <Search size={18} aria-hidden="true" />
        <input ref={field} value={q} onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={key} placeholder="Go to a page, agent, lead or phone number" aria-label="Search"
          role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant={hits[at] ? `cmd-${hits[at].id}` : undefined} autoComplete="off" spellCheck={false} />
        <kbd>Esc</kbd>
      </div>
      <ul id="cmdk-list" role="listbox" aria-label="Results">
        {hits.map((h, i) => {
          const head = h.group !== last ? h.group : null
          last = h.group
          const Icon = h.icon
          return (
            <li key={h.id} role="presentation">
              {head && <span className="cmdk-group" aria-hidden="true">{head}</span>}
              <div id={`cmd-${h.id}`} role="option" aria-selected={i === at} className="cmdk-item" onMouseMove={() => setAt(i)} onClick={() => pick(h)}>
                <Icon size={16} aria-hidden="true" /><span>{h.label}</span>{h.hint && <small>{h.hint}</small>}
              </div>
            </li>
          )
        })}
        {hits.length === 0 && !looking && <li className="cmdk-none">Nothing matches “{q}”.</li>}
        {looking && <li className="cmdk-none" aria-live="polite">Searching leads…</li>}
      </ul>
    </dialog>
  )
}
