// Agent → Tests: run the 108 KONU scenarios against this agent's draft, in Telugu, Hindi and English, and see
// how often it gets the intent, amounts, units and places right. The target is 95% per language.
import { CheckCircle2, FlaskConical, Play, Square, XCircle } from 'lucide-react'
import { useRef, useState } from 'react'
import { Alert, SectionHead, Why } from '../../app/kit'
import { Empty, Loading } from '../../app/states'
import { useAction } from '../../app/ui'
import { GROUPS, SCENARIOS } from '../../data/scenarios'
import type { AgentDetail } from '../../lib/agents'
import { ago } from '../../lib/format'
import { draftPrompt, finishRun, pct, runOne, saveResult, startRun, useRunDetail, useRuns, useRunsRefresh, type Lang, type ScoreRow } from '../../lib/scenarioRun'

const LANGS: { id: Lang; name: string }[] = [{ id: 'te', name: 'Telugu' }, { id: 'hi', name: 'Hindi' }, { id: 'en', name: 'English' }]
const TARGET = 95

export function TestsTab({ d }: { d: AgentDetail }) {
  const runs = useRuns(d.agent.id)
  const refresh = useRunsRefresh()
  const { run } = useAction()
  const [langs, setLangs] = useState<Lang[]>(['te', 'hi', 'en'])
  const [groups, setGroups] = useState<string[]>(GROUPS.map((g) => g.code))
  const [progress, setProgress] = useState<{ done: number; total: number; current: string } | null>(null)
  const [problem, setProblem] = useState('')
  const stop = useRef(false)
  const [picked, setPicked] = useState<string | null>(null)
  const shownRun = picked ?? runs.data?.[0]?.id ?? null
  const detail = useRunDetail(shownRun)
  const chosen = SCENARIOS.filter((s) => groups.includes(s.group))
  const total = chosen.length * langs.length

  const go = () => run('tests', async () => {
    setProblem('')
    stop.current = false
    const prompt = await draftPrompt(d.agent.id, d.agent.name)
    const id = await startRun(d.agent.id, d.agent.current_version ?? null, langs, chosen.map((s) => s.id))
    setPicked(id)
    refresh()
    let done = 0
    for (const sc of chosen) {
      for (const lang of langs) {
        if (stop.current) { await finishRun(id, 'stopped'); setProgress(null); refresh(); return }
        setProgress({ done, total, current: `${sc.id}. ${sc.title} (${LANGS.find((l) => l.id === lang)!.name})` })
        const o = await runOne(prompt, sc, lang)
        await saveResult(id, sc, lang, o)
        done++
        // the assistant is off or refused for every request: no point going on
        if (o.error && /not switched on|sign in/i.test(o.error)) { setProblem(o.error); await finishRun(id, 'stopped'); setProgress(null); refresh(); return }
        if (done % 6 === 0) refresh()
      }
    }
    await finishRun(id, 'done')
    setProgress(null)
    refresh()
  })

  const scores = detail.data?.scores ?? []
  return (
    <>
      <section className="part panel" aria-labelledby="tests-h">
        <SectionHead id="tests-h" icon={FlaskConical} title="Scenario tests" tip="Each case: the caller's line is said in the language, the agent's current draft answers, and an independent grader checks the reply against what a good KONU agent does." />
        <p className="muted">108 real situations from KONU's calling spec, in 12 groups. The target is {TARGET}% correct intent, amount, unit and locality in each language before live calls.</p>
        {problem && <Alert tone="warning" title="Tests could not run">{problem}</Alert>}
        <div className="tests-pick top-gap">
          <fieldset><legend>Languages</legend>
            <div className="row">{LANGS.map((l) => (
              <label key={l.id} className="chip-toggle"><input type="checkbox" checked={langs.includes(l.id)} disabled={!!progress} onChange={(e) => setLangs(e.target.checked ? [...langs, l.id] : langs.filter((x) => x !== l.id))} />{l.name}</label>
            ))}</div>
          </fieldset>
          <fieldset><legend>Groups</legend>
            <div className="row">{GROUPS.map((g) => (
              <label key={g.code} className="chip-toggle"><input type="checkbox" checked={groups.includes(g.code)} disabled={!!progress} onChange={(e) => setGroups(e.target.checked ? [...groups, g.code] : groups.filter((x) => x !== g.code))} />{g.name}</label>
            ))}</div>
          </fieldset>
        </div>
        <div className="row top-gap">
          {progress ? (
            <>
              <button type="button" className="btn" onClick={() => { stop.current = true }}><Square size={15} aria-hidden="true" />Stop</button>
              <span className="tests-progress" role="status"><span className="tests-bar"><i style={{ width: `${(progress.done / progress.total) * 100}%` }} /></span><span className="num">{progress.done} of {progress.total}</span><small className="muted">{progress.current}</small></span>
            </>
          ) : (
            <Why why={!total && 'Pick at least one language and group'}>
              <button type="button" className="btn btn-primary" disabled={!total} onClick={() => void go()}><Play size={15} aria-hidden="true" />Run {total} test{total === 1 ? '' : 's'}</button>
            </Why>
          )}
          {!progress && total > 0 && <small className="muted">About {Math.ceil((total * 12) / 60)} minutes. Uses the KONU assistant.</small>}
        </div>
      </section>

      <section className="part panel" aria-labelledby="results-h">
        <SectionHead id="results-h" title="Results" actions={(runs.data?.length ?? 0) > 1 ? (
          <select aria-label="Run" value={shownRun ?? ''} onChange={(e) => setPicked(e.target.value)}>
            {runs.data!.map((r) => <option key={r.id} value={r.id}>{ago(r.started_at)} · {r.languages.join(', ')} · {r.status}</option>)}
          </select>
        ) : null} />
        {runs.isPending ? <Loading rows={2} /> : !shownRun ? <Empty size="inline" icon={FlaskConical} title="No test runs yet" text="Run the scenarios above to see how this agent does in each language." />
          : detail.isPending ? <Loading rows={3} /> : (
            <>
              <div className="kpi-row">{LANGS.filter((l) => scores.some((s) => s.lang === l.id)).map((l) => <LangScore key={l.id} name={l.name} s={scores.find((x) => x.lang === l.id)!} />)}</div>
              <FailList rows={(detail.data?.results ?? []).filter((r) => r.pass === false || r.error)} />
            </>
          )}
      </section>
    </>
  )
}

function LangScore({ name, s }: { name: string; s: ScoreRow }) {
  const overall = pct(s.passed, s.graded)
  const parts = [['Intent', s.intent_ok, s.intent_n], ['Amount', s.amount_ok, s.amount_n], ['Unit', s.unit_ok, s.unit_n], ['Locality', s.locality_ok, s.locality_n]] as const
  return (
    <div className="tile kpi lang-score" data-ok={overall !== null && overall >= TARGET || undefined}>
      <span className="kpi-label">{name}</span>
      <b className="num kpi-value">{overall === null ? '—' : `${overall}%`}</b>
      <small className="kpi-sub">{parts.filter(([, , n]) => n).map(([k, ok, n]) => `${k} ${pct(ok, n)}%`).join(' · ') || `${s.passed} of ${s.graded} passed`}</small>
    </div>
  )
}

function FailList({ rows }: { rows: { scenario_id: number; lang: Lang; caller: string; reply: string | null; verdict: { notes: string } | null; error: string | null }[] }) {
  if (!rows.length) return <p className="all-clear top-gap"><CheckCircle2 size={18} aria-hidden="true" />Every graded case passed.</p>
  return (
    <ul className="fail-list top-gap">
      {rows.map((r) => {
        const sc = SCENARIOS.find((s) => s.id === r.scenario_id)!
        return (
          <li key={`${r.scenario_id}-${r.lang}`}>
            <XCircle size={16} aria-hidden="true" />
            <div>
              <b>{sc.id}. {sc.title} <span className="tag-chip">{r.lang}</span></b>
              <p className="small"><span className="muted">Caller:</span> {r.caller}</p>
              {r.reply && <p className="small"><span className="muted">Agent:</span> {r.reply}</p>}
              <p className="small bad-text">{r.error ?? r.verdict?.notes}</p>
              <p className="small muted">Expected: {sc.expected}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
