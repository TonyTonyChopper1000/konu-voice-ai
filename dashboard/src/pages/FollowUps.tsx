// Follow-ups: every lead's next action, overdue first. Calls go out by themselves when due; WhatsApp reminders
// go with the WhatsApp sender; tasks are for a person. Booked, lost and do-not-call leads never appear here.
import { AlarmClock, CalendarClock, Check, MessageCircle, Phone, Plus, User, X } from 'lucide-react'
import { useState } from 'react'
import { CallNow } from '../app/calls'
import { Kpi } from '../app/charts'
import { Why } from '../app/kit'
import { Empty, Failed, Loading } from '../app/states'
import { Drawer, Field, useAction } from '../app/ui'
import { anyE164 } from '../lib/calls'
import { ago, showDateTime } from '../lib/format'
import { addFollowUp, bucket, cancelFollowUp, CHANNEL_NAME, KIND_NAME, markDone, moveFollowUp, tomorrowEleven, useFollowUps, useFollowUpsRefresh, usePilot, type FollowUp } from '../lib/followups'
import { showPhone } from '../lib/phone'
import { useOnline } from '../lib/queries'
import { go } from '../lib/router'
import { supabase } from '../lib/supabase'

const TABS = [{ id: 'overdue', name: 'Overdue' }, { id: 'today', name: 'Today' }, { id: 'upcoming', name: 'Upcoming' }] as const
type Tab = (typeof TABS)[number]['id']
const CHANNEL_ICON = { call: Phone, whatsapp: MessageCircle, task: User }

export function FollowUpsPage() {
  const online = useOnline()
  const list = useFollowUps()
  const pilot = usePilot()
  const [tab, setTab] = useState<Tab | null>(null)
  const [adding, setAdding] = useState(false)
  const rows = list.data ?? []
  const counts = { overdue: 0, today: 0, upcoming: 0 }
  for (const r of rows) counts[bucket(r.due_at)]++
  const shown: Tab = tab ?? (counts.overdue ? 'overdue' : counts.today ? 'today' : 'upcoming')
  const p = pilot.data

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Follow-ups</h1>
          <p>Every lead's next step and when it is due. Agent calls and WhatsApp reminders go out by themselves; tasks are for you or a rep. Booked, lost and do-not-call leads get no more reminders.</p>
        </div>
        {online && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden="true" />Add follow-up</button>}
      </header>
      {!online ? <section className="part"><Empty icon={CalendarClock} title="Not connected" text="Sign in to see follow-ups." /></section> : (
        <>
          <section className="part" aria-label="Today's pilot numbers">
            <div className="kpi-row kpi-seven">
              <Kpi label="Connected calls" value={p?.connected ?? 0} hint="today" />
              <Kpi label="Qualified needs" value={p?.qualified ?? 0} hint="today" />
              <Kpi label="Visits booked" value={p?.bookings ?? 0} hint="today" />
              <Kpi label="Visits attended" value={p?.visits_attended ?? 0} hint="today" />
              <Kpi label="Opt-outs" value={p?.opt_outs ?? 0} hint="today" />
              <Kpi label="Failed handovers" value={p?.failed_handovers ?? 0} hint="today" />
              <Kpi label="Overdue callbacks" value={p?.overdue_callbacks ?? 0} hint="right now" />
            </div>
          </section>
          <div className="toolbar">
            <div className="tabs" role="tablist" aria-label="When">
              {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={shown === t.id} onClick={() => setTab(t.id)}>{t.name}<span className="count">{counts[t.id]}</span></button>)}
            </div>
          </div>
          <section className="part flush">
            {list.isPending ? <Loading rows={5} /> : list.isError ? <Failed what="the follow-ups" retry={() => list.refetch()} />
              : <List rows={rows.filter((r) => bucket(r.due_at) === shown)} tab={shown} />}
          </section>
        </>
      )}
      {adding && <AddFollowUp onClose={() => setAdding(false)} />}
    </div>
  )
}

function List({ rows, tab }: { rows: FollowUp[]; tab: Tab }) {
  const refresh = useFollowUpsRefresh()
  const { busy, run } = useAction()
  if (!rows.length) {
    return tab === 'overdue'
      ? <Empty icon={Check} title="Nothing overdue" text="Every follow-up that came due has been done." />
      : <Empty icon={CalendarClock} title={tab === 'today' ? 'Nothing else due today' : 'Nothing planned yet'} text="Callbacks, visit reminders, after-visit calls and nurture calls appear here as they are planned." />
  }
  return (
    <ul className="fu-list">
      {rows.map((r) => {
        const Icon = CHANNEL_ICON[r.channel]
        const late = tab === 'overdue'
        return (
          <li key={r.id} data-late={late || undefined}>
            <span className="fu-icon" data-channel={r.channel} aria-hidden="true"><Icon size={16} /></span>
            <div className="fu-main">
              <button type="button" className="link" onClick={() => go(`/leads/${r.lead_id}`)}><b>{r.lead?.name || showPhone(r.lead?.phone ?? null)}</b></button>
              <span className="muted small">{KIND_NAME[r.kind] ?? r.kind} · {CHANNEL_NAME[r.channel]}{r.owner ? ` · ${r.owner}` : ''}{r.status === 'queued' ? ' · on the call queue' : ''}</span>
              {r.note && <span className="small">{r.note}</span>}
            </div>
            <time className={`fu-due num ${late ? 'bad-text' : ''}`} title={showDateTime(r.due_at)} dateTime={r.due_at}>{late ? `due ${ago(r.due_at)}` : showDateTime(r.due_at)}</time>
            <div className="fu-actions">
              {r.channel !== 'whatsapp' && r.lead && <CallNow phone={r.lead.phone} leadId={r.lead_id} compact />}
              <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run('later', async () => { await moveFollowUp(r.id, new Date(Date.now() + 3_600_000)); refresh() }, 'Moved by an hour')}><AlarmClock size={14} aria-hidden="true" />+1 h</button>
              <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run('tomorrow', async () => { await moveFollowUp(r.id, tomorrowEleven()); refresh() }, 'Moved to tomorrow 11:00')}>Tomorrow</button>
              <button type="button" className="btn btn-small" disabled={busy !== null} onClick={() => void run('done', async () => { await markDone(r.id); refresh() }, 'Done')}><Check size={14} aria-hidden="true" />Done</button>
              <button type="button" className="icon-btn icon-danger" aria-label="Cancel this follow-up" title="Cancel" disabled={busy !== null} onClick={() => void run('cancel', async () => { await cancelFollowUp(r.id); refresh() }, 'Cancelled')}><X size={16} /></button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function AddFollowUp({ onClose }: { onClose: () => void }) {
  const refresh = useFollowUpsRefresh()
  const { busy, run } = useAction()
  const [phone, setPhone] = useState('')
  const [when, setWhen] = useState(() => { const t = tomorrowEleven(); return new Date(t.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 16) })
  const [note, setNote] = useState('')
  const [channel, setChannel] = useState<'task' | 'call'>('task')
  const save = () => run('add', async () => {
    const p = anyE164(phone)
    if (!p) throw new Error('Enter the lead\'s phone number.')
    const { data, error } = await supabase.from('leads').select('id').eq('phone', p).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new Error('No lead has that number yet. Add the lead first on Leads.')
    await addFollowUp(data.id as string, new Date(`${when}:00+05:30`), note.trim(), channel)
    refresh()
    onClose()
  }, 'Follow-up added')
  return (
    <Drawer title="Add a follow-up" onClose={onClose} foot={
      <div className="row end"><Why why={!phone.trim() && 'Enter the lead\'s phone number'}><button type="button" className="btn btn-primary" disabled={busy !== null || !phone.trim()} onClick={() => void save()}>{busy ? 'Saving…' : 'Add'}</button></Why></div>
    }>
      <div className="stack gap">
        <Field label="Lead's phone">{(id) => <input id={id} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98xxx xxxxx" />}</Field>
        <Field label="When (IST)">{(id) => <input id={id} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />}</Field>
        <fieldset><legend>Who does it</legend>
          <div className="seg"><label><input type="radio" name="fu-ch" checked={channel === 'task'} onChange={() => setChannel('task')} />You or a rep</label><label><input type="radio" name="fu-ch" checked={channel === 'call'} onChange={() => setChannel('call')} />An agent calls</label></div>
        </fieldset>
        <Field label="Note" hint="What to do, e.g. send the floor plan.">{(id) => <input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </div>
    </Drawer>
  )
}
