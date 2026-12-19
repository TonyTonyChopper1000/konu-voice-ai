import type { Home } from './reports'

// Answers the everyday questions straight from today's live numbers (home_now). It counts, it never
// guesses: a question it cannot place comes back unsure, and goes to Claude with the live facts.

export type Answer = { text: string; figure?: string; to?: string; link?: string; more: string[]; unsure?: boolean }

export const STARTERS = ['How many calls today?', 'How many visits were booked today?', 'Which hot leads need a call?', 'Are any callbacks late?']

// Telugu, Hindi and their romanised spellings, folded into the English words the matchers look for.
const WORDS: [RegExp, string][] = [
  [/ఎన్ని|ఎంత ?మంది|कितने|कितनी|कितना|\benn?i\b|\bentha ?mandi\b|\bkitn[eia]\b/g, ' how many '],
  [/కాల్స్|కాల్|कॉल्स|कॉल/g, ' calls '],
  [/విజిట్స్?|विज़िट|विजिट/g, ' visits '],
  [/బుక్|बुक/g, ' booked '],
  [/ఈరోజు|ఇవాళ|आज|\beeroju\b|\baaj\b/g, ' today '],
  [/నిన్న|कल|\bninna\b/g, ' yesterday '],
  [/ఇప్పుడు|अभी|\bippudu\b|\babhi\b/g, ' right now '],
  [/హాట్|हॉट/g, ' hot '], [/లీడ్స్?|लीड्स?/g, ' leads '],
]

export function normalise(q: string): string {
  let t = ` ${q.toLowerCase()} `
  for (const [re, en] of WORDS) t = t.replace(re, en)
  return t.replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ')
}

const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)

type Rule = { test: RegExp; say: (h: Home, yday: boolean) => Omit<Answer, 'more'> & { more?: string[] } }

// order matters: the first rule that matches answers
const RULES: Rule[] = [
  { test: /right now|on (a )?call|live|talking|lines? (busy|free)/, say: (h) => ({ figure: String(h.live_agents), text: `${n(h.live_agents, 'agent is', 'agents are')} live and taking calls. The lines panel in the top bar shows who is on a call this second.` }) },
  { test: /hot/, say: (h) => ({ figure: String(h.hot_waiting), text: h.hot_waiting ? `${n(h.hot_waiting, 'hot lead is', 'hot leads are')} waiting for a call from the sales team.` : 'No hot lead is waiting right now.', to: '/leads', link: 'Open leads' }) },
  { test: /callbacks?|call ?backs?/, say: (h) => ({ figure: String(h.callbacks_due), text: h.callbacks_due ? `${n(h.callbacks_due, 'callback is', 'callbacks are')} due${h.callbacks_late ? `, and ${h.callbacks_late} of them ${h.callbacks_late === 1 ? 'is' : 'are'} late` : ', none late'}.` : 'No callback is due.', to: '/leads', link: 'Open leads' }) },
  { test: /missed/, say: (h) => ({ figure: String(h.missed_waiting), text: h.missed_waiting ? `${n(h.missed_waiting, 'missed incoming call is', 'missed incoming calls are')} still waiting for a call back.` : 'Every missed call has been called back.', to: '/incoming', link: 'Open incoming' }) },
  { test: /queue|waiting to be (called|dialled)|instant/, say: (h) => ({ figure: String(h.queue), text: `${n(h.queue, 'lead is', 'leads are')} in the instant queue${h.queue_late ? `, ${h.queue_late} waiting longer than they should` : ''}.`, to: '/instant', link: 'Open instant' }) },
  { test: /fail|error|problem|broken/, say: (h) => ({ figure: String(h.failures), text: h.failures ? `${n(h.failures, 'call', 'calls')} failed to go through today.` : 'No call has failed today.', to: '/numbers', link: 'Check lines' }) },
  { test: /review/, say: (h) => ({ figure: String(h.to_review), text: `${n(h.to_review, 'conversation is', 'conversations are')} waiting for a review.`, to: '/conversations', link: 'Open conversations' }) },
  { test: /campaigns?/, say: (h) => {
    const running = h.campaigns.filter((c) => c.status === 'running')
    return { figure: String(running.length), text: running.length ? `${n(running.length, 'campaign is', 'campaigns are')} running: ${running.map((c) => `${c.name} (${c.reached} of ${c.contacts} reached)`).join(', ')}.` : 'No campaign is running.', to: '/campaigns', link: 'Open campaigns' }
  } },
  { test: /visits?|booked|site/, say: (h, y) => { const t = y ? h.yesterday : h.today; return { figure: String(t.visits), text: `${n(t.visits, 'site visit was', 'site visits were')} booked ${y ? 'yesterday' : 'today'}${!y && h.yesterday.visits ? `, against ${h.yesterday.visits} yesterday` : ''}.`, to: '/performance', link: 'Open performance' } } },
  { test: /qualified/, say: (h, y) => { const t = y ? h.yesterday : h.today; return { figure: String(t.qualified), text: `${n(t.qualified, 'lead was', 'leads were')} qualified ${y ? 'yesterday' : 'today'}.` } } },
  { test: /new leads?|leads (came|arrived)|how many leads/, say: (h, y) => { const x = y ? h.leads_yesterday : h.leads_today; return { figure: String(x), text: `${n(x, 'new lead', 'new leads')} came in ${y ? 'yesterday' : 'today'}${!y ? `, against ${h.leads_yesterday} yesterday` : ''}.`, to: '/leads', link: 'Open leads' } } },
  { test: /answer|picked|connect/, say: (h, y) => { const t = y ? h.yesterday : h.today; return { figure: `${pct(t.answered, t.calls)}%`, text: `${t.answered} of ${n(t.calls, 'call', 'calls')} were answered ${y ? 'yesterday' : 'today'}.` } } },
  { test: /spend|cost|₹|rupees|money/, say: (h, y) => { const t = y ? h.yesterday : h.today; return { figure: `₹${Math.round(t.cost).toLocaleString('en-IN')}`, text: `Calls cost about ₹${Math.round(t.cost).toLocaleString('en-IN')} ${y ? 'yesterday' : 'today'}, for ${Math.round(t.seconds / 60)} minutes of talk.`, to: '/usage', link: 'Open usage' } } },
  { test: /how many calls|calls (today|yesterday|made)|total calls|calls$/, say: (h, y) => { const t = y ? h.yesterday : h.today; return { figure: String(t.calls), text: `${n(t.calls, 'call', 'calls')} ${y ? 'yesterday' : 'so far today'}, ${t.answered} answered.${!y ? ` Yesterday had ${h.yesterday.calls}.` : ''}`, to: '/conversations', link: 'Open conversations' } } },
]

/** Answers from today's numbers, or comes back unsure. */
export function ask(question: string, home: Home | null): Answer {
  const q = normalise(question)
  const rule = RULES.find((r) => r.test.test(q))
  if (!rule || !home) return { text: home ? 'I can count calls, visits, leads, callbacks, the queue and campaigns for today and yesterday.' : 'The live numbers could not be loaded.', more: STARTERS, unsure: true }
  const a = rule.say(home, /yesterday/.test(q))
  return { ...a, more: a.more ?? STARTERS.filter((s) => !rule.test.test(normalise(s))).slice(0, 3) }
}
