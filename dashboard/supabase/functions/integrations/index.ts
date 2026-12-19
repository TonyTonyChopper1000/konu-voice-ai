// Deploy: npx supabase functions deploy integrations
// Checks an integration with its keys from Vault. Only the signed-in KONU admin can use it.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleConnect } from '../_shared/connect.ts'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const anonKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY')!

Deno.serve((req) => handleConnect(req, {
  db,
  fetch,
  isAdmin: async (token) => {
    const asUser = createClient(url, anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
    const { data, error } = await asUser.rpc('am_i_admin')
    return !error && data === true
  },
}))
