import { describe, expect, it } from 'vitest'
import { bucket, tomorrowEleven } from './followups'

describe('follow-up buckets (India time)', () => {
  const now = new Date('2026-12-19T13:00:00Z') // 18:30 IST
  it('overdue, today, upcoming', () => {
    expect(bucket('2026-12-19T12:00:00Z', now)).toBe('overdue')
    expect(bucket('2026-12-19T18:00:00Z', now)).toBe('today') // 23:30 IST
    expect(bucket('2026-12-19T19:00:00Z', now)).toBe('upcoming') // 00:30 IST next day
  })
  it('tomorrow 11:00 IST', () => expect(tomorrowEleven(now).toISOString()).toBe('2026-12-20T05:30:00.000Z'))
})
