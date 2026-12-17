import { ANSWERED, CALLBACKS, CONVERSATIONS, DAY, NOW, PEAK, PEAK_TIMES, RESULTS, SCORES, VISITS, resultName, type Call, type Result, type Score } from '../data/day'
import { onNow, type Live } from './live'
import { clock, spoken } from './time'

// Answers questions from the numbers on the dashboard. It counts, it never guesses: a question it
// cannot place is handed back as unsure, not answered with something that sounds right.

export type Bar = { name: string; n: number; note?: string }
export type Answer = {
  text: string
  figure?: string
  show?: { kind: 'calls'; calls: Call[]; by?: 'visit' | 'next' | 'length' | 'budget' } | { kind: 'bars'; bars: Bar[] } | { kind: 'lines' } | { kind: 'together' }
  focus?: string[]
  more: string[]
  unsure?: boolean
}

export const STARTERS = ['How many calls are on right now?', 'Who booked a visit?', 'Which hot leads need a call?', 'How did Preeti do against Rohit?']

const WORDS: [RegExp, string][] = [
  [/ఎన్ని|ఎంత ?మంది|कितने|कितनी|कितना|\benn?i\b|\bentha ?mandi\b|\bkitn[eia]\b/g, ' how many '],
  [/ఎవరెవరు|ఎవరు|कौन|किसने|\bevaru\b|\bevarevaru\b|\bkaun\b|\bkisne\b/g, ' who '],
  [/కాల్స్|కాల్|कॉल्स|कॉल/g, ' calls '],
  [/విజిట్స్?|विज़िट|विजिट/g, ' visit '],
  [/బుక్|बुक/g, ' booked '],
  [/ఇప్పుడు|अभी|\bippudu\b|\babhi\b/g, ' right now '],
  [/ఒకేసారి|एक ?साथ|\boke ?s[ao]+ri\b|\bek ?saa?th\b/g, ' same time '],
  [/హాట్|हॉट/g, ' hot '], [/లీడ్స్?|लीड्स?/g, ' leads '], [/రేపు|\brepu\b/g, ' tomorrow '], [/బడ్జెట్|बजट/g, ' budget '],
  [/సురేష్|सुरेश/g, ' suresh '], [/లక్ష్మి|\blaxmi\b|लक्ष्मी/g, ' lakshmi '], [/నవీన్|\bnavin\b|नवीन/g, ' naveen '], [/పూజ|पूजा|\bpuja\b/g, ' pooja '],
  [/రోహిత్|रोहित/g, ' rohit '], [/ప్రీతి|प्रीति|\bpreethi\b|\bpriti\b/g, ' preeti '],
]

const PLACES: { test: RegExp; wants: string; plural: string }[] = [
  { test: /kokapet|\b3 ?bhk|three bhk/, wants: '3 BHK flat, Kokapet', plural: 'the Kokapet flats' },
  { test: /miyapur|\b2 ?bhk|two bhk/, wants: '2 BHK flat, Miyapur', plural: 'the Miyapur flats' },
  { test: /shadnagar|\bplots?\b|\bland\b/, wants: 'Plot, Shadnagar', plural: 'the Shadnagar plots' },
  { test: /tellapur|\bvillas?\b/, wants: 'Villa, Tellapur', plural: 'the Tellapur villas' },
]
const short = (wants: string) => PLACES.find((p) => p.wants === wants)!.plural.replace('the ', '').replace(/^./, (c) => c.toUpperCase())

// order matters: "not interested" has to be read before "interested"
const OUTCOMES: [RegExp, Result | 'answered'][] = [
  [/not interested|uninterested|no interest|refused|rejected|said no\b/, 'no'],
  [/(asked|said|told|want\w*) (us |you )?(not to|to not|to stop|never to|don ?t) ?(be )?call\w*|do not call|don ?t call|stop calling|\bdnd\b|\bblocked\b/, 'stop'],
  [/no answer|not answer\w*|did ?n ?.?t (answer|pick|attend|lift)|did not (pick|attend|lift|answer)|(not|never) pick\w*|unanswered|missed|not reachable|\bbusy\b(?! (hour|time|line))|not connect\w*|not attend\w*/, 'none'],
  [/visits?\b|site visits?|visited|bookings?|booked/, 'visit'],
  [/handed|hand ?over|transfer\w*|(asked for|wanted|to) (a |the )?(person|human|sales)/, 'person'],
  [/call ?(me )?(back|later)s?|callbacks?/, 'callback'],
  [/interested/, 'interested'],
  [/just talking|in no hurry/, 'normal'],
  [/pick\w* up|answered|connected|attended|lifted|\btalked\b|\bspoke\b|reached/, 'answered'],
]

type Filter = { outcome?: Result | 'answered'; score?: Score; place?: (typeof PLACES)[number]; agent?: string; from?: number; to?: number; time?: string; day?: string }

const HOUR = String.raw`(\d{1,2})(?::(\d\d))?\s*(am|pm)?`
const toHour = (h: string, m?: string, half?: string) => {
  let n = Number(h)
  if (half === 'pm' && n < 12) n += 12
  if (!half && n <= 7) n += 12 // nobody is called before ten, so "after 3" is three in the afternoon
  return n + Number(m ?? 0) / 60
}

function readTime(q: string): Pick<Filter, 'from' | 'to' | 'time'> {
  const t = q.replace(/\bnoon\b/g, '12 pm').replace(/\b\d+ ?bhk\b|\b[\d.]+ ?(crores?|cr|lakhs?|lacs?|sq|gaj)\b/g, ' ')
  const on = (h: number) => clock(h).replace(':00', '')
  let m = new RegExp(String.raw`(?:between|from) ${HOUR}\s*(?:and|to|till|until|-)\s*${HOUR}`).exec(t)
  if (m) {
    const half = m[3] ?? (m[6] === 'am' ? 'am' : undefined)
    const [from, to] = [toHour(m[1], m[2], half), toHour(m[4], m[5], m[6])]
    return { from, to, time: ` between ${on(from)} and ${on(to)}` }
  }
  m = new RegExp(String.raw`(?:after|since) ${HOUR}`).exec(t)
  if (m) { const from = toHour(m[1], m[2], m[3]); return { from, time: ` after ${on(from)}` } }
  m = new RegExp(String.raw`(?:before|until|till|by) ${HOUR}`).exec(t)
  if (m) { const to = toHour(m[1], m[2], m[3]); return { to, time: ` before ${on(to)}` } }
  m = new RegExp(String.raw`(?:\bat|around) ${HOUR}`).exec(t)
  if (m) { const from = Math.floor(toHour(m[1], m[2], m[3])); return { from, to: from + 1, time: ` between ${on(from)} and ${on(from + 1)}` } }
  m = /last (\d+)? ?hours?/.exec(t)
  if (m) { const n = Number(m[1] ?? 1); return { from: NOW - n, time: n === 1 ? ' in the last hour' : ` in the last ${n} hours` } }
  if (/\bmorning\b/.test(t)) return { to: 12, time: ' this morning' }
  if (/\bafternoon\b/.test(t)) return { from: 12, to: 16, time: ' this afternoon' }
  if (/\bevening\b/.test(t)) return { from: 16, time: ' this evening' }
  return {}
}

function read(q: string): Filter {
  const outcome = OUTCOMES.find(([re]) => re.test(q))?.[1]
  const score = SCORES.find((s) => new RegExp(String.raw`\b${s.name.toLowerCase()}(est)?\b`).test(q))?.name
  const agents = ['Rohit', 'Preeti'].filter((a) => q.includes(a.toLowerCase()))
  return {
    outcome, score, place: PLACES.find((p) => p.test.test(q)), agent: agents.length === 1 ? agents[0] : undefined,
    day: ['Saturday', 'Sunday', 'Monday'].find((d) => q.includes(d.toLowerCase())), ...readTime(q),
  }
}

const matches = (f: Filter) => (c: Call) =>
  (!f.outcome || (f.outcome === 'answered' ? c.result !== 'none' : c.result === f.outcome)) &&
  (!f.score || c.score === f.score) && (!f.place || c.wants === f.place.wants) && (!f.agent || c.agent === f.agent) &&
  (f.from === undefined || c.at >= f.from - 1e-6) && (f.to === undefined || c.at < f.to - 1e-6) && (!f.day || c.visit?.[0] === f.day)

const SAID: Record<Result | 'answered', [one: string, many: string]> = {
  visit: ['booked a visit', 'booked a visit'], person: ['was handed to sales', 'were handed to sales'], interested: ['is interested', 'are interested'],
  callback: ['asked for a call back', 'asked for a call back'], normal: ['was just talking', 'were just talking'], no: ['was not interested', 'were not interested'],
  stop: ['asked not to be called', 'asked not to be called'], none: ['did not pick up', 'did not pick up'], answered: ['picked up', 'picked up'],
}

const names = (calls: { name?: string }[]) => {
  const n = calls.map((c) => c.name!)
  return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`
}
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
const share = (n: number, of: number) => `${Math.round((n / of) * 100)}%`
const money = (s?: string) => {
  const all = [...(s ?? '').matchAll(/([\d.]+)(?: to ([\d.]+))? (crore|lakh)/g)]
  return all.length ? Math.max(Number(all[0][1]), Number(all[0][2] ?? 0)) * (all[0][3] === 'crore' ? 100 : 1) : 0 // in lakh
}
const ended = (calls: Call[]): Bar[] => RESULTS.map((r) => ({ name: r.name, n: calls.filter((c) => c.result === r.id).length })).filter((b) => b.n).sort((a, b) => b.n - a.n)

function person(c: Call): Answer {
  if (c.result === 'none') return { text: `${c.name} did not pick up. ${c.agent} called at ${clock(c.at)} about this: ${c.wants}.`, show: { kind: 'calls', calls: [c] }, focus: [c.name], more: ['Who else did not pick up?', 'How many people picked up?'] }
  const talk = CONVERSATIONS.find((t) => t.id === c.talk)
  const text = talk ? `${talk.summary.summary} ${talk.summary.next_step}` : `${c.name} is looking for this: ${c.wants}. ${c.agent} called at ${clock(c.at)} and they talked for ${spoken(c.seconds)}. Budget: ${c.budget!.toLowerCase()}. Next: ${c.next!.replace(/^./, (x) => x.toLowerCase())}.`
  return { text, show: { kind: 'calls', calls: [c] }, focus: [c.name], more: [`Who else wants ${c.wants.split(',')[0].startsWith('3') ? 'a 3 BHK' : c.wants.split(',')[0].startsWith('2') ? 'a 2 BHK' : `a ${c.wants.split(',')[0].toLowerCase()}`}?`, 'Who booked a visit?'] }
}

const rowsFor = (f: Filter): 'visit' | 'next' | 'length' | undefined => (f.outcome === 'visit' ? 'visit' : f.outcome === 'none' ? undefined : 'next')

function count(f: Filter, who = false): Answer {
  const base = DAY.filter(matches({ ...f, outcome: undefined, score: undefined, day: undefined }))
  const hits = DAY.filter(matches(f))
  const about = f.place ? ` about ${f.place.plural}` : ''
  const when = f.time ?? ' today'
  if (!base.length) return { figure: '0', text: `${f.agent ?? 'Nobody'} ${f.agent ? 'made no calls' : 'was called'}${about}${when}.`, more: STARTERS.slice(0, 3) }
  if (!f.outcome && !f.score && !f.day) {
    const up = hits.filter((c) => c.result !== 'none').length
    const v = hits.filter((c) => c.result === 'visit').length
    return {
      figure: String(hits.length), text: `${f.agent ?? 'The agent'} called ${people(hits.length)}${about}${when}. ${up === 0 ? 'Nobody' : up} picked up and ${v || 'nobody'} booked a visit.`,
      show: { kind: 'bars', bars: ended(hits) }, focus: hits.map((c) => c.name), more: [`Who booked a visit${about}?`, 'How many calls were missed?'],
    }
  }
  const one = hits.length === 1
  const said = [
    f.score && `${one ? 'is a' : 'are'} ${f.score.toLowerCase()} lead${one ? '' : 's'}`,
    f.outcome && SAID[f.outcome][one ? 0 : 1],
    f.day && !f.outcome && 'booked a visit',
  ].filter(Boolean).join(' and ') + (f.day ? ` for ${f.day}` : '')
  return {
    figure: String(hits.length), text: `${who && hits.length && hits.length < 8 ? `${names(hits)} ${said}. That is ${hits.length}` : hits.length || 'None'} of the ${people(base.length)} ${f.agent ?? 'we'} called${about}${when}${who && hits.length && hits.length < 8 ? '' : ` ${said}`}.`,
    show: hits.length ? { kind: 'calls', calls: hits, by: rowsFor(f.day ? { outcome: 'visit' } : f) } : undefined, focus: hits.map((c) => c.name),
    more: f.outcome === 'visit' || f.day ? ['Which property gets the most visits?', 'Who should we call tomorrow?'] : f.outcome === 'none' ? ['When do people pick up most?', 'Who booked a visit?'] : ['Who booked a visit?', 'Who should we call tomorrow?'],
  }
}

function live(lines: Live[]): Answer {
  const on = onNow(lines)
  const ringing = lines.filter((l) => l.state === 'ringing')
  const who = on.length ? `${on.length === 1 ? '1 call is' : `${on.length} calls are`} on right now: ${names(on)}.` : 'Nobody is on a call this second.'
  return { figure: String(on.length), text: `${who}${ringing.length ? ` ${names(ringing)}'s phone is ringing.` : ''} Line 4 is kept free for people who call back.`, show: { kind: 'lines' }, more: ['What was the most at the same time?', 'How many calls today?'] }
}

export function ask(question: string, lines: Live[]): Answer {
  let q = ` ${question.toLowerCase().normalize('NFC').replace(/[’‘']/g, ' ')} `
  for (const [re, to] of WORDS) q = q.replace(re, to)
  q = q.replace(/[?!,;()"]|\.(?!\d)/g, ' ').replace(/\s+/g, ' ')
  const has = (re: RegExp) => re.test(q)
  const f = read(q)
  const plain = !f.outcome && !f.score && !f.place && !f.agent && !f.time && !f.day

  if (!q.trim()) return { text: 'Ask about the calls, leads, visits or phone lines.', more: STARTERS, unsure: true }
  if (has(/^ (hi|hello|hey|namaste|namaskaram|good (morning|afternoon|evening))( there)? $/)) return { text: 'Hello. Ask me about the calls, leads, visits or phone lines, and I will count them for you.', more: STARTERS }
  if (has(/^ (thanks?|thank you|ok|okay|super|great|nice)( .{0,12})?$/) && plain) return { text: 'Any time.', more: ['What should we do next?', 'How many calls today?'] }
  if (has(/what can (you|i)|who are you|how do you work|\bhelp\b/)) return { text: 'I answer from the numbers on this dashboard: calls, results, leads, budgets, visits, call backs and the phone lines. I can also tell you about one person, by name.', more: STARTERS }
  if (has(/yesterday|last (week|month|year)|this (week|month|year)|\bweekly\b|\bmonthly\b/)) return { text: `This dashboard holds one day. Today ${DAY.length} calls have ended and ${people(DAY.filter((c) => c.result === 'visit').length)} booked a visit.`, more: ['How many calls today?', 'Who booked a visit?'] }
  if (has(/\b(real|fake|dummy|sample|demo)\b/)) return { text: 'This is sample data. The people, prices and calls are made up, to show how the dashboard looks in use. Real calls take their place once the voice agent is connected.', more: STARTERS.slice(0, 2) }

  const word = RESULTS.find((r) => q.includes(` ${r.name.toLowerCase()} `)) ?? SCORES.find((s) => has(new RegExp(String.raw`\b${s.name.toLowerCase()}\b`)))
  if (word && has(/\bmeans?\b|meaning|what (is|s) (a |an )?(hot|warm|normal|cold)( leads?)? $/)) return { text: `${word.name}: ${word.means.replace(/\.$/, '')}.`, more: [`How many ${word.name.toLowerCase()}${'id' in word ? '' : ' leads'}?`, 'How did the calls end?'] }

  const named = DAY.filter((c) => q.includes(` ${c.name.toLowerCase()} `) || q.includes(` ${c.name.toLowerCase()} s `))
  const caller = lines.find((l) => l.name && (l.state === 'talking' || l.state === 'ringing') && q.includes(` ${l.name.toLowerCase().split(' ')[0]} `))
  if (caller && !named.length) return { text: caller.state === 'talking' ? `${caller.name} is on line ${caller.line} with ${caller.agent} right now. Looking for: ${caller.wants}. ${caller.about}.` : `${caller.name}'s phone is ringing on line ${caller.line}.`, show: { kind: 'lines' }, more: ['How many calls are on right now?'] }
  if (named.length === 1) return person(named[0])
  if (named.length) return { text: `Here is how it went with ${names(named)}.`, show: { kind: 'calls', calls: named, by: 'next' }, focus: named.map((c) => c.name), more: STARTERS.slice(1, 3) }

  if (has(/concurren|same time|\bat once\b|simultan|parallel|overlap|at a time/)) {
    const on = onNow(lines)
    return {
      figure: String(on.length),
      text: `${on.length === 1 ? '1 call is' : `${on.length} calls are`} on at this moment${on.length ? `: ${names(on)}` : ''}. The most at the same time today was ${PEAK}, first at ${clock(PEAK_TIMES[0])}. Three lines make calls and line 4 is kept free for call backs.`,
      show: { kind: 'together' }, more: ['Who is on the phone right now?', 'Which hour was the busiest?'],
    }
  }
  if (has(/how many (phone )?lines|lines? (do|are there)|number of lines/)) return { figure: '4', text: 'There are 4 phone lines. Three make calls, and line 4 is kept free for people who call back.', show: { kind: 'lines' }, more: ['How many calls are on right now?'] }
  const now = has(/right now|currently|\blive\b|on the (line|phone)|on a call|at the moment|this moment|ongoing|\bactive\b|in progress|\blines?\b.*\b(free|busy)|\b(free|busy) lines?\b|\bringing\b/)
  if (now && !f.outcome) return live(lines)
  if (has(/what (is|s|are) (going on|happening|up)|going on|\bhappening\b|\bstatus\b|\boverview\b|how (is|was|did|s) (the |our )?(day|today|it|things)|summar(y|ise|ize)( of)?( the)?( day| today)? $/)) {
    const on = onNow(lines)
    return {
      text: `${on.length ? `${names(on)} ${on.length === 1 ? 'is' : 'are'} on the phone right now. ` : ''}So far ${DAY.length} calls have ended. ${ANSWERED.length} people picked up, ${DAY.filter((c) => c.result === 'visit').length} booked a visit, and ${CALLBACKS.length} asked for a call back tomorrow.`,
      show: { kind: 'bars', bars: ended(DAY) }, more: ['Who booked a visit?', 'What should we do next?', 'How many calls are on right now?'],
    }
  }
  if (has(/calling hours|when (do|does|will) (the )?(calls?|calling|agent|it) (start|stop|end|begin)|what time .*(start|stop)/)) return { text: 'Calls go out from 10:00 am to 7:00 pm.', more: ['Which hour was the busiest?', 'How many calls today?'] }
  if (has(/record(ed|ings?)|listen|\bhear\b|transcripts?/)) { const r = DAY.filter((c) => c.talk); return { figure: String(r.length), text: `${r.length} calls have a recording you can play: ${names(r)}.`, show: { kind: 'calls', calls: r, by: 'length' }, focus: r.map((c) => c.name), more: ['Tell me about Suresh', 'What did Lakshmi ask?'] } }
  if (has(/telugu|hindi|english|language/)) return { text: 'The language is noted on the four recorded calls. Suresh, Lakshmi and Naveen spoke Telugu and English. Pooja spoke Hindi and English.', show: { kind: 'calls', calls: DAY.filter((c) => c.talk), by: 'length' }, focus: DAY.filter((c) => c.talk).map((c) => c.name), more: ['Tell me about Pooja'] }

  const within = DAY.filter(matches(f))
  const spokenTo = within.filter((c) => c.seconds)
  if (has(/longest|shortest/) && spokenTo.length) {
    const sorted = [...spokenTo].sort((a, b) => (has(/longest/) ? b.seconds - a.seconds : a.seconds - b.seconds)).slice(0, 3)
    const top = sorted[0]
    return { figure: spoken(top.seconds), text: `The ${has(/longest/) ? 'longest' : 'shortest'} call was with ${top.name}, ${spoken(top.seconds)}, at ${clock(top.at)}. Result: ${resultName(top.result).toLowerCase()}.`, show: { kind: 'calls', calls: sorted, by: 'length' }, focus: [top.name], more: [`Tell me about ${top.name}`, 'How long is a call on average?'] }
  }
  if (has(/average|how long|talk ?time|\bduration\b|\bminutes\b|\bavg\b/) && spokenTo.length) {
    const total = spokenTo.reduce((n, c) => n + c.seconds, 0)
    const who = f.agent ?? 'The agent'
    if (has(/total|in all|altogether/)) return { figure: spoken(total), text: `${who} talked for ${spoken(total)} in all, over ${spokenTo.length} answered calls.`, focus: spokenTo.map((c) => c.name), more: ['How long is a call on average?', 'What was the longest call?'] }
    return { figure: spoken(total / spokenTo.length), text: `${who} talked for ${spoken(total / spokenTo.length)} a call on average, and ${spoken(total)} in all, over ${spokenTo.length} answered calls${f.place ? ` about ${f.place.plural}` : ''}${f.time ?? ''}.`, focus: spokenTo.map((c) => c.name), more: ['What was the longest call?', 'How many people picked up?'] }
  }
  if (has(/busiest|peak|which hour|what hour|best time|when do (people|they)|most calls/)) {
    const hours = Array.from({ length: 8 }, (_, i) => DAY.filter((c) => Math.floor(c.at) === 10 + i))
    const label = (i: number) => `${clock(10 + i).replace(':00', '')}`
    if (has(/best time|pick|answer/)) {
      const rate = hours.map((h, i) => ({ i, up: h.filter((c) => c.result !== 'none').length, all: h.length })).filter((h) => h.all > 1).sort((a, b) => b.up / b.all - a.up / a.all || b.all - a.all)
      const top = rate[0]
      return { text: `People picked up most between ${label(top.i)} and ${label(top.i + 1)}: ${top.up} of ${top.all}. One day is too little to plan by, so check again after a week of real calls.`, show: { kind: 'bars', bars: hours.map((h, i) => ({ name: label(i), n: h.filter((c) => c.result !== 'none').length, note: `of ${h.length}` })) }, focus: hours[top.i].map((c) => c.name), more: ['How many calls were missed?', 'Which hour was the busiest?'] }
    }
    const most = Math.max(...hours.map((h) => h.length))
    const top = hours.map((h, i) => ({ h, i })).filter(({ h }) => h.length === most)
    return { figure: String(most), text: `The busiest ${top.length === 1 ? 'hour' : 'hours'} began at ${names(top.map(({ i }) => ({ name: label(i) })))}, with ${most} calls${top.length > 1 ? ' each' : ''}.`, show: { kind: 'bars', bars: hours.map((h, i) => ({ name: label(i), n: h.length })) }, focus: top.flatMap(({ h }) => h.map((c) => c.name)), more: ['When do people pick up most?', 'What was the most at the same time?'] }
  }
  if (has(/budget|\bcrores?\b|\blakhs?\b/) && !has(/how many calls/)) {
    const told = within.filter((c) => money(c.budget))
    const limit = /(above|over|more than|under|below|less than|upto|up to) ([\d.]+) ?(crores?|cr|lakhs?|lacs?)/.exec(q)
    let pick = [...told].sort((a, b) => money(b.budget) - money(a.budget))
    if (limit) {
      const n = Number(limit[2]) * (limit[3].startsWith('c') ? 100 : 1)
      const over = /above|over|more/.test(limit[1])
      pick = pick.filter((c) => (over ? money(c.budget) > n && !/^(under|up to)/i.test(c.budget!) : money(c.budget) <= n))
      return { figure: String(pick.length), text: `${pick.length ? people(pick.length) : 'Nobody'} gave a budget ${over ? 'over' : 'of at most'} ${limit[2]} ${limit[3].startsWith('c') ? 'crore' : 'lakh'}.`, show: pick.length ? { kind: 'calls', calls: pick, by: 'budget' } : undefined, focus: pick.map((c) => c.name), more: ['Who has the highest budget?', 'Who are the hot leads?'] }
    }
    if (has(/lowest|smallest|least/)) pick.reverse()
    if (!pick.length) return { text: 'Nobody in that group has given a budget yet.', more: ['Who has the highest budget?'] }
    return { figure: pick[0].budget, text: `${pick[0].name} has the ${has(/lowest|smallest|least/) ? 'lowest' : 'highest'} budget, ${pick[0].budget}. Looking for: ${pick[0].wants}.`, show: { kind: 'calls', calls: pick.slice(0, 5), by: 'budget' }, focus: pick.slice(0, 5).map((c) => c.name), more: [`Tell me about ${pick[0].name}`, 'Who has over 1.5 crore?'] }
  }
  if (has(/compare|\bvs\b|versus|against|which (agent|voice|caller)|by (agent|voice)|\beach (agent|voice)|better/) || (q.includes('rohit') && q.includes('preeti'))) {
    const [a, b] = ['Preeti', 'Rohit'].map((agent) => { const all = DAY.filter((c) => c.agent === agent); return { agent, all: all.length, up: all.filter((c) => c.result !== 'none').length, v: all.filter((c) => c.result === 'visit').length } })
    const lead = a.v === b.v ? `Both booked ${a.v} visits.` : a.v > b.v ? `Preeti booked ${a.v} visits and Rohit booked ${b.v}.` : `Rohit booked ${b.v} visits and Preeti booked ${a.v}.`
    return { text: `${lead} Preeti called ${a.all} people and ${a.up} picked up. Rohit called ${b.all} and ${b.up} picked up.`, show: { kind: 'bars', bars: [{ name: 'Preeti', n: a.v, note: `of ${a.up}` }, { name: 'Rohit', n: b.v, note: `of ${b.up}` }] }, focus: DAY.filter((c) => c.result === 'visit').map((c) => c.name), more: ['Who booked a visit with Preeti?', 'Who booked a visit with Rohit?'] }
  }
  if (has(/(which|what|by|each|per|top) (property|properties|project|projects|area|areas|location|locations|place|places)|popular|\bdemand\b/)) {
    const what = f.outcome ?? (f.score ? undefined : 'answered')
    const bars = PLACES.map((p) => ({ name: short(p.wants), n: DAY.filter(matches({ ...f, outcome: what, place: p })).length })).sort((a, b) => b.n - a.n)
    const top = bars.filter((b) => b.n === bars[0].n)
    const did = what === 'answered' ? 'people who picked up' : what ? `people who ${SAID[what][1]}` : `${f.score!.toLowerCase()} leads`
    return { text: `${names(top)} ${top.length > 1 ? 'are level' : 'come first'}, with ${bars[0].n} ${did}${top.length > 1 ? ' each' : ''}.`, show: { kind: 'bars', bars }, focus: DAY.filter(matches({ ...f, outcome: what })).map((c) => c.name), more: [`How many calls about ${top[0].name}?`, 'Who are the hot leads?'] }
  }
  if (has(/\brates?\b|percent|%|\bratio\b|conversion/)) {
    const pool = DAY.filter(matches({ ...f, outcome: undefined }))
    const up = pool.filter((c) => c.result !== 'none')
    if (f.outcome && f.outcome !== 'visit' && f.outcome !== 'answered') { const n = pool.filter(matches(f)); return { figure: share(n.length, pool.length), text: `${share(n.length, pool.length)} of calls: ${n.length} of ${pool.length} ${SAID[f.outcome][1]}.`, focus: n.map((c) => c.name), more: ['How did the calls end?'] } }
    if (f.outcome === 'answered' || has(/pick|answer|connect/)) return { figure: share(up.length, pool.length), text: `${share(up.length, pool.length)} picked up: ${up.length} of ${pool.length} calls.`, focus: up.map((c) => c.name), more: ['When do people pick up most?', 'How many turned into visits?'] }
    const v = pool.filter((c) => c.result === 'visit')
    return { figure: share(v.length, up.length), text: `${share(v.length, up.length)} of the people who picked up booked a visit: ${v.length} of ${up.length}. Out of every call made, that is ${share(v.length, pool.length)}.`, focus: v.map((c) => c.name), more: ['Who booked a visit?', 'How many people picked up?'] }
  }
  if (has(/tomorrow|what should|what (do|to) (we|i)? ?do|next steps?|\bto ?do\b|follow ?ups?|(should|do) (we|i) call|needs? a call|who (next|to call)/) && (!f.outcome || f.outcome === 'callback')) {
    const hot = DAY.filter((c) => c.score === 'Hot' && c.result !== 'visit')
    if (f.score) { const l = DAY.filter(matches({ ...f, outcome: undefined })).filter((c) => c.next !== 'No more calls'); const open = l.filter((c) => c.result !== 'visit'); return { figure: String(open.length), text: `${open.length ? `${names(open)} ${open.length === 1 ? 'needs' : 'need'} a call. ` : `No ${f.score.toLowerCase()} lead is waiting for a call. `}${l.length - open.length ? `The other ${l.length - open.length} ${f.score.toLowerCase()} ${l.length - open.length === 1 ? 'lead has' : 'leads have'} a visit booked.` : ''}`.trim(), show: { kind: 'calls', calls: l, by: 'next' }, focus: l.map((c) => c.name), more: ['Who should we call tomorrow?', 'When are the visits?'] } }
    if (has(/tomorrow|call ?back/)) return { figure: String(CALLBACKS.length), text: `${names(CALLBACKS)} asked for a call tomorrow.`, show: { kind: 'calls', calls: CALLBACKS, by: 'next' }, focus: CALLBACKS.map((c) => c.name), more: ['When are the visits?', 'Who are the hot leads?'] }
    const list = [...hot, ...DAY.filter((c) => c.talk === 'lakshmi'), ...CALLBACKS]
    return { text: `First, ${names(hot)}: hot, and waiting for sales today. Then Lakshmi, who needs the HMDA approval answer. Tomorrow, call ${names(CALLBACKS)}.`, show: { kind: 'calls', calls: list, by: 'next' }, focus: list.map((c) => c.name), more: ['When are the visits?', 'Who are the hot leads?'] }
  }
  if ((f.outcome === 'visit' || f.day) && has(/\bwhen\b|schedule|which days?|what days?/) && !f.day) {
    const v = VISITS.flatMap((d) => d.calls)
    return { figure: String(v.length), text: VISITS.map((d) => `${d.calls.length} on ${d.day}`).join(', ').replace(/, ([^,]*)$/, ' and $1') + '.', show: { kind: 'calls', calls: v, by: 'visit' }, focus: v.map((c) => c.name), more: ['Who is visiting on Saturday?', 'Which property gets the most visits?'] }
  }
  if (has(/break ?down|how (did|do) .*(end|go)|results?\b|outcomes?|\bsplit\b/)) { const pool = f.agent || f.place || f.time ? within : DAY; return { text: `${pool.filter((c) => c.result !== 'none').length} of ${pool.length} people picked up. Here is how every call ended.`, show: { kind: 'bars', bars: ended(pool) }, focus: pool === DAY ? undefined : pool.map((c) => c.name), more: ['Who booked a visit?', 'How many calls were missed?'] } }
  if (has(/(last|latest|recent|first) (\w+ )?call/)) { const c = has(/first/) ? DAY[0] : DAY[DAY.length - 1]; return { ...person(c), text: `${has(/first/) ? 'The first call today' : 'The last call to end'} was with ${c.name}, at ${clock(c.at)}. Result: ${resultName(c.result).toLowerCase()}.` } }
  if (has(/\bleads?\b/) && !f.outcome && !f.score && !plain) {
    const open = within.filter((c) => c.result !== 'none' && c.next !== 'No more calls')
    const about = `${f.place ? ` about ${f.place.plural}` : ''}${f.agent ? ` from ${f.agent}'s calls` : ''}${f.time ?? ''}`
    return { figure: String(open.length), text: open.length ? `${open.length === 1 ? '1 lead' : `${open.length} leads`} to follow up${about}: ${names(open)}.` : `No leads to follow up${about}.`, show: open.length ? { kind: 'calls', calls: open, by: 'next' } : undefined, focus: open.map((c) => c.name), more: ['Who are the hot leads?', 'What should we do next?'] }
  }
  if (has(/\bleads?\b/) && plain) { const open = ANSWERED.filter((c) => c.next !== 'No more calls'); return { figure: String(open.length), text: `${open.length} leads to follow up. ${SCORES.map((s) => `${open.filter((c) => c.score === s.name).length} ${s.name.toLowerCase()}`).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`, show: { kind: 'bars', bars: SCORES.map((s) => ({ name: s.name, n: open.filter((c) => c.score === s.name).length })) }, focus: open.map((c) => c.name), more: ['Who are the hot leads?', 'What should we do next?'] } }
  if (plain && has(/\bcalls?\b|\bcalled\b|\bpeople\b|\btotal\b/) && has(/how many|total|number|count|\bcalls? (today|so far)|made|done|happened|exact/)
    || plain && has(/how many.*(happened|done|today|so far|total|exact)/)) {
    const on = onNow(lines)
    return { figure: String(DAY.length), text: `${DAY.length} calls have ended today${on.length ? `, and ${on.length} more ${on.length === 1 ? 'is' : 'are'} on right now` : ''}. ${ANSWERED.length} people picked up and ${DAY.filter((c) => c.result === 'visit').length} booked a visit.`, show: { kind: 'bars', bars: ended(DAY) }, more: ['Who booked a visit?', 'What was the most at the same time?', 'How many calls were missed?'] }
  }
  if (!plain) return count(f, has(/\bwho\b/))
  return { text: 'I could not find that on this dashboard. I can count calls, results, leads, budgets and visits, show who is on the phone, or tell you about one person by name.', more: STARTERS, unsure: true }
}
