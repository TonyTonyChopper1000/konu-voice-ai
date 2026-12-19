import '@fontsource-variable/schibsted-grotesk/wght.css'
import '@fontsource-variable/noto-sans-telugu/wght.css'
import '@fontsource-variable/noto-sans-devanagari/wght.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ToastProvider } from './app/ui'
import { AuthProvider } from './lib/auth'
import { initMotion, useMotionLevel } from './lib/motionPref'
import './styles/tokens.css'
import './styles.css'
import './styles/shell.css'
import './styles/console.css'
import './styles/motion.css'
import './styles/polish.css'

const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } } })

initMotion()

/** Full motion animates everything; reduced keeps fades and drops movement; off stops it. */
function MotionRoot({ children }: { children: ReactNode }) {
  const level = useMotionLevel()
  return <MotionConfig reducedMotion={level === 'full' ? 'never' : 'always'}>{children}</MotionConfig>
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <MotionRoot><AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider></MotionRoot>
    </QueryClientProvider>
  </StrictMode>,
)
