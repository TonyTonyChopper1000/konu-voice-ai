// Deploy: npx supabase functions deploy dispatch
// (Keeps Supabase's own JWT check on; the handler also checks the caller is the KONU admin.)
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleDispatch } from '../_shared/dispatch.ts'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const anonKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY')!

Deno.serve((req) => handleDispatch(req, {
  db,
  secret: Deno.env.get('N8N_SHARED_SECRET'),
  supabaseUrl: url,
  fetch,
  // Asks the database as the caller, so the same allowed_users rule decides.
  isAdmin: async (token) => {
    const asUser = createClient(url, anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
    const { data, error } = await asUser.rpc('am_i_admin')
    return !error && data === true
  },
}))
