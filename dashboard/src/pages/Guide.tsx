import { PageHead, ScoreMark, Sheet } from '../components/ui'
import { RESULTS, SCORES, VOICES } from '../data/day'
import { kindOf } from '../components/ui'

export function Guide() {
  return (
    <>
      <PageHead title="Guide">New here? This page is all you need to read the dashboard.</PageHead>
      <div className="guide">
        <Sheet title="What the agent does" className="guide-what">
          <p>When someone asks KONU about a property, the voice agent calls them. It talks like a Hyderabad real estate caller, in Telugu, Hindi or English, finds out what they want, and books a site visit if they are ready.</p>
          <p>It uses two voices, Rohit and Preeti, and says it is an AI assistant when the call starts. If it does not know an answer, it says so and the team sends it on WhatsApp.</p>
        </Sheet>

        <Sheet title="Where to look" className="guide-where">
          <dl className="pairs">
            <div><dt>Today</dt><dd>How the day is going, and who is on the phone now. In the sky, each bead is a call on one of the phone lines.</dd></div>
            <div><dt>Calls</dt><dd>Every call. Play the recorded ones, read the words, see the summary.</dd></div>
            <div><dt>Leads</dt><dd>Who to follow up, and what happens next for each of them.</dd></div>
            <div><dt>Ask</dt><dd>Type or say a question, like “Who booked a visit?”. The answer is counted from this dashboard.</dd></div>
          </dl>
        </Sheet>

        <Sheet title="What each result means" className="guide-results">
          <dl className="pairs">
            {RESULTS.map((r) => <div key={r.id}><dt className="result"><i data-kind={kindOf(r.id)} />{r.name}</dt><dd>{r.means}</dd></div>)}
          </dl>
        </Sheet>

        <Sheet title="What the score means" className="guide-scores">
          <dl className="pairs">
            {SCORES.map((s) => <div key={s.name}><dt><ScoreMark score={s.name} /></dt><dd>{s.means}</dd></div>)}
          </dl>
        </Sheet>

        <section className="sheet guide-sample" id="sample">
          <header className="sheet-head"><h2>About the sample data</h2></header>
          <p>Nothing here is a real call yet. The people, prices, visits and numbers are made up to show how the dashboard looks in use. Claude Haiku 5.5 wrote the four call summaries from the sample conversations.</p>
          {VOICES === 'sarvam'
            ? <p>The voices in the recordings are from Sarvam.</p>
            : <p>The voices in the recordings are open-source stand-ins: Piper for Telugu, trained on AI4Bharat and OpenSLR 66 speech, and Kokoro for Hindi. Sarvam voices replace them once a Sarvam key is added.</p>}
        </section>
      </div>
    </>
  )
}
