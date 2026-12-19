import { useEffect, useState } from 'react'
import { CommandPalette } from './app/CommandPalette'
import { NotFound } from './app/kit'
import { MOVED, resolve } from './app/routes'
import { Sidebar } from './app/Sidebar'
import { TabBar } from './app/TabBar'
import { TopBar } from './app/TopBar'
import { AskDock } from './components/Ask'
import { useAuth } from './lib/auth'
import { useDock } from './lib/dock'
import { useSpotlight } from './app/useSpotlight'
import { SignIn } from './signin/SignIn'
import { replace, usePath } from './lib/router'

function Console() {
  const path = usePath()
  const { open: dock } = useDock()
  const [menu, setMenu] = useState(false)
  const [palette, setPalette] = useState(false)
  useSpotlight()

  // Old addresses (/calls, /analytics) still work.
  useEffect(() => {
    for (const [re, to] of MOVED) { const m = re.exec(path); if (m) { replace(to(m)); return } }
  }, [path])
  useEffect(() => setMenu(false), [path])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const hit = resolve(path)
  const title = hit ? hit.route.title(hit.params) : 'Page not found'
  useEffect(() => { document.title = `${title} | KONU Voice` }, [title])

  return (
    <div className="app" data-dock={dock} data-page={hit?.route.legacy ?? path}>
      <a className="skip" href="#main">Skip to the page</a>
      <Sidebar path={path} open={menu} onClose={() => setMenu(false)} />
      <div className="app-body">
        <TopBar onMenu={() => setMenu(true)} onSearch={() => setPalette(true)} />
        <main id="main" tabIndex={-1}>
          {hit ? hit.route.render(hit.params) : <NotFound />}
        </main>
      </div>
      <TabBar path={path} onMore={() => setMenu(true)} />
      <AskDock />
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  )
}

function Splash() {
  return (
    <main className="splash" id="main" aria-busy="true">
      <img src={`${import.meta.env.BASE_URL}konu-logo.png`} width="104" height="25" alt="KONU" className="vt-logo" />
      <span className="splash-bar" aria-hidden="true"><i /></span>
      <span className="sr-only">Loading KONU Voice</span>
    </main>
  )
}

export function App() {
  const { auth } = useAuth()
  if (auth.status === 'signed_in') return <Console />
  if (auth.status === 'loading') return <Splash />
  // Everyone else gets the sign-in screen.
  return <SignIn />
}
