import { createClient } from '@supabase/supabase-js'
import { CONFIGURED, SUPABASE_KEY, SUPABASE_URL } from './env'

// Typed loosely on purpose: generated types arrive once the schema is pushed (supabase gen types).
export const supabase = createClient(CONFIGURED ? SUPABASE_URL : 'http://localhost:54321', CONFIGURED ? SUPABASE_KEY : 'not-configured', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
})

export async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}
