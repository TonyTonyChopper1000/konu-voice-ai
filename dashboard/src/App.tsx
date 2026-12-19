import { LayoutDashboard, Phone, Users, ChartColumn, Blocks, BookOpen } from 'lucide-react'
import { Integrations } from './pages/Integrations'
import { useEffect } from 'react'
import { AskBox, AskButton, AskDock } from './components/Ask'
import { callById } from './data/day'
import { useDock } from './lib/dock'
import { Link, usePath } from './lib/router'
import { Analytics } from './pages/Analytics'
import { Calls } from './pages/Calls'
import { Guide } from './pages/Guide'
import { Leads } from './pages/Leads'
import { Today } from './pages/Today'

const PAGES = [
  { path: '/', name: 'Today', icon: LayoutDashboard },
  { path: '/calls', name: 'Calls', icon: Phone },
  { path: '/leads', name: 'Leads', icon: Users },
  { path: '/analytics', name: 'Analytics', icon: ChartColumn },
  { path: '/integrations', name: 'Integrations', icon: Blocks },
  { path: '/guide', name: 'Guide', icon: BookOpen },
]

export function App() {
  const path = usePath()
  const { open } = useDock()
  const call = path.startsWith('/calls/') ? callById(path.slice(7)) : undefined
  const page = PAGES.find((p) => p.path === path)
  const tab = call ? '/calls' : path

  const title = call ? `Call with ${call.name}` : page?.name ?? 'Page not found'
  useEffect(() => { document.title = `${title} | KONU Voice Agent` }, [title])

  return (
    <div className="app" data-dock={open} data-page={tab}>
      <a className="skip" href="#main">Skip to the page</a>
      <header className="top">
        <Link to="/" className="brand"><img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="76" height="18" alt="KONU" /><span>Voice Agent</span></Link>
        <nav aria-label="Main">
          {PAGES.map(({ path: to, name, icon: Icon }) => <Link key={to} to={to} current={to === tab}><Icon size={19} aria-hidden="true" />{name}</Link>)}
        </nav>
        <AskBox name="ask-top" slash />
        <Link to="/guide#sample" className="sample">Sample data</Link>
        <AskButton className="top-ask" />
      </header>

      <main id="main" tabIndex={-1}>
        {path === '/' && <Today />}
        {(path === '/calls' || call) && <Calls open={call} />}
        {path === '/leads' && <Leads />}
        {path === '/analytics' && <Analytics />}
        {path === '/guide' && <Guide />}
        {path === '/integrations' && <Integrations />}
        {!page && !call && <div className="sheet missing"><h1>Page not found</h1><p>There is nothing at this address.</p><Link to="/" className="button">Go to Today</Link></div>}
      </main>

      <AskDock />
    </div>
  )
}
