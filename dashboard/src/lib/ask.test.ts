import { describe, expect, it } from 'vitest'
import { ask, normalise } from './ask'
import type { Home } from './reports'

const t = (o: Partial<Home['today']>) => ({ calls: 0, answered: 0, seconds: 0, qualified: 0, interested: 0, visits: 0, callbacks: 0, cost: 0, leads: 0, ...o })
const home: Home = {
  today: t({ calls: 42, answered: 30, visits: 5, qualified: 6, cost: 120.4, seconds: 3600 }), yesterday: t({ calls: 38, answered: 20, visits: 3 }),
  leads_today: 11, leads_yesterday: 9, callbacks_due: 4, callbacks_late: 1, hot_waiting: 2, missed_waiting: 0, to_review: 7,
  queue: 3, queue_late: 0, failures: 1, live_agents: 2,
  campaigns: [{ id: 'c', name: 'Weekend visits', status: 'running', contacts: 100, reached: 40, not_reached: 10, queued: 50, dialling: 1, skipped_dnc: 2, qualified: 5 }],
}

describe('ask (live)', () => {
  it('counts from the live numbers', () => {
    expect(ask('How many calls today?', home)).toMatchObject({ figure: '42' })
    expect(ask('How many visits were booked yesterday?', home)).toMatchObject({ figure: '3' })
    expect(ask('Which hot leads need a call?', home)).toMatchObject({ figure: '2', to: '/leads' })
    expect(ask('Are any callbacks late?', home).text).toContain('1 of them is late')
    expect(ask('what is running in campaigns', home).text).toContain('Weekend visits (40 of 100 reached)')
    expect(ask('how much did we spend', home)).toMatchObject({ figure: '₹120' })
  })
  it('reads Telugu and Hindi', () => {
    expect(normalise('ఈరోజు ఎన్ని కాల్స్')).toContain('today how many calls')
    expect(ask('आज कितने विजिट बुक हुए', home)).toMatchObject({ figure: '5' })
  })
  it('is unsure rather than guessing', () => {
    expect(ask('Who is the best salesperson in Kokapet?', home).unsure).toBe(true)
    expect(ask('How many calls today?', null).unsure).toBe(true)
  })
})
