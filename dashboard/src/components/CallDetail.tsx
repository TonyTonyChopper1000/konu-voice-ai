import { useEffect, useRef, useState } from 'react'
import { conversation, type Call, type Conversation, type Score } from '../data/day'
import { seek, usePlayer } from '../lib/player'
import { clock, length, spoken } from '../lib/time'
import { ResultMark, ScoreMark } from './ui'
import { PlayButton, Wave } from './Wave'

const Facts = ({ list }: { list: [string, string | null | undefined][] }) => (
  <dl className="facts">{list.filter((f) => f[1]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
)

function Recorded({ call, talk }: { call: Call; talk: Conversation }) {
  const { time, playing, failed } = usePlayer(talk.id)
  const [english, setEnglish] = useState(true)
  const s = talk.summary
  const now = time > 0 ? talk.turns.findLastIndex((t) => time >= t.from - 0.15) : -1

  // follow the voice down the words, inside whatever is scrolling them, unless the reader just moved
  const words = useRef<HTMLOListElement>(null)
  const moved = useRef(0)
  useEffect(() => {
    const note = () => { moved.current = Date.now() }
    window.addEventListener('wheel', note, { passive: true })
    window.addEventListener('touchmove', note, { passive: true })
    return () => { window.removeEventListener('wheel', note); window.removeEventListener('touchmove', note) }
  }, [])
  useEffect(() => {
    const line = playing ? words.current?.children[now] : null
    if (!line || Date.now() - moved.current < 6000) return
    const { top, bottom } = line.getBoundingClientRect()
    if (top < 220 || bottom > window.innerHeight - 20) line.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [now, playing])

  return (
    <>
      <div className="deck">
        <PlayButton call={talk} big />
        <Wave call={talk} tall />
        <p className="deck-foot"><span><i data-who="agent" />{talk.agent}, AI</span><span><i data-who="client" />{talk.client}</span><span><b>{length(time)}</b> of {length(talk.seconds)}</span></p>
        {failed && <p className="deck-failed" role="alert">The recording did not load. Check your connection and press play again.</p>}
      </div>
      <section>
        <header><h3>Summary</h3><p>By Claude Haiku 5.5</p></header>
        <p>{s.summary}</p>
        <p className="todo"><b>Next:</b> {s.next_step}</p>
        <Facts list={[['Budget', s.budget], ['When', s.timing], ['For', s.purpose], ['Loan', s.loan], ['Call back', s.callback], ['KONU promised', s.promised]]} />
        <h4>Why {s.score.toLowerCase()}</h4>
        <ul className="why">{s.why.map((w) => <li key={w}>{w}</li>)}</ul>
      </section>
      <section>
        <header><h3>What was said</h3><label className="check"><input type="checkbox" checked={english} onChange={(e) => setEnglish(e.target.checked)} />Show English</label></header>
        <ol className="words" ref={words}>
          {talk.turns.map((t, i) => (
            <li key={t.from} data-who={t.who} data-now={i === now}>
              <button type="button" onClick={() => seek(talk.id, t.from, true)}>
                <span className="by">{t.who === 'agent' ? call.agent : call.name}<small>{length(t.from)}</small></span>
                <span className="line" lang={talk.code}>{t.text}</span>
                {english && <span className="english">{t.en}</span>}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}

/** Everything about one call. Sits beside the table, or fills the page on a phone. */
export function CallDetail({ call }: { call: Call }) {
  const talk = call.talk ? conversation(call.talk) : undefined
  return (
    <article className="detail">
      <div className="detail-head">
        <h2>{call.name}</h2>
        <p>{call.wants}. {call.agent} called at {clock(call.at)}{talk ? ` and spoke ${talk.language}` : ''}.</p>
        <p className="marks"><ResultMark result={call.result} />{call.score && <ScoreMark score={call.score as Score} />}</p>
      </div>
      {talk ? <Recorded call={call} talk={talk} /> : (
        <section>
          {call.result === 'none'
            ? <p>Nobody picked up. The agent tries again later.</p>
            : <Facts list={[['Budget', call.budget], ['Talked for', spoken(call.seconds)], ['Visit', call.visit && `${call.visit[0]}, ${call.visit[1]}`], ['Next', call.next]]} />}
          <p className="no-tape">This sample call has no recording. Suresh, Lakshmi, Naveen and Pooja do.</p>
        </section>
      )}
    </article>
  )
}
