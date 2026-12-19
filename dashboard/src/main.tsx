import '@fontsource-variable/schibsted-grotesk/wght.css'
import '@fontsource-variable/noto-sans-telugu/wght.css'
import '@fontsource-variable/noto-sans-devanagari/wght.css'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ToastProvider } from './app/ui'
import { AuthProvider } from './lib/auth'
import './styles/tokens.css'
import './styles.css'
import './styles/shell.css'
import './styles/console.css'
import './styles/motion.css'

const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <AuthProvider><ToastProvider><App /></ToastProvider></AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
