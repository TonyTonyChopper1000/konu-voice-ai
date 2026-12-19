import { describe, expect, it } from 'vitest'
import { EXTRA_FIELDS, TEMPLATES, templateFields, variablesOf } from './templates'

const DEFAULT_KEYS = ['project', 'purpose', 'budget_range', 'configuration', 'preferred_location', 'possession_timeline', 'visit_at', 'visit_booked', 'decision_maker', 'loan_needed', 'caller_question']

describe('templates', () => {
  it('are all real-estate jobs with unique ids', () => {
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length)
    expect(TEMPLATES.length).toBe(8)
  })
  it('only ask for fields that exist', () => {
    for (const t of TEMPLATES) for (const k of t.fields) expect(DEFAULT_KEYS.includes(k) || k in EXTRA_FIELDS, `${t.id}: ${k}`).toBe(true)
  })
  it('builds fields from defaults first', () => {
    const defaults = [{ key: 'visit_at', label: 'Visit date and time', type: 'date' as const }]
    expect(templateFields(TEMPLATES[2], defaults).map((f) => f.label)).toEqual(['Visit date and time', 'Visitors coming'])
  })
  it('the requirement intake asks the KONU spec questions and lets the caller say "pending"', () => {
    const t = TEMPLATES.find((x) => x.id === 'requirement_intake')!
    expect(t.steps.map((st) => st.name)).toEqual(['Confirm', 'Category', 'Transaction', 'Location', 'Budget', 'Purpose', 'Funding', 'Details', 'Timeline', 'Follow-up', 'Close'])
    expect(t.fields).toEqual(expect.arrayContaining(['transaction_type', 'budget_min', 'budget_max', 'loan_pct', 'lead_temperature', 'remarks']))
    for (const k of ['transaction_type', 'property_category', 'finance_plan', 'timeline']) expect(EXTRA_FIELDS[k].options).toContain('pending')
    expect(t.rules.join(' ')).toMatch(/pending/)
  })
  it('finds variables', () => expect(variablesOf(['Hi {name}, from {project}.', '{name} again'])).toEqual(['name', 'project']))
})
