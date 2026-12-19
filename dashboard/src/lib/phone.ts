/**
 * Phone numbers are stored in E.164 (+919876543210). This matches public.to_e164 in the
 * database, so the browser and the server agree on what a valid number is.
 */
export function toE164(raw: string | null | undefined): string | null {
  if (!raw) return null
  let d = raw.replace(/[^0-9+]/g, '')
  if (d.startsWith('+')) d = '+' + d.slice(1).replace(/\+/g, '')
  else if (d.startsWith('00')) d = '+' + d.slice(2)
  else {
    d = d.replace(/^0+/, '')
    if (d.length === 10) d = '+91' + d
    else if (d.length === 12 && d.startsWith('91')) d = '+' + d
    else d = '+' + d
  }
  if (!/^\+[1-9][0-9]{7,14}$/.test(d)) return null
  if (d.startsWith('+91') && !/^\+91[6-9][0-9]{9}$/.test(d)) return null
  return d
}

/** +919876543210 → +91 98765 43210 */
export function showPhone(e164: string | null | undefined): string {
  if (!e164) return ''
  const m = /^\+91([0-9]{5})([0-9]{5})$/.exec(e164)
  return m ? `+91 ${m[1]} ${m[2]}` : e164
}
