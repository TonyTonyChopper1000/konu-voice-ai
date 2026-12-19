# The n8n contract

n8n places and answers the calls. The console decides who may be called, on which line, with which agent, and keeps the record. They talk through three Supabase edge functions. Every message is signed in both directions.

```
console ──dispatch──▶ n8n  /webhook/konu/call.start · agent.sync · ping
n8n ──GET agent-runtime──▶ the agent to run (prompt, voice, tools, fields)
n8n ──POST n8n-events──▶ call.ringing · call.answered · call.ended · call.analyzed · lead.created · action.done · error
```

Addresses (replace `<ref>` with the Supabase project ref, e.g. `xrdrpvcbgctyydamhmnd`):

| What | Address |
|---|---|
| Agent runtime | `https://<ref>.supabase.co/functions/v1/agent-runtime?agent_id=…&version=…` (or `&draft=1`) |
| Events | `https://<ref>.supabase.co/functions/v1/n8n-events` |
| n8n webhooks | `<n8n address><webhook path>/<event>`, set on Numbers & lines. Default `https://konuproptech.app.n8n.cloud/webhook/konu/call.start` |

## Signing

One shared secret, `N8N_SHARED_SECRET` in Supabase and `KONU_SECRET` in n8n.

```
X-Konu-Signature: t=<unix seconds>,n=<random nonce>,v1=<hex HMAC-SHA256(secret, "<t>.<n>.<payload>")>
```

- `payload` is the raw request body for POST. For GET (agent-runtime) it is the query string without the `?`.
- A request is refused if `t` is more than 5 minutes off, or if its nonce was used before.
- The nonce is 8–100 characters of letters, digits, `-` and `_`. A UUID works.

**Signing in n8n (Code node, before an HTTP Request node):**

```js
const crypto = require('crypto');
const secret = $env.KONU_SECRET;            // or a credential / static data
const body = JSON.stringify($json);         // the event object built in the node before; the exact text you will send
const t = Math.floor(Date.now() / 1000);
const n = crypto.randomUUID();
const v1 = crypto.createHmac('sha256', secret).update(`${t}.${n}.${body}`).digest('hex');
return [{ json: { body, signature: `t=${t},n=${n},v1=${v1}` } }];
```

The HTTP Request node then sends `{{$json.body}}` as the raw body (Content-Type `application/json`), with the header `X-Konu-Signature: {{$json.signature}}`. Send the string itself. If n8n re-serialises the body, the signature no longer matches.

For a GET to agent-runtime, sign the query string instead, e.g. `agent_id=…&version=3`, and request `…/agent-runtime?` followed by that same string.

If the Code node cannot load `crypto`, use n8n's **Crypto** node: action *Hmac*, type *SHA256*, encoding *hex*, with the value `{{t}}.{{n}}.{{body}}`.

**Checking in n8n (a Code node in "Run Once for All Items" mode, first after each Webhook):** turn on the Webhook node's *Raw Body* option. Recompute `v1` from the header's `t` and `n` over the raw body, compare, and stop the workflow if they differ or `t` is old.

```js
const crypto = require('crypto');
const h = Object.fromEntries(($input.first().json.headers['x-konu-signature'] || '').split(',').map(p => p.split('=')));
const raw = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8'); // Raw Body option on
const want = crypto.createHmac('sha256', $env.KONU_SECRET).update(`${h.t}.${h.n}.${raw}`).digest('hex');
if (want !== h.v1 || Math.abs(Date.now() / 1000 - Number(h.t)) > 300) throw new Error('bad signature');
return [{ json: JSON.parse(raw) }];
```

## Console → n8n

All are POST with JSON. A 2xx answer means accepted. Anything else, or no answer within 15 s, marks the call failed and frees its line.

### `call.start`

```json
{
  "event": "call.start",
  "call_id": "2f0c…",                    // the console's call id: send it back on every event
  "line_id": 2,
  "agent_id": "a1b2…", "agent_version": 3,
  "lead_id": "c3d4…",                    // null for test calls
  "phone": "+919811111111",              // always E.164
  "variables": { "name": "Ravi", "project": "IRA Moonglade", "source": "meta" },
  "test": false,                         // true: a test call to the admin's phone, uses the draft
  "campaign_id": null,
  "runtime_url": "https://<ref>.supabase.co/functions/v1/agent-runtime?agent_id=a1b2…&version=3",
  "events_url": "https://<ref>.supabase.co/functions/v1/n8n-events",
  "sent_at": "2026-12-19T07:30:00.000Z"
}
```

Answer `{"provider_call_id": "<the telephony provider's id>"}` if you have it already. It lets later events use either id.

What n8n does:
1. Sign a GET to `runtime_url` and fetch the agent.
2. Dial `phone` through the telephony provider, with `payload.system_prompt`, `payload.opening_line` (fill `{name}` and the other `variables`), `payload.voice` and `payload.tools`.
3. Post events as the call goes on.

### `agent.sync`

`{"event": "agent.sync", "agent_id", "version", "runtime_url"}` is sent after each publish. n8n may cache the payload. It can also ignore this and fetch at call time, because the runtime always serves the version asked for.

### `ping`

`{"event": "ping"}`. Answer 200. This is the Check connection button.

## The agent (agent-runtime)

`GET …/agent-runtime?agent_id=…&version=3`, signed. The answer is `{"draft": false, "payload": {...}}`. Main fields of `payload`:

| Field | Use |
|---|---|
| `system_prompt` | The full instructions for the voice model |
| `opening_line` | The first thing said; `{name}` etc. are still to be filled from `variables` |
| `language` | `{primary: "te", also: ["en","hi"], switch_mid_call: true}` |
| `voice` | `{provider, voice_id, language, speed, pitch, ambient, ambient_volume}` |
| `behaviour`, `limits` | Interruption, silence timeout, longest call, wrap-up line |
| `tools` | Function definitions: `save_fields`, `set_outcome`, `mark_dnc`, `end_call`, and optionally `transfer_to_human`, `whatsapp_send`, `book_site_visit`, `webhook_N` |
| `capture.json_schema` | The shape of `extracted` to send back in `call.analyzed` |
| `outcomes` | The allowed `outcome` keys |
| `projects` | Facts, brochure path and location pin per project (for WhatsApp) |
| `compliance` | Recording notice and AI disclosure lines, and the calling window |
| `say_and_end` | When set, say only this and hang up |

The runtime returns 409 if the agent is paused or archived. Do not call then.

## n8n → console (n8n-events)

POST one event per request, signed. Identify the call with `call_id` (from `call.start`) or `provider_call_id`. The answer is `{"ok": true, ...}`. A repeat of an event that already worked answers `{"ok": true, "duplicate": true}` and changes nothing, so retries are safe. If the event could not be applied, the answer is 422 `{"ok": false, "error"}`.

| Event | Body (besides `event` and the call id) | What changes |
|---|---|---|
| `call.ringing` | `at?` | Call ringing, line shows ringing |
| `call.ringing` (incoming) | `direction: "inbound"`, `provider_call_id`, `from`, `to` | Creates the call and the lead, picks the agent on the `to` number, and takes a line. **Answer** `{accept, call_id, agent_id, agent_version, runtime_url, memory}`. If `accept` is false (no agent on that number, or all 4 lines busy), reject or play a busy message. `memory` holds what the caller said last time. |
| `call.answered` | `at?` | In progress, line shows talking |
| `call.ended` | `status?` (`completed`, `no_answer`, `busy`, `failed`, `canceled`), `duration_s?`, `end_reason?`, `recording_url?`, `cost_inr?`, `at?` | Ends the call and frees the line. Updates the lead's last contact and timeline, and moves it to *contacted* if answered. |
| `call.analyzed` | `outcome?`, `summary?`, `transcript?` (`[{speaker, text, lang, start_s, end_s}]`), `extracted?` (capture fields), `insights?`, `recording_path?`, `opt_out?` | Stores the analysis and fills the lead (name and captured fields). Moves the stage (interested, or visit scheduled when `visit_at` or `visit_booked`). Sends notifications (hot lead, visit booked, callback) and updates caller memory. `opt_out: true` adds the number to DNC. |
| `lead.created` | `phone`, `name?`, `email?`, `source?` (`meta`, `google`, `website`, `social`, `whatsapp`, `portal`, `manual`), `source_ref?`, `project_id?` or `project_name?`, `consent?`, `call?` (default true), `ref?` | Creates or updates the lead, then puts it in the instant queue for the agent set for that source (or a live instant caller that takes it), and dials at once if a line is free and the window is open. Answers `{lead_id, queued, queue_id?, reason?}`; `reason` is `no_instant_agent`, `source_off`, `already_queued` or `dnc` when not queued. Without its own `ref`, a lead counts once per phone per hour. |
| `call.fields` | `fields: {…}` | Answers saved live during the call: merged into the call's `extracted` and the lead's captured fields. |
| `whatsapp.in` | `phone`, `text`, `name?`, `intent?` (`stop`, `callback`, `call_now`, `other`), `callback_at?`, `ref?` | Logged on the lead (an unknown number becomes a WhatsApp lead). `stop`, or a message starting with stop / don't call: DNC at once, queued calls cancelled. `callback`: next step and a queued call at `callback_at`. `call_now`: queued now. |
| `tick` | — | Nothing is recorded; dials whatever is due (retries, callbacks, campaigns). Send every 15 minutes or so. |
| `action.done` | `action` (e.g. `whatsapp_brochure`, `site_visit_booked`, `handover`, `handover_failed`), `ok?`, `detail?` | An entry on the lead's timeline. `handover_failed` (with `detail.rep`) also notifies the admin and gives the lead that owner and a next step. |
| `error` | `message`, `workflow?` | A notification for the admin. With a call id, the call fails and its line is freed. |

Phone numbers may arrive in any common form (`98…`, `098…`, `+91 98…`, `040 …`, `1800 …`); they are stored as E.164.

## The queue (phase 5)

The console dials by itself after `lead.created`, `call.ended`, `error` and `whatsapp.in`, and on every `tick`. Each time it takes, while lines are free: instant leads and callbacks that are due (callbacks first), then running campaigns within their own window and share of the lines. Each one arrives at n8n as a normal `call.start` (with `queue_id` or `campaign_id`, `reason` and `variables`).

When a queued call ends without being reached, the next try is planned from the agent's *Retry after* minutes (instant leads) or the campaign's retry delays, up to the most tries; then it is given up. A `call.analyzed` with outcome `callback` and `extracted.callback_at` queues a call at that time.

## The voice service

`voice/` sends `call.ringing` (incoming, as in the table above, and outgoing), `call.answered` and `action.done` straight here, signed with the same secret. The end of each call goes through n8n (`call-ended`), or straight here as `call.ended` if n8n cannot be reached. An incoming call that never got through (busy lines, or the caller gave up while it rang) is queued for a call-back by the database (`queue_missed_call`, Settings → *Call back missed incoming calls*).

## Order and timing

- Send `call.ended` even when nobody answered. It is what frees the line.
- A line still busy after 15 minutes is freed automatically, but that is only a safety net.
- `call.analyzed` may come after `call.ended`, e.g. once the transcript is ready.
- If the voice service does not report ringing or answering separately, send `call.answered` (with `at` = end time minus duration) just before `call.ended` for an answered call: an answered call is what counts as reached.
- The calling window (Settings, default 10:00–19:00 IST, no Sundays) is enforced by the console: `call.start` never arrives outside it, except for test calls.
