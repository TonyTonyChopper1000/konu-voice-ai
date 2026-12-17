import { BookOpen, Pause, PhoneCall, Play, Sun, UsersRound } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { AskButton, AskDock } from './components/Ask'
import { Sky } from './components/Sky'
import { PageHead } from './components/ui'
import { conversation } from './data/day'
import { useDock } from './lib/dock'
import { setPaused, usePaused } from './lib/motion'
import { Link, usePath } from './lib/router'
import { useEvening } from './lib/time'
import { Calls } from './pages/Calls'
import { Guide } from './pages/Guide'
import { Leads } from './pages/Leads'
import { Talk } from './pages/Talk'
import { Today } from './pages/Today'

const PAGES = [
  { path: '/', name: 'Today', icon: Sun },
  { path: '/calls', name: 'Calls', icon: PhoneCall },
  { path: '/leads', name: 'Leads', icon: UsersRound },
  { path: '/guide', name: 'Guide', icon: BookOpen },
]

export function App() {
  const path = usePath()
  const evening = useEvening()
  const paused = usePaused()
  const { open } = useDock()
  const talk = path.startsWith('/calls/') ? conversation(path.slice(7)) : undefined
  const page = PAGES.find((p) => p.path === path)
  const tab = talk ? '/calls' : path

  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = nav.current
    const now = el?.querySelector<HTMLElement>('[aria-current]')
    if (el && now) el.scrollTo({ left: now.offsetLeft - (el.clientWidth - now.offsetWidth) / 2 })
  }, [tab])

  const title = talk ? `Call with ${talk.client}` : page?.name ?? 'Page not found'
  useEffect(() => { document.title = `${title} | KONU Voice Agent` }, [title])

  return (
    <div className="app" data-page={path === '/' ? 'today' : 'inner'} data-dock={open}>
      <a className="skip" href="#main">Skip to the page</a>
      <Sky dusk={evening} paused={paused} />

      <header className="rail">
        <Link to="/" className="brand"><img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="84" height="20" alt="KONU" /><span>Voice Agent</span></Link>
        <nav aria-label="Main" ref={nav}>
          {PAGES.map(({ path: to, name, icon: Icon }) => (
            <Link key={to} to={to} current={to === tab}><Icon size={18} strokeWidth={1.9} aria-hidden="true" /><span>{name}</span></Link>
          ))}
        </nav>
        <AskButton className="rail-ask" />
        <div className="rail-foot">
          <Link to="/guide#sample" className="sample">Sample data</Link>
          <button type="button" onClick={() => setPaused(!paused)}>
            {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
            {paused ? 'Start motion' : 'Stop motion'}
          </button>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        {path === '/' && <Today />}
        {path === '/calls' && <Calls />}
        {path === '/leads' && <Leads />}
        {path === '/guide' && <Guide />}
        {talk && <Talk key={talk.id} call={talk} />}
        {!page && !talk && <><PageHead title="Page not found">There is nothing at this address.</PageHead><Link to="/" className="button">Go to Today</Link></>}
      </main>

      <AskDock />
      {!open && <AskButton className="ask-float" />}
    </div>
  )
}
