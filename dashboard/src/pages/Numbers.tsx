// Numbers & lines: KONU's phone numbers, the 4 lines live, and the connection to n8n.
import { Activity, ArrowDownLeft, ArrowUpRight, CheckCircle2, Hash, Plug, Plus, Trash2, XCircle } from 'lucide-react'
import { useState } from 'react'
import { LineSlots } from '../app/LiveLines'
import { Empty, Failed, Loading } from '../app/states'
import { ConfirmButton, Drawer, Field, SaveBar, Switch, useAction, useDraft, useToast } from '../app/ui'
import { anyE164, deleteNumber, dispatch, saveN8n, saveNumber, useN8n, useNumberList, useRecentEvents, type NumberRow } from '../lib/calls'
import { ago, showDateTime } from '../lib/format'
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
          <p>KONU's phone numbers, the 4 calling lines right now, and the connection to n8n, which places and answers the calls.</p>
        </div>
      </header>
      {!online ? <section className="part"><Empty icon={Hash} title="Not connected" text="Sign in to manage numbers and the n8n connection." /></section> : (
        <>
          <Lines />
          <Connection />
          <Numbers />
          <Events />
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
      <h2 id="lines-h"><Activity size={17} aria-hidden="true" /> Lines <span className="muted">{busy} of {lines.data?.length ?? 4} busy</span></h2>
      {lines.isPending ? <Loading rows={2} /> : lines.isError ? <Failed what="the lines" retry={() => lines.refetch()} /> : <LineSlots lines={lines.data} />}
      <p className="muted small">At most 4 calls run at once, inbound and outbound together. A 5th dial waits in its queue; a 5th incoming caller is told the lines are busy. A line stuck for 15 minutes is freed automatically.</p>
    </section>
  )
}

function Connection() {
  const n8n = useN8n()
  const qc = useQueryClient()
  const toast = useToast()
  const { busy, run } = useAction()
  const start = { enabled: n8n.data?.enabled ?? false, base_url: n8n.data?.config.base_url ?? '', webhook_path: n8n.data?.config.webhook_path ?? '/webhook/konu' }
  const [d, setD, changed] = useDraft(start)
  const save = () => run('save', async () => {
    const base = d.base_url.trim().replace(/\/+$/, '')
    if (base && !base.startsWith('https://')) throw new Error('The n8n address must start with https://')
    await saveN8n({ enabled: d.enabled, config: { ...n8n.data?.config, base_url: base, webhook_path: d.webhook_path.trim() || '/webhook/konu' } })
    await qc.invalidateQueries({ queryKey: ['integrations', 'n8n'] })
  }, 'n8n settings saved')
  const ping = () => run('ping', async () => {
    const r = await dispatch('ping')
    await qc.invalidateQueries({ queryKey: ['integrations', 'n8n'] })
    await qc.invalidateQueries({ queryKey: ['webhook_events'] })
    if (r.ok) toast(`n8n answered in ${r.ms} ms`)
    else throw new Error(r.error ?? 'n8n did not answer')
  })

  if (n8n.isPending) return <section className="part"><Loading rows={3} /></section>
  if (n8n.isError) return <section className="part"><Failed what="the n8n settings" retry={() => n8n.refetch()} /></section>
  const last = n8n.data
  return (
    <section className="part panel" aria-labelledby="n8n-h">
      <h2 id="n8n-h"><Plug size={17} aria-hidden="true" /> n8n connection
        {last?.last_ok_at && !last.last_error ? <span className="badge" data-status="live">Answered {ago(last.last_ok_at)}</span>
          : last?.last_error ? <span className="badge" data-status="paused">Problem</span> : <span className="badge">Not checked</span>}
      </h2>
      <div className="form-grid">
        <Field label="n8n address" hint="Your n8n cloud address, without a path.">{(id) => <input id={id} type="url" value={d.base_url} onChange={(e) => setD({ ...d, base_url: e.target.value })} placeholder="https://konuproptech.app.n8n.cloud" />}</Field>
        <Field label="Webhook path" hint="Where the KONU webhooks live in n8n. Use /webhook-test/konu while testing a workflow in the editor.">{(id) => <input id={id} className="mono" value={d.webhook_path} onChange={(e) => setD({ ...d, webhook_path: e.target.value })} />}</Field>
        <Switch label="Send calls to n8n" hint="Off: nothing is sent, test calls and publishing still work in the console." checked={d.enabled} onChange={(v) => setD({ ...d, enabled: v })} />
        <div className="row">
          <button type="button" className="btn" disabled={busy !== null || changed} onClick={() => void ping()} title={changed ? 'Save first' : undefined}>{busy === 'ping' ? 'Checking…' : 'Check connection'}</button>
        </div>
      </div>
      {last?.last_error && <p className="notice-line bad"><XCircle size={15} aria-hidden="true" /> {last.last_error}</p>}
      <details className="setup">
        <summary>How to connect n8n</summary>
        <ol className="bullets numbered">
          <li>Pick a long random secret (e.g. run <code>openssl rand -hex 32</code>). Save it in Supabase: <code>npx supabase secrets set N8N_SHARED_SECRET=…</code>, and in n8n as a credential or variable named <code>KONU_SECRET</code>.</li>
          <li>Deploy the three edge functions: <code>agent-runtime</code>, <code>n8n-events</code> (both with <code>--no-verify-jwt</code>) and <code>dispatch</code>.</li>
          <li>In n8n, add webhooks for <code>call.start</code>, <code>agent.sync</code> and <code>ping</code> under the path above. Each one checks the <code>X-Konu-Signature</code> header first.</li>
          <li>When the call starts, n8n fetches the agent from <code>runtime_url</code>. As the call goes on, it posts <code>call.ringing</code>, <code>call.answered</code>, <code>call.ended</code> and <code>call.analyzed</code> to <code>events_url</code>, all signed.</li>
          <li>Click Check connection. The full contract, with examples, is in <code>dashboard/docs/n8n-contract.md</code>.</li>
        </ol>
      </details>
      <SaveBar show={changed} busy={busy === 'save'} onSave={() => void save()} onReset={() => setD(start)} />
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
      <div className="row between">
        <h2 id="numbers-h"><Hash size={17} aria-hidden="true" /> Numbers</h2>
        <button type="button" className="btn btn-small" onClick={() => setEditing({ e164: '', label: '', kind: 'landline', inbound_enabled: true })}><Plus size={15} aria-hidden="true" />Add a number</button>
      </div>
      {numbers.isPending ? <Loading rows={2} /> : numbers.isError ? <Failed what="the numbers" retry={() => numbers.refetch()} />
        : numbers.data.length === 0 ? <p className="muted">No numbers yet. Add the KONU number your telephony provider gave you, then pick it on an inbound agent's Job tab.</p> : (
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
            <Field label="Provider" hint="The telephony provider n8n uses for it (Exotel, Plivo, Twilio…).">{(id) => <input id={id} value={editing.provider ?? ''} onChange={(e) => setEditing({ ...editing, provider: e.target.value || null })} />}</Field>
            <Field label="Provider reference" hint="Optional: the provider's id for this number, if n8n needs it.">{(id) => <input id={id} className="mono" value={editing.provider_ref ?? ''} onChange={(e) => setEditing({ ...editing, provider_ref: e.target.value || null })} />}</Field>
            <Switch label="Answer incoming calls" checked={editing.inbound_enabled ?? true} onChange={(v) => setEditing({ ...editing, inbound_enabled: v })} />
          </form>
        </Drawer>
      )}
    </section>
  )
}

function Events() {
  const events = useRecentEvents()
  return (
    <section className="part panel" aria-labelledby="events-h">
      <h2 id="events-h">Recent messages with n8n</h2>
      {events.isPending ? <Loading rows={3} /> : events.isError ? <Failed what="the messages" retry={() => events.refetch()} />
        : events.data.length === 0 ? <p className="muted">Nothing yet. Messages both ways show here: calls sent to n8n, and what n8n reports back.</p> : (
          <table className="table">
            <thead><tr><th>When</th><th>Way</th><th>Message</th><th>Result</th></tr></thead>
            <tbody>
              {events.data.map((e) => (
                <tr key={e.id}>
                  <td title={showDateTime(e.created_at)}>{ago(e.created_at)}</td>
                  <td>{e.direction === 'out' ? <span className="way"><ArrowUpRight size={14} aria-hidden="true" />To n8n</span> : <span className="way"><ArrowDownLeft size={14} aria-hidden="true" />From n8n</span>}</td>
                  <td className="mono">{e.event}{e.attempts > 1 ? ` ×${e.attempts}` : ''}</td>
                  <td>{e.status === 'failed' ? <span className="bad-text"><XCircle size={14} aria-hidden="true" /> {e.error ?? 'Failed'}</span> : <span className="good-text"><CheckCircle2 size={14} aria-hidden="true" /> {e.status}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </section>
  )
}
