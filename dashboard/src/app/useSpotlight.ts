// A soft light that follows the pointer across cards and tiles. One listener for the whole console:
// it sets --mx and --my on the card under the pointer, and motion.css draws the light from them.
import { useEffect } from 'react'
import { motionLevel } from '../lib/motionPref'

export const SPOT = '.tile, .chart-card, .cards > li, .lead-card, .kpis li, .slots li, .attention'

export function useSpotlight() {
  useEffect(() => {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return
    if (motionLevel() !== 'full') return
    let frame = 0
    let last: PointerEvent | null = null
    const paint = () => {
      frame = 0
      const e = last
      if (!e || !(e.target instanceof Element)) return
      const card = e.target.closest<HTMLElement>(SPOT)
      if (!card) return
      const r = card.getBoundingClientRect()
      card.style.setProperty('--mx', `${e.clientX - r.left}px`)
      card.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    const move = (e: PointerEvent) => { last = e; if (!frame) frame = requestAnimationFrame(paint) }
    document.addEventListener('pointermove', move, { passive: true })
    return () => { document.removeEventListener('pointermove', move); cancelAnimationFrame(frame) }
  }, [])
}
