// Deploy: npx supabase functions deploy agent-runtime --no-verify-jwt
// (n8n signs its requests with N8N_SHARED_SECRET instead of a Supabase login.)
// Secrets: npx supabase secrets set N8N_SHARED_SECRET=<long random string>
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleRuntime } from '../_shared/runtime.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SECRET_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

Deno.serve((req) => handleRuntime(req, {
  db,
  secret: Deno.env.get('N8N_SHARED_SECRET'),
  remember: async (nonce) => {
    const { error } = await db.from('webhook_nonces').insert({ nonce })
    return !error // a repeat breaks the primary key
  },
}))
