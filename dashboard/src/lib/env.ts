// Public settings only. Anything here ends up in the browser bundle.
const e = import.meta.env

export const SUPABASE_URL: string = e.VITE_SUPABASE_URL ?? e.NEXT_PUBLIC_SUPABASE_URL ?? ''
export const SUPABASE_KEY: string =
  e.VITE_SUPABASE_PUBLISHABLE_KEY ?? e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? e.VITE_SUPABASE_ANON_KEY ?? e.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
/** The one account allowed in. The database checks this too (public.allowed_users), so editing it here opens nothing. */
export const ADMIN_EMAIL: string = (e.VITE_ADMIN_EMAIL ?? 'aiforkokku@gmail.com').toLowerCase()
export const CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_KEY)
/** Local development only: open the shell without signing in. Ignored in every build. */
export const SKIP_AUTH = e.DEV && e.VITE_DEV_SKIP_AUTH === 'true'
