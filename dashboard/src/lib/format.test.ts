import { describe, expect, it } from 'vitest'
import { ago, duration, inr, inrShort, showTime } from './format'

describe('format', () => {
  it('shows India time whatever the machine zone', () => expect(showTime('2026-12-19T04:30:00Z')).toMatch(/10:00\s?am/i))
  it('rupees with Indian grouping', () => expect(inr(123456)).toBe('₹1,23,456'))
  it('paise for small amounts', () => expect(inr(4.5)).toBe('₹4.50'))
  it('lakh and crore', () => { expect(inrShort(8_500_000)).toBe('₹85L'); expect(inrShort(12_000_000)).toBe('₹1.2Cr') })
  it('durations', () => { expect(duration(42)).toBe('0:42'); expect(duration(725)).toBe('12:05'); expect(duration(3729)).toBe('1:02:09') })
  it('ago', () => { const now = Date.parse('2026-12-19T12:00:00Z'); expect(ago(now - 10_000, now)).toBe('just now'); expect(ago(now - 300_000, now)).toBe('5 min ago') })
})
