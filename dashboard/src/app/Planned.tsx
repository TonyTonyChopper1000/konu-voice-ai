import { Construction } from 'lucide-react'
import type { ReactNode } from 'react'

/** A page that is in the plan but not built yet: says what it will hold and when. */
export function Planned({ title, phase, intro, will, children }: { title: string; phase: number; intro: string; will: string[]; children?: ReactNode }) {
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>
      </header>
      {children}
      <section className="planned" aria-labelledby="planned-h">
        <span className="planned-icon" aria-hidden="true"><Construction size={20} /></span>
        <div>
          <h2 id="planned-h">Arrives in phase {phase}</h2>
          <ul>{will.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      </section>
    </div>
  )
}
