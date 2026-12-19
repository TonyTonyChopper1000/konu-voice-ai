// Numbers & lines: KONU's phone numbers and the 4 lines live. The calling engine's settings are in Settings → Advanced.
import { Activity, Hash, Plug, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { LineSlots } from '../app/LiveLines'
import { Empty, Failed, Loading } from '../app/states'
import { SectionHead } from '../app/kit'
import { ConfirmButton, Drawer, Field, Switch, useAction } from '../app/ui'
import { anyE164, deleteNumber, saveNumber, useN8n, useNumberList, type NumberRow } from '../lib/calls'
import { showPhone } from '../lib/phone'
import { useLines, useOnline } from '../lib/queries'
import { Link } from '../lib/router'
import { useQueryClient } from '@tanstack/react-query'

const KIND: Record<NumberRow['kind'], string> = { mobile: 'Mobile', landline: 'Landline', toll_free: 'Toll free', virtual: 'Virtual' }

export function NumbersPage() {
  const online = useOnline()
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Numbers & lines</h1>
          <p>KONU's phone numbers and the 4 calling lines right now.</p>
        </div>
        {online && <EngineChip />}
      </header>
      {!online ? <section className="part"><Empty icon={Hash} title="Not connected" text="Sign in to manage numbers." /></section> : (
        <>
          <Lines />
          <Numbers />
        </>
      )}
    </div>
  )
}

function Lines() {
  const lines = useLines()
  const busy = (lines.data ?? []).filter((l) => l.state !== 'idle').length
  return (
    <section className="part panel" aria-labelledby="lines-h">
      <SectionHead id="lines-h" icon={Activity} title="Lines" count={`${busy} of ${lines.data?.length ?? 4} busy`}
        tip="At most 4 calls run at once, inbound and outbound together. A 5th dial waits in its queue; a 5th incoming caller is told the lines are busy. A line stuck for 15 minutes is freed automatically." />
      {lines.isPending ? <Loading rows={2} /> : lines.isError ? <Failed what="the lines" retry={() => lines.refetch()} /> : <LineSlots lines={lines.data} />}
    </section>
  )
}

type Editing = (Partial<NumberRow> & { e164: string; label: string }) | null

function Numbers() {
  const numbers = useNumberList()
  const qc = useQueryClient()
  const { busy, run } = useAction()
  const [editing, setEditing] = useState<Editing>(null)
  const close = () => setEditing(null)
  const save = () => run('save', async () => {
    if (!editing) return
    const e164 = anyE164(editing.e164)
    if (!e164) throw new Error('That is not a valid phone number.')
    if (!editing.label.trim()) throw new Error('Give the number a name, e.g. Main line.')
    await saveNumber({ ...editing, e164, label: editing.label.trim() })
    await qc.invalidateQueries({ queryKey: ['numbers'] })
    close()
  }, 'Number saved')

  return (
    <section className="part panel" aria-labelledby="numbers-h">
      <SectionHead id="numbers-h" icon={Hash} title="Numbers" count={numbers.data?.length}
        actions={numbers.data?.length ? <button type="button" className="btn btn-small" onClick={() => setEditing({ e164: '', label: '', kind: 'landline', inbound_enabled: true })}><Plus size={15} aria-hidden="true" />Add a number</button> : null} />
      {numbers.isPending ? <Loading rows={2} /> : numbers.isError ? <Failed what="the numbers" retry={() => numbers.refetch()} />
        : numbers.data.length === 0 ? <Empty icon={Hash} title="No numbers yet" text="Add the KONU number your telephony provider gave you, then pick it on an inbound agent's Job tab."
            action={<button type="button" className="btn btn-primary" onClick={() => setEditing({ e164: '', label: '', kind: 'landline', inbound_enabled: true })}><Plus size={16} aria-hidden="true" />Add a number</button>} /> : (
          <table className="table">
            <thead><tr><th>Name</th><th>Number</th><th>Type</th><th>Answered by</th><th>Incoming</th><th><span className="sr-only">Edit</span></th></tr></thead>
            <tbody>
              {numbers.data.map((n) => (
                <tr key={n.id}>
                  <td><b>{n.label}</b>{n.provider && <small className="muted"> · {n.provider}</small>}</td>
                  <td className="num">{showPhone(n.e164)}</td>
                  <td>{KIND[n.kind]}</td>
                  <td>{n.agents.length ? n.agents.map((a) => <Link key={a.id} to={`/agents/${a.id}/job`} className="link">{a.name}</Link>) : <span className="warn-text">No agent</span>}</td>
                  <td>{n.inbound_enabled ? <span className="badge" data-status="live">On</span> : <span className="badge">Off</span>}</td>
                  <td className="end"><button type="button" className="btn btn-small" onClick={() => setEditing({ ...n, e164: showPhone(n.e164) })}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {editing && (
        <Drawer title={editing.id ? 'Edit number' : 'Add a number'} onClose={close} foot={
          <div className="row between">
            {editing.id ? <ConfirmButton confirm="Remove this number?" onConfirm={() => void run('del', async () => { await deleteNumber(editing.id!); await qc.invalidateQueries({ queryKey: ['numbers'] }); close() }, 'Number removed')}><Trash2 size={15} aria-hidden="true" />Remove</ConfirmButton> : <span />}
            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void save()}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
          </div>
        }>
          <form className="stack gap" onSubmit={(e) => { e.preventDefault(); void save() }}>
            <Field label="Name">{(id) => <input id={id} value={editing.label} onChange={(e) => setEditing({ ...editing, label: e.target.value })} placeholder="Main line" />}</Field>
            <Field label="Number" hint="Mobile, landline (040…) or toll free (1800…)">{(id) => <input id={id} type="tel" value={editing.e164} onChange={(e) => setEditing({ ...editing, e164: e.target.value })} placeholder="040 1234 5678" />}</Field>
            <Field label="Type">{(id) => (
              <select id={id} value={editing.kind ?? 'landline'} onChange={(e) => setEditing({ ...editing, kind: e.target.value as NumberRow['kind'] })}>
                {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            )}</Field>
            <Field label="Provider" hint="The telephony provider for it (Exotel, Plivo, Twilio…).">{(id) => <input id={id} value={editing.provider ?? ''} onChange={(e) => setEditing({ ...editing, provider: e.target.value || null })} />}</Field>
            <Field label="Provider reference" hint="Optional: the provider's id for this number.">{(id) => <input id={id} className="mono" value={editing.provider_ref ?? ''} onChange={(e) => setEditing({ ...editing, provider_ref: e.target.value || null })} />}</Field>
            <Switch label="Answer incoming calls" checked={editing.inbound_enabled ?? true} onChange={(v) => setEditing({ ...editing, inbound_enabled: v })} />
          </form>
        </Drawer>
      )}
    </section>
  )
}

/** Calling engine: Connected / Problem / Not checked. The settings are in Settings → Advanced. */
function EngineChip() {
  const e = useN8n()
  const state = e.data?.last_error ? 'problem' : e.data?.last_ok_at ? 'ok' : 'unknown'
  return (
    <span className="engine-chip" data-state={state} title="Calling engine settings are in Settings → Advanced">
      <Link to="/settings#advanced"><Plug size={14} aria-hidden="true" /><i aria-hidden="true" />Calling engine: {state === 'ok' ? 'Connected' : state === 'problem' ? 'Problem' : 'Not checked'}</Link>
    </span>
  )
}
