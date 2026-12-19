import { useEffect, type RefObject } from 'react'

/** Closes a popover on Escape or a click outside it, and gives focus back to its button. */
export function useDismiss(open: boolean, close: () => void, box: RefObject<HTMLElement | null>, button?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); button?.current?.focus() } }
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (!box.current?.contains(t) && !button?.current?.contains(t)) close()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', down)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', down) }
  }, [open, close, box, button])
}
