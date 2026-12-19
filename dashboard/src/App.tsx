import { useEffect, useState } from 'react'
import { CommandPalette } from './app/CommandPalette'
import { MOVED, resolve } from './app/routes'
import { Sidebar } from './app/Sidebar'
import { SignIn } from './app/SignIn'
import { TopBar } from './app/TopBar'
import { AskDock } from './components/Ask'
import { useAuth } from './lib/auth'
import { useDock } from './lib/dock'
import { Link, replace, usePath } from './lib/router'

function Console() {
  const path = usePath()
  const { open: dock } = useDock()
  const [menu, setMenu] = useState(false)
  const [palette, setPalette] = useState(false)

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
          {hit ? hit.route.render(hit.params) : (
            <div className="page"><div className="empty"><h1>Page not found</h1><p>There is nothing at this address.</p><Link to="/" className="btn">Go home</Link></div></div>
          )}
        </main>
      </div>
      <AskDock />
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  )
}

export function App() {
  const { auth } = useAuth()
  useEffect(() => { if (auth.status !== 'signed_in') document.title = 'Sign in | KONU Voice' }, [auth.status])
  return auth.status === 'signed_in' ? <Console /> : <SignIn />
}
