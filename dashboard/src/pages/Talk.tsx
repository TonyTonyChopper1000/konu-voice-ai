import { ArrowLeft } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ResultMark, ScoreMark, Sheet } from '../components/ui'
import { PlayButton, Wave } from '../components/Wave'
import { CONVERSATIONS, DAY, type Conversation, type Score } from '../data/day'
import { seek, usePlayer } from '../lib/player'
import { Link } from '../lib/router'
import { clock, length } from '../lib/time'

export function Talk({ call }: { call: Conversation }) {
  const { time, playing, failed } = usePlayer(call.id)
  const [english, setEnglish] = useState(true)
  const row = DAY.find((d) => d.talk === call.id)!
  const s = call.summary
  const now = time > 0 ? call.turns.findLastIndex((t) => time >= t.from - 0.15) : -1

  // follow the voice down the page, unless the reader has just scrolled somewhere else
  const lines = useRef<HTMLOListElement>(null)
  const moved = useRef(0)
  useEffect(() => {
    const note = () => { moved.current = Date.now() }
    window.addEventListener('wheel', note, { passive: true })
    window.addEventListener('touchmove', note, { passive: true })
    return () => { window.removeEventListener('wheel', note); window.removeEventListener('touchmove', note) }
  }, [])
  useEffect(() => {
    const line = playing ? lines.current?.children[now] : null
    if (!line || Date.now() - moved.current < 6000) return
    const { top, bottom } = line.getBoundingClientRect()
    if (top < 170 || bottom > window.innerHeight - 20) line.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [now, playing])

  const facts = [
    ['Budget', s.budget], ['When', s.timing], ['For', s.purpose], ['Loan', s.loan], ['Call back', s.callback], ['KONU promised', s.promised],
  ].filter((f): f is [string, string] => Boolean(f[1]))

  return (
    <>
      <div className="page-head talk-head">
        <Link to="/calls" className="back"><ArrowLeft size={17} aria-hidden="true" />All calls</Link>
        <h1>{call.client}</h1>
        <p>{call.wants}. {call.agent} called at {clock(row.at)} and spoke {call.language}.</p>
      </div>

      <section className="sheet deck" aria-label="Recording">
        <PlayButton call={call} big />
        <div className="deck-wave">
          <span className="lane-name" data-who="agent">{call.agent}, AI</span>
          <Wave call={call} tall />
          <span className="lane-name" data-who="client">{call.client}</span>
        </div>
        <span className="deck-time"><b>{length(time)}</b> of {length(call.seconds)}</span>
        {failed && <p className="deck-failed" role="alert">The recording did not load. Check your connection and press play again.</p>}
      </section>

      <div className="talk-grid">
        <Sheet title="What was said" className="words" aside={
          <label className="check"><input type="checkbox" checked={english} onChange={(e) => setEnglish(e.target.checked)} />Show English</label>
        }>
          <ol ref={lines}>
            {call.turns.map((t, i) => (
              <li key={t.from} data-who={t.who} data-now={i === now}>
                <button type="button" onClick={() => seek(call.id, t.from, true)}>
                  <span className="by">{t.who === 'agent' ? call.agent : call.client}<small>{length(t.from)}</small></span>
                  <span className="line" lang={call.code}>{t.text}</span>
                  {english && <span className="english">{t.en}</span>}
                </button>
              </li>
            ))}
          </ol>
        </Sheet>

        <Sheet title="Summary" className="sum" aside={<p>By Claude Haiku 5.5</p>}>
          <p className="sum-text">{s.summary}</p>
          <div className="sum-marks"><ResultMark result={row.result} /><ScoreMark score={s.score as Score} /></div>
          <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          <h3>Why {s.score.toLowerCase()}</h3>
          <ul className="why">{s.why.map((w) => <li key={w}>{w}</li>)}</ul>
          <div className="next"><h3>What to do next</h3><p>{s.next_step}</p></div>
        </Sheet>
      </div>

      <nav className="others" aria-label="Other recorded calls">
        <h2>Other recorded calls</h2>
        <ul>
          {CONVERSATIONS.filter((c) => c.id !== call.id).map((c) => (
            <li key={c.id}><Link to={`/calls/${c.id}`}><b>{c.client}</b><span>{c.wants}</span><ResultMark result={DAY.find((d) => d.talk === c.id)!.result} /></Link></li>
          ))}
        </ul>
      </nav>
    </>
  )
}
