# KONU n8n workflow: console edition

`konu-console-edition.json` is the n8n side of KONU Voice. Import it into n8n: **Workflows → ⋯ → Import from file**. It is built by `build_workflow.py` (`python3 n8n/build_workflow.py`), so change the script and rebuild rather than editing the JSON by hand.

It replaces "KONU AI calling and lead workflow (lanes K, Ads, Social, 1-10)". That workflow kept its own `va_*` tables, call queue and 4-line limit. Now the **console is the system of record**: it decides who is called, when and on which line. n8n does the work around the call.

## The six lanes

| Lane | Starts from | What it does |
|---|---|---|
| 1. Lead intake | Meta Lead Ads trigger, `POST /webhook/konu/lead/google`, `POST /webhook/konu/lead/web` | Cleans the number (E.164) and sends `lead.created` with its attribution (platform, campaign, ad set, ad, form, lead id, gclid). The console maps each ad campaign to a project (Instant leads → Ad campaigns); the console dedupes, queues and dials straight away. WhatsApp: a pre-call message, or a request for permission if the lead didn't agree to calls. |
| 2. call.start | The console (`POST /webhook/konu/call.start`, signed) | Checks the signature and fetches the agent from `agent-runtime`. Fills `{name}`, `{project}` and the other variables, then `POST https://VOICE_AGENT_URL/calls/start`. If the voice service fails, it answers 502, so the console frees the line and plans the retry. |
| 3. Call ended | The voice service (`POST /webhook/konu/voice/call-ended`, header key) | Sends `call.answered` and `call.ended`, which frees the line and moves retries and campaigns along. A Claude Haiku summary (using the agent's own outcomes and fields) becomes `call.analyzed`. Then a WhatsApp brochure and location if the client agreed, and a WhatsApp alert to a sales rep for a booked visit, a hot or angry client, or a request for a person. |
| 4. In-call tools | The voice service, during the call (header key) | `save-answer` sends `call.fields`, so the lead is updated live. `slots` offers 2 free slots from the reps' Google Calendars and holds them for 10 minutes. `book` creates the Calendar event and tells the console. `transfer` returns the agent's transfer number, or a rep who takes transfers. |
| 5. WhatsApp replies | WhatsApp trigger | Stop words go straight to `whatsapp.in` with intent `stop`, which adds the number to DNC at once and cancels queued calls. Otherwise Claude Haiku reads the intent: a time means a callback at exactly that time, "yes" or a question means call now, anything else goes on the lead's timeline. |
| 6. Timer and checks | Every 15 min, 10:00–19:00 IST; the console's `ping` and `agent.sync` | A signed `tick` dials retries, callbacks and campaign calls that came due in between. |

## What moved into the console

| Was in n8n | Now |
|---|---|
| `va_leads`, `va_calls`, `va_call_queue`, `va_events` | `leads`, `calls`, `instant_queue`, `webhook_events` (console database) |
| `va_pick_queue(4,1)` dispatcher, retry plan, no-answer plan | `pick_dials` and `after_dial`: retry times per agent or campaign, inside the calling window |
| Stop list | The DNC list (from calls, WhatsApp and the console) |
| Lead scoring, statuses | Lead stage, hot flag, outcome, caller memory (Leads, Conversations) |
| Knowledge base webhook (lane K) | Projects and agent Training in the console, compiled into each agent |
| Zoho CRM updates | Not included yet. Leads live in the console; a Zoho sync can be added as an integration (phase 7). |
| Follow-up runner, win back, nurture (lanes 4, 7, 8) | Campaigns (a list from leads by stage), callbacks and the instant queue. Scheduled nurture messages come with the follow-ups work. |
| Daily report, Meta CAPI and Google conversions (lane 11) | Phase 6 (Performance, notifications, morning brief) |
| Social posts (lane 13) | Not included: this workflow is calling only. |
| Visit came / no-show (lane 5) | Set the lead's stage to *Visited* in the console; an n8n hook for the site team can follow. |

## Setup

1. **Variables** (Settings → Variables): set `KONU_SECRET` to the same value as `N8N_SHARED_SECRET` in Supabase, and `KONU_VOICE_URL` to the voice service's address (e.g. `https://voice.konu.in`, see `voice/README.md`). `KONU_SUPABASE_URL` and `KONU_N8N_URL` are optional; the defaults are your project and `https://konuproptech.app.n8n.cloud`. If your plan has no Variables, replace `PASTE_KONU_SECRET` in the Code nodes and `https://VOICE_AGENT_URL` in *Start call* instead.
2. **Credentials:**
   - Header auth for the voice service: name `x-konu-voice-key`, value the server's `VOICE_API_KEY`. On **Start call (voice service)** and on the voice-service webhooks (*Voice: call ended* and the four *Tool* webhooks).
   - Header auth `x-api-key` for Anthropic, on both Claude Haiku nodes.
   - WhatsApp Cloud API.
   - Google Calendar.
   - Facebook Lead Ads.
3. **Replace:**
   - `https://VOICE_AGENT_URL` (only without the `KONU_VOICE_URL` variable)
   - `YOUR_WA_PHONE_NUMBER_ID`
   - `YOUR_GOOGLE_LEAD_FORM_KEY`
   - the reps in every node named `Reps …`
4. **WhatsApp templates** to have approved: `konu_pre_call`, `konu_ask_permission`, `konu_brochure`, `konu_rep_alert`, `konu_stop_confirm`, `konu_callback_confirm`.
5. **Activate** the workflow. The webhooks with header auth (*Voice: call ended* and the four *Tool* webhooks) only register once their header-auth credential is chosen: until then they answer 404, and calls cannot report back. In the console, open Numbers & lines: set the webhook path to `/webhook/konu` and click **Check connection**.
6. In the console, publish an agent from the *New-lead instant caller* template. Then post a test lead to `/webhook/konu/lead/web`:
   ```
   {"name": "Test", "phone": "98xxxxxxxx", "permission_call": true}
   ```
   It should show on Instant leads within seconds.

## What the voice service needs to do

**Start a call.** It receives `POST /calls/start` with:

| Fields | What they are |
|---|---|
| `konu_call_id`, `phone`, `name`, `project`, `reason`, `attempt` | The call and who to call |
| `system_prompt`, `opening_line` | Instructions and first line, variables already filled in |
| `voice`, `language_hint`, `languages`, `behaviour`, `limits` | How to speak and how long the call may run |
| `compliance` | The recording notice and AI disclosure to say |
| `tools`, `capture_schema` | What it may do during the call, and the fields to collect |
| `tool_urls`, `ended_url` | Where to call the tools, and where to post when the call ends |

Answer with its own call id: `{"call_id": "…"}`.

**When the call ends,** post to `ended_url`:

```
{konu_call_id, call_id, pickup: answered|no_answer|busy|switched_off|failed, duration_sec, ended_at, recording_url, transcript: [{role, text, start_s}], wants_person, angry, callback_at}
```

**During the call,** use the tools:

| Tool | Request |
|---|---|
| `save-answer` | `{konu_call_id, fields: {…}}` |
| `slots` | `{konu_call_id}` |
| `book` | `{konu_call_id, slot_id}` |
| `transfer` | `{konu_call_id}` |

Send the header key on all of these.

The service in `voice/` does all of this (see its README). For an **incoming** call it never passes through lane 2, so it adds `context` to the tool requests and the end of the call (outcomes, fields, project, transfer number), and lanes 3 and 4 fall back to it when they have no memory of the call. It reports `call.ringing` and `call.answered` to the console directly (signed), so calls show live while they happen.

## Executions

Lead intake, call ended, tools and WhatsApp replies each use one execution, as before. The timer adds about 36 a day. The old dispatcher's extra runs are gone, because the console now does the dialling. On n8n Cloud's 1,000 a month that suits light traffic; a paid plan or self-hosted n8n is needed for real volume.
