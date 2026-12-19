#!/usr/bin/env node
// Fills the console with demo data so every page has something to show: about 200 leads,
// 500 calls over the last 30 days, 3 agents and 2 campaigns. Everything it adds is marked
// (leads tagged "demo", agents with template "demo", campaigns named "Demo: ...") and
// `--clear` takes exactly that back out.
//
//   SEED_DEMO=true SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SECRET_KEY=... node scripts/seed-demo.mjs
//   SEED_DEMO=true ... node scripts/seed-demo.mjs --clear
//
// Uses the service key, so run it from your own machine only; never put that key in a VITE_ variable.
import { createClient } from '@supabase/supabase-js'

const FIRST = ['Ravi', 'Sita', 'Arjun', 'Lakshmi', 'Suresh', 'Pooja', 'Kiran', 'Anil', 'Divya', 'Rahul', 'Sneha', 'Vikram', 'Priya', 'Mahesh', 'Swathi', 'Naveen', 'Kavya', 'Srinivas', 'Deepa', 'Ajay']
const LAST = ['Kumar', 'Reddy', 'Rao', 'Sharma', 'Naidu', 'Varma', 'Gupta', 'Goud', 'Chowdary', 'Patel']
const SOURCES = ['meta', 'meta', 'meta', 'website', 'google', 'inbound_call', 'portal', 'whatsapp']
const CONFIGS = ['2 BHK', '3 BHK', '3 BHK', '4 BHK']
const BUDGETS = ['Under ₹75L', '₹75L–1Cr', '₹1–1.5Cr', '₹1.5–2Cr', 'Above ₹2Cr']
const STAGE_W = [['new', 30], ['contacted', 25], ['interested', 15], ['visit_scheduled', 10], ['visited', 6], ['negotiation', 4], ['booked', 3], ['lost', 7]]
const SUMMARIES = {
  qualified: (n, c) => `${n} wants a ${c} at IRA Moonglade. Budget confirmed; booked a site visit for the weekend.`,
  interested: (n, c) => `${n} asked about ${c} sizes and possession date. Sent the brochure on WhatsApp.`,
  callback: (n) => `${n} was driving and asked for a call back in the evening.`,
  not_interested: (n) => `${n} has already bought elsewhere. Not interested for now.`,
  wrong_number: () => 'The person said they never enquired. Wrong number.',
  voicemail: () => 'Reached voicemail. No message left.',
}

/** A small seeded random source, so a test can check the shape of what gets built. */
export function rng(seed = 42) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return (s % 1e6) / 1e6 }
}

const pick = (r, xs) => xs[Math.floor(r() * xs.length)]
const weighted = (r, pairs) => { let t = r() * pairs.reduce((n, [, w]) => n + w, 0); for (const [v, w] of pairs) { if ((t -= w) < 0) return v } return pairs[0][0] }
const uuid = (r) => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const v = Math.floor(r() * 16); return (ch === 'x' ? v : (v & 3) | 8).toString(16) })

/** India working hours (09:00–20:00 IST) on a day `daysAgo` back, as an ISO string. */
function istTime(r, now, daysAgo) {
  const d = new Date(now - daysAgo * 864e5)
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const minutes = 9 * 60 + Math.floor(r() * 11 * 60)
  return new Date(day.getTime() + (minutes - 330) * 6e4)
}

/** Builds all the demo rows without touching the database. */
export function buildDemo({ seed = 42, now = Date.now(), leads: nLeads = 200, calls: nCalls = 500, projectId = null } = {}) {
  const r = rng(seed)
  const agents = [
    { id: uuid(r), name: 'Demo Ira', role: 'Sales receptionist', job: 'inbound', status: 'live', taking_calls: false, template: 'demo', primary_language: 'te' },
    { id: uuid(r), name: 'Demo Arjun', role: 'Lead response caller', job: 'instant', status: 'live', taking_calls: false, template: 'demo', primary_language: 'te' },
    { id: uuid(r), name: 'Demo Preeti', role: 'Campaign caller', job: 'campaign', status: 'live', taking_calls: false, template: 'demo', primary_language: 'en' },
  ]
  const campaigns = [
    { id: uuid(r), name: 'Demo: IRA Moonglade weekend visits', agent_id: agents[2].id, status: 'completed' },
    { id: uuid(r), name: 'Demo: Old enquiries re-engage', agent_id: agents[2].id, status: 'paused' },
  ]
  const leads = Array.from({ length: nLeads }, (_, i) => {
    const name = `${pick(r, FIRST)} ${pick(r, LAST)}`
    const stage = weighted(r, STAGE_W)
    const created = istTime(r, now, Math.floor(r() * 30))
    return {
      id: uuid(r), phone: `+9190000${String(10000 + i).padStart(5, '0')}`, name, project_id: projectId,
      source: pick(r, SOURCES), stage, is_hot: ['interested', 'visit_scheduled', 'negotiation'].includes(stage) && r() < 0.4,
      captured: { configuration: pick(r, CONFIGS), budget_range: pick(r, BUDGETS) }, tags: ['demo'], consent: true,
      created_at: created.toISOString(), updated_at: created.toISOString(),
    }
  })
  const calls = Array.from({ length: nCalls }, () => {
    const lead = pick(r, leads)
    const kind = r()
    const direction = kind < 0.35 ? 'inbound' : 'outbound'
    const agent = direction === 'inbound' ? agents[0] : kind < 0.7 ? agents[1] : agents[2]
    const campaign = agent === agents[2] ? pick(r, campaigns) : null
    const at = istTime(r, now, Math.floor(r() * 30))
    const answered = r() < (direction === 'inbound' ? 0.92 : 0.6)
    const outcome = answered ? weighted(r, [['qualified', 12], ['interested', 25], ['callback', 20], ['not_interested', 25], ['wrong_number', 4], ['voicemail', 4]]) : weighted(r, [['no_answer', 80], ['busy', 20]])
    const duration = answered ? (outcome === 'voicemail' ? 20 : 40 + Math.floor(r() * 260)) : 0
    const first = lead.name.split(' ')[0]
    const config = lead.captured.configuration
    const visit = outcome === 'qualified'
    return {
      id: uuid(r), direction, agent_id: agent.id, lead_id: lead.id, campaign_id: campaign?.id ?? null,
      from_e164: direction === 'inbound' ? lead.phone : null, to_e164: direction === 'outbound' ? lead.phone : null,
      status: answered ? 'completed' : outcome === 'busy' ? 'busy' : 'no_answer', outcome,
      queued_at: at.toISOString(), started_at: at.toISOString(), answered_at: answered ? new Date(at.getTime() + 8000).toISOString() : null,
      ended_at: new Date(at.getTime() + 8000 + duration * 1000).toISOString(), duration_s: duration,
      summary: SUMMARIES[outcome]?.(first, config) ?? null,
      transcript: answered && outcome !== 'voicemail' ? [
        { speaker: 'agent', text: `Namaste ${first} garu, this is ${agent.name.replace('Demo ', '')} from KONU about IRA Moonglade.`, start_s: 0 },
        { speaker: 'caller', text: visit ? `Yes, I am looking for a ${config}. Can I see it this weekend?` : 'Tell me the price range first.', start_s: 5 },
      ] : null,
      extracted: answered ? { configuration: config, budget_range: lead.captured.budget_range, ...(visit ? { visit_booked: true } : {}) } : {},
      insights: answered ? { sentiment: visit ? 'positive' : outcome === 'not_interested' ? 'negative' : 'neutral' } : {},
      cost_inr: Math.round((duration / 60) * 1.4 * 100) / 100, created_at: at.toISOString(), updated_at: at.toISOString(),
    }
  })
  return { agents, campaigns, leads, calls }
}

async function chunks(table, rows, db, size = 200) {
  for (let i = 0; i < rows.length; i += size) {
    const { error } = await db.from(table).insert(rows.slice(i, i + size))
    if (error) throw new Error(`${table}: ${error.message}`)
  }
}

export async function clearDemo(db) {
  const { data: agents } = await db.from('agents').select('id').eq('template', 'demo')
  const { data: leads } = await db.from('leads').select('id').contains('tags', ['demo'])
  const agentIds = (agents ?? []).map((a) => a.id)
  const leadIds = (leads ?? []).map((l) => l.id)
  for (let i = 0; i < leadIds.length; i += 100) await db.from('calls').delete().in('lead_id', leadIds.slice(i, i + 100))
  if (agentIds.length) await db.from('calls').delete().in('agent_id', agentIds)
  await db.from('campaigns').delete().like('name', 'Demo:%')
  if (leadIds.length) for (let i = 0; i < leadIds.length; i += 100) await db.from('leads').delete().in('id', leadIds.slice(i, i + 100))
  if (agentIds.length) await db.from('agents').delete().in('id', agentIds)
  return { agents: agentIds.length, leads: leadIds.length }
}

async function main() {
  if (process.env.SEED_DEMO !== 'true') { console.error('Refusing to run: set SEED_DEMO=true to add demo data.'); process.exit(1) }
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) { console.error('Set SUPABASE_URL and SUPABASE_SECRET_KEY.'); process.exit(1) }
  const db = createClient(url, key, { auth: { persistSession: false } })
  const cleared = await clearDemo(db)
  if (process.argv.includes('--clear')) { console.log(`Removed demo data: ${cleared.leads} leads, ${cleared.agents} agents and their calls.`); return }
  const { data: project } = await db.from('projects').select('id').eq('slug', 'ira-moonglade').maybeSingle()
  const demo = buildDemo({ projectId: project?.id ?? null })
  await chunks('agents', demo.agents, db)
  await chunks('campaigns', demo.campaigns, db)
  await chunks('leads', demo.leads, db)
  await chunks('calls', demo.calls, db)
  console.log(`Added ${demo.leads.length} leads, ${demo.calls.length} calls, ${demo.agents.length} agents, ${demo.campaigns.length} campaigns. Remove with --clear.`)
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(1) })
