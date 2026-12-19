// Deploy: npx supabase functions deploy n8n-events --no-verify-jwt
// (n8n signs its requests with N8N_SHARED_SECRET instead of a Supabase login.)
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleEvents } from '../_shared/events.ts'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

Deno.serve((req) => handleEvents(req, {
  rpc: (fn, args) => db.rpc(fn, args),
  secret: Deno.env.get('N8N_SHARED_SECRET'),
  supabaseUrl: url,
  remember: async (nonce) => !(await db.from('webhook_nonces').insert({ nonce })).error,
}))
