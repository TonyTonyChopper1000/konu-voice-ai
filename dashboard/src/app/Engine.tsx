// Settings → Advanced: the connection to the calling engine (the automation workflow that places and answers
// calls) and the recent messages with it. For KONU's developer; the rest of the console only shows its status.
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Plug, XCircle } from 'lucide-react'
import { dispatch, saveN8n, useN8n, useRecentEvents } from '../lib/calls'
import { ago, showDateTime } from '../lib/format'
import { Failed, Loading } from './states'
import { Field, SaveBar, Switch, useAction, useDraft, useToast } from './ui'

export function EngineConnection() {
  const n8n = useN8n()
  const qc = useQueryClient()
  const toast = useToast()
  const { busy, run } = useAction()
  const start = { enabled: n8n.data?.enabled ?? false, base_url: n8n.data?.config.base_url ?? '', webhook_path: n8n.data?.config.webhook_path ?? '/webhook/konu' }
  const [d, setD, changed] = useDraft(start)
  const save = () => run('save', async () => {
    const base = d.base_url.trim().replace(/\/+$/, '')
    if (base && !base.startsWith('https://')) throw new Error('The address must start with https://')
    await saveN8n({ enabled: d.enabled, config: { ...n8n.data?.config, base_url: base, webhook_path: d.webhook_path.trim() || '/webhook/konu' } })
    await qc.invalidateQueries({ queryKey: ['integrations', 'n8n'] })
  }, 'Connection settings saved')
  const ping = () => run('ping', async () => {
    const r = await dispatch('ping')
    await qc.invalidateQueries({ queryKey: ['integrations', 'n8n'] })
    await qc.invalidateQueries({ queryKey: ['webhook_events'] })
    if (r.ok) toast(`The calling engine answered in ${r.ms} ms`)
    else throw new Error('The calling engine did not answer. Check the address and try again.')
  })

  if (n8n.isPending) return <section className="part"><Loading rows={3} /></section>
  if (n8n.isError) return <section className="part"><Failed what="the connection settings" retry={() => n8n.refetch()} /></section>
  const last = n8n.data
  return (
    <section className="part panel" aria-labelledby="engine-h">
      <h2 id="engine-h"><Plug size={17} aria-hidden="true" /> Calling engine connection
        {last?.last_ok_at && !last.last_error ? <span className="badge" data-status="live">Answered {ago(last.last_ok_at)}</span>
          : last?.last_error ? <span className="badge" data-status="paused">Problem</span> : <span className="badge">Not checked</span>}
      </h2>
      <div className="form-grid">
        <Field label="Engine address" hint="The automation server's address, without a path.">{(id) => <input id={id} type="url" value={d.base_url} onChange={(e) => setD({ ...d, base_url: e.target.value })} placeholder="https://your-automation-server" />}</Field>
        <Field label="Webhook path" hint="Where the KONU webhooks live. Use /webhook-test/konu while testing a workflow.">{(id) => <input id={id} className="mono" value={d.webhook_path} onChange={(e) => setD({ ...d, webhook_path: e.target.value })} />}</Field>
        <Switch label="Send calls to the calling engine" hint="Off: nothing is sent, test calls and publishing still work in the console." checked={d.enabled} onChange={(v) => setD({ ...d, enabled: v })} />
        <div className="row">
          <button type="button" className="btn" disabled={busy !== null || changed} onClick={() => void ping()} title={changed ? 'Save first' : undefined}>{busy === 'ping' ? 'Checking…' : 'Check connection'}</button>
        </div>
      </div>
      {last?.last_error && <p className="notice-line bad"><XCircle size={15} aria-hidden="true" /> {last.last_error}</p>}
      <details className="setup">
        <summary>How to connect</summary>
        <ol className="bullets numbered">
          <li>Pick a long random secret (for example <code>openssl rand -hex 32</code>) and save it on both sides: in the console's server secrets as <code>N8N_SHARED_SECRET</code>, and in the workflow as <code>KONU_SECRET</code>.</li>
          <li>Make sure the console's three server functions are deployed: <code>agent-runtime</code>, the events function and <code>dispatch</code>.</li>
          <li>In the workflow, add the <code>call.start</code>, <code>agent.sync</code> and <code>ping</code> webhooks under the path above. Each one checks the <code>X-Konu-Signature</code> header first.</li>
          <li>When a call starts, the workflow fetches the agent from <code>runtime_url</code> and reports <code>call.ringing</code>, <code>call.answered</code>, <code>call.ended</code> and <code>call.analyzed</code> to <code>events_url</code>, all signed.</li>
          <li>Click Check connection. The full contract, with examples, is in the project's docs folder.</li>
        </ol>
      </details>
      <SaveBar show={changed} busy={busy === 'save'} onSave={() => void save()} onReset={() => setD(start)} />
    </section>
  )
}

export function EngineEvents() {
  const events = useRecentEvents()
  return (
    <section className="part panel" aria-labelledby="events-h">
      <h2 id="events-h">Recent messages with the calling engine</h2>
      {events.isPending ? <Loading rows={3} /> : events.isError ? <Failed what="the messages" retry={() => events.refetch()} />
        : events.data.length === 0 ? <p className="muted">Nothing yet. Messages both ways show here: calls sent out, and what comes back.</p> : (
          <table className="table">
            <thead><tr><th>When</th><th>Way</th><th>Message</th><th>Result</th></tr></thead>
            <tbody>
              {events.data.map((e) => (
                <tr key={e.id}>
                  <td title={showDateTime(e.created_at)}>{ago(e.created_at)}</td>
                  <td>{e.direction === 'out' ? <span className="way"><ArrowUpRight size={14} aria-hidden="true" />Sent</span> : <span className="way"><ArrowDownLeft size={14} aria-hidden="true" />Received</span>}</td>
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
