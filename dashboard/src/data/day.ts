// One made-up day of calls. Every number on the site is counted from this list, so nothing can disagree.
import audio from './audio.json'
import calls from './calls.json'
import conversations from './conversations.json'
import summaries from './summaries.json'

export type Result = 'visit' | 'person' | 'interested' | 'callback' | 'normal' | 'no' | 'stop' | 'none'
export type Score = 'Hot' | 'Warm' | 'Normal' | 'Cold'

export const RESULTS: { id: Result; name: string; means: string }[] = [
  { id: 'visit', name: 'Visit booked', means: 'They picked a day and time to see the site.' },
  { id: 'person', name: 'Handed to sales', means: 'They asked for a person, or for something only the team can decide.' },
  { id: 'interested', name: 'Interested', means: 'They want to know more, and the agent sends details on WhatsApp.' },
  { id: 'callback', name: 'Call me later', means: 'They gave a better time, and the agent calls back then.' },
  { id: 'normal', name: 'Just talking', means: 'They answered questions but are in no hurry.' },
  { id: 'no', name: 'Not interested', means: 'A clear no. The agent asks the reason once and stops.' },
  { id: 'stop', name: 'Asked not to call', means: 'They are never called again.' },
  { id: 'none', name: 'No answer', means: 'Busy, or nobody picked up. Tried again later.' },
]
export const resultName = (id: Result) => RESULTS.find((r) => r.id === id)!.name

export const SCORES: { name: Score; means: string }[] = [
  { name: 'Hot', means: 'Ready soon, with budget and timing clear' },
  { name: 'Warm', means: 'Serious, with one or two things open' },
  { name: 'Normal', means: 'Looking around' },
  { name: 'Cold', means: 'Not buying now' },
]

type Turn = { who: 'agent' | 'client'; text: string; en: string }
type Summary = {
  summary: string; outcome: string; score: string; why: string[]; budget: string | null; timing: string | null
  purpose: string | null; loan: string | null; promised: string; callback: string | null; next_step: string
}
export type Conversation = {
  id: string; client: string; wants: string; language: string; code: string; agent: string
  turns: (Turn & { from: number; to: number })[]
  seconds: number; loud: number[]; src: string; summary: Summary
}

export const VOICES = audio.voices as 'open' | 'sarvam'

export const CONVERSATIONS: Conversation[] = conversations.map((c) => {
  const sound = audio.calls[c.id as keyof typeof audio.calls]
  return {
    id: c.id, client: c.client, wants: c.wants, language: c.language, code: c.code, agent: c.agent,
    turns: c.turns.map((t, i) => ({ who: t.who as Turn['who'], text: t.text, en: t.en, from: sound.turns[i][0], to: sound.turns[i][1] })),
    seconds: sound.seconds, loud: sound.loud, src: `${import.meta.env.BASE_URL}audio/${c.id}.mp3?v=${sound.mark}`,
    summary: summaries[c.id as keyof typeof summaries] as Summary,
  }
})
export const conversation = (id: string) => CONVERSATIONS.find((c) => c.id === id)

export type Call = {
  id: string; at: number; line: number; name: string; wants: string; agent: string; result: Result; seconds: number
  score?: Score; budget?: string; next?: string; visit?: [day: string, time: string]; talk?: string
}

/** Keeps 11:00 and am on one line. */
const whole = (s: string) => s.replace(/ (am|pm)\b/g, '\u00a0$1')

const hour = (t: string) => Number(t.split(':')[0]) + Number(t.split(':')[1]) / 60

type Row = { time: string; line: number; result: string; next?: string; visit?: string[]; talk?: string; name?: string; wants?: string; agent?: string; seconds?: number; score?: string; budget?: string }

export const DAY: Call[] = (calls as Row[]).map((r) => {
  const c = r.talk ? conversation(r.talk)! : undefined
  return {
    id: (c?.client ?? r.name!).toLowerCase(), at: hour(r.time), line: r.line, result: r.result as Result, next: r.next && whole(r.next), talk: r.talk, visit: r.visit?.map(whole) as Call['visit'],
    name: c?.client ?? r.name!, wants: c?.wants ?? r.wants!, agent: c?.agent ?? r.agent!, seconds: c?.seconds ?? r.seconds!,
    score: (c?.summary.score ?? r.score) as Score | undefined, budget: c ? c.summary.budget ?? 'Not said yet' : r.budget,
  }
})

export const callById = (id: string) => DAY.find((c) => c.id === id)

/** The sample day is stopped at twenty to six, with the lines still busy. */
export const NOW = 17 + 40 / 60
const RING = 30

/** How many lines were busy at once, for every call start. Ringing counts. */
const ends = (c: Call) => c.at + (c.seconds || RING) / 3600
export const together = (t: number) => DAY.filter((c) => c.at <= t + 1e-6 && ends(c) > t + 1e-6)
export const PEAK = Math.max(...DAY.map((c) => together(c.at).length))
export const PEAK_TIMES = DAY.filter((c) => together(c.at).length === PEAK).map((c) => c.at)
/** The most calls at once in each half hour from 10 am. */
export const HALVES = Array.from({ length: 16 }, (_, i) => {
  const from = 10 + i / 2
  return { from, most: Math.max(0, ...DAY.filter((c) => c.at >= from && c.at < from + 0.5).map((c) => together(c.at).length)) }
})

export const ANSWERED = DAY.filter((c) => c.result !== 'none')
export const count = (r: Result) => DAY.filter((c) => c.result === r).length
export const AVERAGE = ANSWERED.reduce((n, c) => n + c.seconds, 0) / ANSWERED.length
export const VISITS = ['Saturday', 'Sunday', 'Monday'].map((day) => ({ day, calls: DAY.filter((c) => c.visit?.[0] === day) }))
const CLOCK = /(\d+):(\d+)\s(am|pm)/
const due = (c: Call) => { const [, h, m, half] = CLOCK.exec(c.next!)!; return (Number(h) % 12) + (half === 'pm' ? 12 : 0) + Number(m) / 60 }
export const CALLBACKS = DAY.filter((c) => c.result === 'callback').sort((a, b) => due(a) - due(b))

/** People the agent still has something to do for. */
export const LEADS = ANSWERED.filter((c) => c.next !== 'No more calls')
export const PLACES = ['3 BHK flat, Kokapet', '2 BHK flat, Miyapur', 'Plot, Shadnagar', 'Villa, Tellapur']

/** The most somebody said they would spend, in lakh. 0 when they gave no number. */
export const lakh = (budget?: string) => {
  const m = /([\d.]+)(?: to ([\d.]+))? (crore|lakh)/.exec(budget ?? '')
  return m ? Math.max(Number(m[1]), Number(m[2] ?? 0)) * (m[3] === 'crore' ? 100 : 1) : 0
}
