// Counts a number up to its value when it first shows (and between values after that).
// Works on formatted text such as "58%", "₹1,363" or "41:10": the first number is animated
// and the rest of the text kept. Holds still for reduced motion; screen readers get the final
// value at once.
import { useEffect, useRef, useState } from 'react'
import { motionLevel } from '../lib/motionPref'

const NUM = /-?\d[\d,]*(?:\.\d+)?/

export function splitNumber(text: string): { before: string; n: number; decimals: number; grouped: boolean; after: string } | null {
  const m = NUM.exec(text)
  if (!m) return null
  const raw = m[0]
  const decimals = raw.includes('.') ? raw.split('.')[1].length : 0
  return { before: text.slice(0, m.index), n: Number(raw.replace(/,/g, '')), decimals, grouped: raw.includes(','), after: text.slice(m.index + raw.length) }
}

const still = () => typeof window === 'undefined' || motionLevel() === 'off'

export function Ticker({ value, ms = 900 }: { value: string | number; ms?: number }) {
  const text = String(value)
  const parts = splitNumber(text)
  const ref = useRef<HTMLSpanElement>(null)
  const from = useRef(0)
  const [shown, setShown] = useState(() => (parts && !still() ? 0 : parts?.n ?? 0))

  useEffect(() => {
    if (!parts || still() || text.includes(':')) { setShown(parts?.n ?? 0); return }
    let frame = 0
    let start = 0
    const begin = from.current
    const run = () => {
      const tick = (t: number) => {
        start ||= t
        const k = Math.min(1, (t - start) / ms)
        const eased = 1 - (1 - k) ** 3
        setShown(begin + (parts.n - begin) * eased)
        if (k < 1) frame = requestAnimationFrame(tick)
        else from.current = parts.n
      }
      frame = requestAnimationFrame(tick)
    }
    // Start when it scrolls into view.
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) { run(); return () => cancelAnimationFrame(frame) }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); run() } }, { threshold: 0.4 })
    io.observe(el)
    return () => { io.disconnect(); cancelAnimationFrame(frame) }
  }, [text, ms]) // eslint-disable-line react-hooks/exhaustive-deps -- parts follows text

  if (!parts || text.includes(':')) return <span>{text}</span>
  const n = shown.toFixed(parts.decimals)
  const pretty = parts.grouped ? Number(n).toLocaleString('en-IN', { minimumFractionDigits: parts.decimals, maximumFractionDigits: parts.decimals }) : n
  return (
    <span ref={ref}>
      <span aria-hidden="true">{parts.before}{pretty}{parts.after}</span>
      <span className="sr-only">{text}</span>
    </span>
  )
}
