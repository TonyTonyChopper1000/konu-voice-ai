// Small building blocks the console pages share: toasts, a switch, labelled fields, a tag input,
// a side drawer and a confirm button.
import { CheckCircle2, X, XCircle } from 'lucide-react'
import { createPortal } from 'react-dom'
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'

// ---------------------------------------------------------------- toasts

type Toast = { id: number; tone: 'good' | 'bad'; text: string }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const next = useRef(1)
  const push = useCallback((text: string, tone: Toast['tone'] = 'good') => {
    const id = next.current++
    setItems((xs) => [...xs.slice(-3), { id, tone, text }])
    window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), tone === 'bad' ? 7000 : 3500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast" data-tone={t.tone}>
            {t.tone === 'good' ? <CheckCircle2 size={17} aria-hidden="true" /> : <XCircle size={17} aria-hidden="true" />}
            <span>{t.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}><X size={15} /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

export const useToast = () => useContext(ToastCtx)

/** Runs an async change, shows a toast for the result, and tracks whether it is running. */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const run = useCallback(async <T,>(name: string, fn: () => Promise<T>, done?: string): Promise<T | undefined> => {
    setBusy(name)
    try {
      const out = await fn()
      if (done) toast(done)
      return out
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'bad')
      return undefined
    } finally {
      setBusy(null)
    }
  }, [toast])
  return { busy, run }
}

// ---------------------------------------------------------------- inputs

export function Switch({ checked, onChange, label, disabled, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; hint?: string }) {
  const id = useId()
  return (
    <label className="switch" htmlFor={id} data-disabled={disabled || undefined}>
      <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track" aria-hidden="true"><span /></span>
      <span className="switch-text"><span>{label}</span>{hint && <small>{hint}</small>}</span>
    </label>
  )
}

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: (id: string) => ReactNode; wide?: boolean }) {
  const id = useId()
  return (
    <div className={wide ? 'field is-wide' : 'field'}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <small>{hint}</small>}
    </div>
  )
}

/** A list of short strings edited as chips: type and press Enter or comma to add. */
export function TagInput({ id, value, onChange, placeholder }: { id?: string; value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const parts = draft.split(',').map((s) => s.trim()).filter(Boolean).filter((s) => !value.includes(s))
    if (parts.length) onChange([...value, ...parts])
    setDraft('')
  }
  return (
    <div className="tags">
      {value.map((t) => (
        <span key={t} className="tag">{t}<button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}><X size={13} /></button></span>
      ))}
      <input id={id} value={draft} placeholder={value.length ? '' : placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={add}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() }
          else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1))
        }} />
    </div>
  )
}

// ---------------------------------------------------------------- drawer

// Open drawers, newest last: Escape closes only the top one when a drawer opens another.
const openDrawers: symbol[] = []

export function Drawer({ title, onClose, children, foot, wide }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  // Callers often pass a new onClose each render; read the latest without re-running the effect,
  // which would steal focus and reorder the drawer stack.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const me = Symbol('drawer')
    openDrawers.push(me)
    ref.current?.querySelector<HTMLElement>('input, textarea, select, button')?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && openDrawers.at(-1) === me) close.current() }
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('keydown', key); openDrawers.splice(openDrawers.indexOf(me), 1); back?.focus() }
  }, [])
  // A portal: a drawer opened inside an animated section would otherwise be positioned inside that section.
  return createPortal(
    <div className="drawer-wrap">
      <button type="button" className="drawer-scrim" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div ref={ref} className={wide ? 'drawer is-wide' : 'drawer'} role="dialog" aria-modal="true" aria-label={title}>
        <header className="drawer-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </header>
        <div className="drawer-body">{children}</div>
        {foot && <footer className="drawer-foot">{foot}</footer>}
      </div>
    </div>,
    document.querySelector('.app') ?? document.body,
  )
}

/** A button that asks "Sure?" on the first click and acts on the second. */
export function ConfirmButton({ children, confirm, onConfirm, className = 'btn', disabled }: { children: ReactNode; confirm: string; onConfirm: () => void; className?: string; disabled?: boolean }) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const t = window.setTimeout(() => setAsking(false), 4000)
    return () => window.clearTimeout(t)
  }, [asking])
  return (
    <button type="button" className={asking ? `${className} is-danger` : className} disabled={disabled}
      onClick={() => { if (asking) { setAsking(false); onConfirm() } else setAsking(true) }}>
      {asking ? confirm : children}
    </button>
  )
}

/** Keeps a local copy of a value for editing, resetting when the source changes. */
export function useDraft<T>(source: T): [T, (v: T | ((x: T) => T)) => void, boolean] {
  // Compared by value: callers often pass a freshly built object for the same data.
  const key = JSON.stringify(source)
  const [value, setValue] = useState(source)
  const [base, setBase] = useState(key)
  if (base !== key) { setBase(key); setValue(source) }
  return [value, setValue, JSON.stringify(value) !== key]
}

/** Shows while a form has unsaved changes. */
export function SaveBar({ show, busy, onSave, onReset }: { show: boolean; busy: boolean; onSave: () => void; onReset?: () => void }) {
  if (!show) return null
  return (
    <div className="save-bar" role="region" aria-label="Unsaved changes">
      <span>You have unsaved changes</span>
      {onReset && <button type="button" className="btn btn-small" onClick={onReset}>Discard</button>}
      <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={onSave}>{busy ? 'Saving…' : 'Save'}</button>
    </div>
  )
}
