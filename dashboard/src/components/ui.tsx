import type { ReactNode } from 'react'
import { resultName, type Result, type Score } from '../data/day'

/** One ruled part of the sheet. */
export function Part({ title, aside, children, className = '' }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`part ${className}`}>
      <header><h2>{title}</h2>{aside}</header>
      {children}
    </section>
  )
}

export const kindOf = (r: Result): 'visit' | 'spoke' | 'missed' => (r === 'visit' ? 'visit' : r === 'none' ? 'missed' : 'spoke')

export function ResultMark({ result }: { result: Result }) {
  return <span className="result"><i data-kind={kindOf(result)} />{resultName(result)}</span>
}

const STEPS: Record<Score, number> = { Cold: 1, Normal: 2, Warm: 3, Hot: 4 }
/** Four steps, filled from cold to hot. */
export function ScoreMark({ score }: { score: Score }) {
  return (
    <span className="score">
      <span aria-hidden="true">{[1, 2, 3, 4].map((n) => <i key={n} data-on={n <= STEPS[score]} />)}</span>
      {score}
    </span>
  )
}

export const Key = () => (
  <ul className="key">
    <li><i data-kind="visit" />Visit booked</li>
    <li><i data-kind="spoke" />Picked up</li>
    <li><i data-kind="missed" />No answer</li>
  </ul>
)
