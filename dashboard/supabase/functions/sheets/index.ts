// Deploy: npx supabase functions deploy sheets
// Google Sheets for the console: list a spreadsheet's tabs, read a tab to import, and run the syncs now.
// The Google key stays here (from Vault); only the sheet's own data goes back to the browser. KONU admin only.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { dialNext } from '../_shared/n8n.ts'
import { handleSheets } from '../_shared/sheets.ts'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const anonKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY')!

Deno.serve((req) => handleSheets(req, {
  db,
  fetch,
  isAdmin: async (token) => {
    const asUser = createClient(url, anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } })
    const { data, error } = await asUser.rpc('am_i_admin')
    return !error && data === true
  },
  // new rows are called straight away, like a form lead
  dial: () => dialNext({ db, fetch, secret: Deno.env.get('N8N_SHARED_SECRET'), supabaseUrl: url }),
}))
