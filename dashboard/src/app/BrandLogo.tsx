// Brand marks for the Integrations page. Official SVG paths from Simple Icons where the brand allows it;
// brands that Simple Icons may not carry get a monogram in their brand colour. To use an official file
// instead, add it to MARKS below.
import { siAnthropic, siFacebook, siGmail, siGoogleads, siGooglecalendar, siGooglesheets, siInstagram, siMeta, siWhatsapp, siYoutube, siZoho } from 'simple-icons'

type Mark = { path: string; hex: string } | { mono: string; hex: string }
const MARKS: Record<string, Mark> = {
  meta_ads: siMeta, facebook_page: siFacebook, instagram: siInstagram, google_ads: siGoogleads, youtube: siYoutube,
  whatsapp: siWhatsapp, gmail: siGmail, google_calendar: siGooglecalendar, google_sheets: siGooglesheets, zoho_crm: siZoho,
  anthropic: siAnthropic, n8n: { mono: 'CE', hex: '0B63B6' },
  linkedin: { mono: 'in', hex: '0A66C2' }, outlook: { mono: 'O', hex: '0078D4' }, slack: { mono: 'S', hex: '4A154B' },
  teams: { mono: 'T', hex: '4B53BC' }, exotel: { mono: 'Ex', hex: '1D5FA8' }, twilio: { mono: 'Tw', hex: 'F22F46' },
  plivo: { mono: 'P', hex: '3BB27A' }, sarvam: { mono: 'S', hex: '2F2F2F' }, voice_service: { mono: 'K', hex: 'F4004D' },
}

export function BrandLogo({ kind, name }: { kind: string; name: string }) {
  const m = MARKS[kind] ?? { mono: name.slice(0, 1), hex: '526979' }
  return (
    <span className="brand-logo" style={{ ['--brand' as string]: `#${m.hex}` }} aria-hidden="true">
      {'path' in m ? <svg viewBox="0 0 24 24" width="22" height="22"><path d={m.path} fill="currentColor" /></svg> : <b>{m.mono}</b>}
    </span>
  )
}
