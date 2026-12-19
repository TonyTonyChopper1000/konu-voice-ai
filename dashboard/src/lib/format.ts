// Stored in UTC, shown in India time and rupees.
export const TZ = 'Asia/Kolkata'

const dateTime = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const time = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const paise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 })

const at = (v: string | number | Date) => (v instanceof Date ? v : new Date(v))

export const showDateTime = (v: string | number | Date) => dateTime.format(at(v))
export const showTime = (v: string | number | Date) => time.format(at(v))
export const showDay = (v: string | number | Date) => day.format(at(v))

/** ₹1,23,456 — or with paise for small amounts such as the cost of one call. */
export const inr = (n: number, exact = false) => (exact || Math.abs(n) < 100 ? paise : rupees).format(n)

/** ₹85L, ₹1.2Cr: the way prices are said in India. */
export function inrShort(n: number): string {
  if (Math.abs(n) >= 1e7) return `₹${trim(n / 1e7)}Cr`
  if (Math.abs(n) >= 1e5) return `₹${trim(n / 1e5)}L`
  return rupees.format(n)
}
const trim = (n: number) => (Math.round(n * 100) / 100).toString()

/** 0:42, 12:05, 1:02:09 */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

/** "just now", "5 min ago", "3 h ago", else the date. */
export function ago(v: string | number | Date, now = Date.now()): string {
  const s = Math.round((now - at(v).getTime()) / 1000)
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return showDateTime(v)
}
