// Phones: the main places one tap away, at the bottom of the screen. "More" opens the full menu.
import { Home, Menu, MessagesSquare, Rocket, Users } from 'lucide-react'
import { navFor } from './nav'
import { Link } from '../lib/router'

const TABS = [
  { to: '/', name: 'Home', icon: Home },
  { to: '/leads', name: 'Leads', icon: Users },
  { to: '/conversations', name: 'Calls', icon: MessagesSquare },
  { to: '/campaigns', name: 'Campaigns', icon: Rocket },
]

export function TabBar({ path, onMore }: { path: string; onMore: () => void }) {
  const here = navFor(path)
  return (
    <nav className="tabbar" aria-label="Quick links">
      {TABS.map((t) => (
        <Link key={t.to} to={t.to} current={here === t.to} className="tabbar-item"><t.icon size={21} aria-hidden="true" /><span>{t.name}</span></Link>
      ))}
      <button type="button" className="tabbar-item" onClick={onMore}><Menu size={21} aria-hidden="true" /><span>More</span></button>
    </nav>
  )
}
