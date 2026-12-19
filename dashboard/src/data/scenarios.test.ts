import { describe, expect, it } from 'vitest'
import { GROUPS, SCENARIOS } from './scenarios'

describe('the 108 test scenarios', () => {
  it('are 12 groups of 9, numbered 1 to 108', () => {
    expect(SCENARIOS).toHaveLength(108)
    expect(SCENARIOS.map((s) => s.id)).toEqual(Array.from({ length: 108 }, (_, i) => i + 1))
    for (const g of GROUPS) expect(SCENARIOS.filter((s) => s.group === g.code)).toHaveLength(9)
  })
  it('each has a caller line, an expected behaviour and checks', () => {
    for (const s of SCENARIOS) {
      expect(s.caller.length).toBeGreaterThan(5)
      expect(s.expected.length).toBeGreaterThan(10)
      expect(s.checks).toContain('intent')
    }
  })
  it('covers the spec cases that matter most', () => {
    const find = (t: string) => SCENARIOS.find((s) => s.title === t)!
    expect(find('Budget correction').checks).toEqual(['intent', 'amount', 'unit'])
    expect(find('Bank OTP').expected).toMatch(/never/i)
    expect(find('Speak to a person').expected).toMatch(/without screening/)
  })
})
