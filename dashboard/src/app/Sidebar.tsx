import { ChevronDown, LogOut, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useMotionLevel } from '../lib/motionPref'
import { useState } from 'react'
import { useAdmin, useAuth } from '../lib/auth'
import { STATUS_NAME } from '../lib/db'
import { useFullName } from '../lib/displayName'
import { useAgentsNav } from '../lib/queries'
import { Link } from '../lib/router'
import { GROUPS, HOME, navFor, type NavItem } from './nav'

const KEY = 'konu-nav-closed'
const readClosed = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') } catch { return [] } }

/** The highlight behind the current page, which slides to the new item when the page changes. */
function Pill() {
  const still = useMotionLevel() === 'off'
  return <motion.span layoutId="rail-pill" className="rail-pill" aria-hidden="true" transition={still ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 34 }} />
}

function Item({ item, current }: { item: NavItem; current: boolean }) {
  const Icon = item.icon
  return <li className={item.to === '/agents/new' ? 'rail-action' : undefined} data-tip={item.name}><Link to={item.to} current={current}>{current && <Pill />}<Icon size={17} aria-hidden="true" /><span>{item.name}</span></Link></li>
}

/** Who is signed in, at the foot of the sidebar. */
function Me() {
  const { email } = useAdmin()
  const name = useFullName()
  const { signOut } = useAuth()
  return (
    <div className="rail-me">
      <p className="rail-workspace">KONU · Voice console</p>
      <div className="rail-user">
        <span className="avatar avatar-sm" aria-hidden="true">{(name || email)[0].toUpperCase()}</span>
        <span className="rail-who"><b>{name || 'KONU admin'}</b><small>{email}</small></span>
        <button type="button" className="icon-btn" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><LogOut size={16} aria-hidden="true" /></button>
      </div>
    </div>
  )
}

export function Sidebar({ path, open, onClose }: { path: string; open: boolean; onClose: () => void }) {
  const [closed, setClosed] = useState<string[]>(readClosed)
  const agents = useAgentsNav()
  const here = navFor(path)
  const flip = (id: string) => {
    const next = closed.includes(id) ? closed.filter((c) => c !== id) : [...closed, id]
    setClosed(next)
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
  }

  return (
    <>
      <div className="rail-scrim" data-open={open} onClick={onClose} aria-hidden="true" />
      <aside className="rail" data-open={open} aria-label="Sidebar">
        <div className="rail-top-row">
          <Link to="/" className="rail-brand"><img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="76" height="18" alt="KONU" className="vt-logo" /><span>Voice</span></Link>
          <button type="button" className="icon-btn rail-close" aria-label="Close the menu" onClick={onClose}><X size={19} aria-hidden="true" /></button>
        </div>
        <nav aria-label="Main">
          <ul className="rail-top"><Item item={HOME} current={here === '/'} /></ul>
          {GROUPS.map((g) => {
            const shut = closed.includes(g.id)
            const items = g.id === 'agents' ? [g.items[0], ...(agents.data ?? []).map((a) => ({ to: `/agents/${a.id}`, name: a.name, status: a.status })), g.items[1]] : g.items
            return (
              <section key={g.id} className="rail-group">
                <h2><button type="button" aria-expanded={!shut} aria-controls={`nav-${g.id}`} onClick={() => flip(g.id)}>{g.name}<ChevronDown size={15} aria-hidden="true" /></button></h2>
                <ul id={`nav-${g.id}`} hidden={shut}>
                  {items.map((i) => 'icon' in i
                    ? <Item key={i.to} item={i} current={here === i.to} />
                    : <li key={i.to} className="rail-agent" data-tip={i.name}><Link to={i.to} current={here === i.to}>{here === i.to && <Pill />}<i data-status={i.status} aria-label={STATUS_NAME[i.status]} role="img" /><span>{i.name}</span></Link></li>)}
                </ul>
              </section>
            )
          })}
        </nav>
        <Me />
      </aside>
    </>
  )
}
