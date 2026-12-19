import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// NEXT_PUBLIC_ is accepted too, so the Supabase variables Vercel already holds work as they are.
// Only these prefixes reach the browser: never give a secret one of them.
export default defineConfig({ plugins: [react()], envPrefix: ['VITE_', 'NEXT_PUBLIC_'] })
