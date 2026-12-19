import { describe, expect, it } from 'vitest'
// @ts-expect-error -- plain .mjs script without types
import { buildDemo } from '../../scripts/seed-demo.mjs'

type Demo = { agents: { id: string; template: string }[]; campaigns: { name: string; agent_id: string }[]; leads: { id: string; phone: string; tags: string[] }[]; calls: { lead_id: string; agent_id: string; outcome: string; duration_s: number; queued_at: string }[] }

describe('demo seed', () => {
  const d = buildDemo({ now: Date.parse('2026-12-19T06:00:00Z') }) as Demo
  it('has the promised sizes and markers', () => {
    expect(d.leads).toHaveLength(200)
    expect(d.calls).toHaveLength(500)
    expect(d.agents.every((a) => a.template === 'demo')).toBe(true)
    expect(d.campaigns.map((c) => c.name.startsWith('Demo:'))).toEqual([true, true])
    expect(d.leads.every((l) => l.tags.includes('demo') && /^\+91\d{10}$/.test(l.phone))).toBe(true)
    expect(new Set(d.leads.map((l) => l.phone)).size).toBe(200)
  })
  it('links every call to a seeded lead and agent, inside India working hours', () => {
    const leads = new Set(d.leads.map((l) => l.id)), agents = new Set(d.agents.map((a) => a.id))
    for (const c of d.calls) {
      expect(leads.has(c.lead_id) && agents.has(c.agent_id)).toBe(true)
      const ist = new Date(Date.parse(c.queued_at) + 330 * 6e4).getUTCHours()
      expect(ist >= 9 && ist < 20).toBe(true)
      if (c.outcome === 'no_answer') expect(c.duration_s).toBe(0)
    }
  })
  it('is repeatable', () => {
    expect(buildDemo({ now: 0 })).toEqual(buildDemo({ now: 0 }))
  })
})
