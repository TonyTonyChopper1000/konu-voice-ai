import { BookOpen, LogOut, Menu, Moon, Search, Sun } from 'lucide-react'
import { useRef, useState } from 'react'
import { AskButton } from '../components/Ask'
import { useAdmin, useAuth } from '../lib/auth'
import { Link } from '../lib/router'
import { toggleTheme, useTheme } from '../lib/theme'
import { Bell } from './Bell'
import { LivePill } from './LiveLines'
import { useDismiss } from './useDismiss'

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

function UserMenu() {
  const { email, preview } = useAdmin()
  const { signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useDismiss(open, () => setOpen(false), box, button)
  return (
    <div className="pop-wrap">
      <button ref={button} type="button" className="avatar" aria-label="Account" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)}>{email[0].toUpperCase()}</button>
      {open && (
        <div ref={box} className="pop user-pop" role="menu" aria-label="Account">
          <p className="user-email">{email}{preview && <small>Local preview, not signed in</small>}</p>
          <Link to="/guide" className="menu-item"><BookOpen size={16} aria-hidden="true" />Guide</Link>
          <button type="button" role="menuitem" className="menu-item" onClick={() => { setOpen(false); void signOut() }}><LogOut size={16} aria-hidden="true" />Sign out</button>
        </div>
      )}
    </div>
  )
}

export function TopBar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const theme = useTheme()
  return (
    <header className="topbar">
      <button type="button" className="icon-btn menu-btn" aria-label="Open the sidebar" onClick={onMenu}><Menu size={20} aria-hidden="true" /></button>
      <button type="button" className="search-btn" onClick={onSearch} aria-keyshortcuts={MAC ? 'Meta+K' : 'Control+K'}>
        <Search size={17} aria-hidden="true" /><span>Search or jump to…</span><kbd>{MAC ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      <div className="topbar-end">
        <LivePill />
        <AskButton className="ask-btn" />
        <Bell />
        <button type="button" className="icon-btn" aria-label={theme === 'dark' ? 'Use the light theme' : 'Use the dark theme'} onClick={toggleTheme}>
          {theme === 'dark' ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
        </button>
        <UserMenu />
      </div>
    </header>
  )
}
