import { describe, expect, it } from 'vitest'
import { customPeriod, delta, presetPeriod } from './reports'

describe('periods are India days', () => {
  it('today starts at midnight IST', () => {
    const p = presetPeriod('today', new Date('2026-12-19T20:00:00Z')) // 01:30 IST on the 20th
    expect(p.from.toISOString()).toBe('2026-12-19T18:30:00.000Z')
    expect(p.to.toISOString()).toBe('2026-12-20T18:30:00.000Z')
  })
  it('last 7 days ends tonight', () => {
    const p = presetPeriod('7d', new Date('2026-12-19T06:00:00Z'))
    expect(p.from.toISOString()).toBe('2026-12-12T18:30:00.000Z')
    expect(p.to.toISOString()).toBe('2026-12-19T18:30:00.000Z')
  })
  it('custom includes the last day', () => expect(customPeriod('2026-12-01', '2026-12-01').to.toISOString()).toBe('2026-12-01T18:30:00.000Z'))
})
describe('delta', () => {
  it('compares', () => expect(delta(12, 10)).toEqual({ text: '+20%', up: true }))
  it('nothing to compare', () => expect(delta(5, 0)).toBeNull())
})
