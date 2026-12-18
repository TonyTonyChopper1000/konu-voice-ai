// The six days before the sample day, made up like the rest. Today is counted from the calls.
import { ANSWERED, AVERAGE, DAY, LEADS, count } from './day'

export type Day = { day: string; date: string; called: number; up: number; visits: number; talk: number; hot: number }

const BEFORE: Day[] = [
  { day: 'Sat', date: '12 Dec', called: 22, up: 12, visits: 2, talk: 61, hot: 3 },
  { day: 'Sun', date: '13 Dec', called: 18, up: 11, visits: 2, talk: 66, hot: 2 },
  { day: 'Mon', date: '14 Dec', called: 27, up: 15, visits: 2, talk: 63, hot: 4 },
  { day: 'Tue', date: '15 Dec', called: 29, up: 17, visits: 3, talk: 69, hot: 4 },
  { day: 'Wed', date: '16 Dec', called: 25, up: 14, visits: 2, talk: 71, hot: 3 },
  { day: 'Thu', date: '17 Dec', called: 31, up: 18, visits: 3, talk: 68, hot: 5 },
]

export const WEEK: Day[] = [
  ...BEFORE,
  { day: 'Fri', date: 'Today', called: DAY.length, up: ANSWERED.length, visits: count('visit'), talk: Math.round(AVERAGE), hot: LEADS.filter((c) => c.score === 'Hot').length },
]
export const TODAY = WEEK[WEEK.length - 1]
export const YESTERDAY = WEEK[WEEK.length - 2]
