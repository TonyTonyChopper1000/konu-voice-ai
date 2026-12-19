# KONU voice service

The server that speaks on the phone for KONU Voice. n8n asks it to start a call, Plivo streams the call's audio to it, and it runs the agent: listen (Sarvam Saarika), think (Sarvam chat or Claude), speak (Sarvam Bulbul). At the end it reports the call to n8n, which writes the summary and outcome into the console.

```
console ──call.start──▶ n8n ──POST /calls/start──▶ voice service ──dial──▶ Plivo ──▶ the phone
                                   ▲                    │ ▲
   in-call tools (save-answer,     │                    │ └── audio both ways (websocket)
   slots, book, transfer) ─────────┘                    └── call ended ──▶ n8n ──▶ console
incoming call ──▶ Plivo ──▶ voice service ──signed call.ringing──▶ console (picks the agent, takes a line)
```

## What it does

| | |
|---|---|
| **Outgoing calls** | `POST /calls/start` (header `x-konu-voice-key`) with what n8n's *Build voice request* sends. Answers `{call_id}`, or 429 when the lines are full or too many calls started this minute. n8n then answers 502, and the console frees the line and retries later. |
| **Incoming calls** | Plivo's answer URL for a KONU number. The service sends a signed `call.ringing` to the console, which picks the agent on that number, takes one of the 4 lines and returns the caller's memory. Then it fetches the agent from `agent-runtime` and answers. If every line is busy, the caller hears a short Telugu and English message, and the console queues a call-back (migration 0009). |
| **Live on the console** | `call.ringing` and `call.answered` go straight to the console (signed), so the call shows live on Home, Incoming and the top-bar lines. The end goes to n8n's `call-ended` webhook. If n8n cannot be reached after 3 tries, `call.ended` goes straight to the console, so the line is never left busy. |
| **The conversation** | The agent speaks first: the opening line, then the AI disclosure if the line doesn't already say so, then the recording notice when recording is on. It asks one question at a time and switches language when the caller does. **Barge-in:** it stops talking when the caller talks over it, with sensitivity taken from the agent's *Interruption* setting. If the line goes silent it asks "are you still there?", and then wraps up. It wraps up before the agent's longest call. After 3 failures in a row (speech or model), it promises a call-back and ends. |
| **Tools** | `save_fields` → n8n `save-answer` (the lead updates live). `get_visit_slots` / `book_site_visit` → n8n `slots` / `book` (Google Calendar holds). `mark_dnc` → opt-out, then hang up. `whatsapp_send` → brochure after the call. `set_outcome`, `end_call`. |
| **Handover to a person** | The agent asks permission (per its tool description), then gets the number from n8n's `transfer`. The person hears a short English summary and presses 1 to take the call. If nobody takes it within 25 s, the caller comes back to the agent, which apologises and agrees a call-back time. The console then flags the failed handover, gives the lead an owner and a next step, and the call-back is queued. |
| **Limits** | At most `MAX_LINES` calls at once (never more than 4), and `OUTBOUND_PER_MINUTE` starts per minute, at least 1 s apart. |
| **Privacy** | Recording is off until `RECORD_CALLS=true`. Logs mask phone numbers. Every provider webhook URL carries a per-call token, and incoming calls carry `INBOUND_TOKEN`. |

## Run it

```bash
cd voice
npm install
npm test             # unit and whole-call tests, no network
npm run loadtest     # 24 calls pushed at once with realistic API delays; checks the 4-line limit
npm run build && npm start
```

`npm run dev` runs from source. With `TELEPHONY=fake BRAIN=fake` it runs without any accounts.

## Put it on a server (AWS Lightsail or any small VM)

1. A 1 vCPU / 2 GB instance in Mumbai (ap-south-1) is enough for 4 lines. Open ports 80 and 443 only.
2. Point a name at it, e.g. `voice.konu.in`.
3. Install Docker and Caddy (Caddy gets the TLS certificate by itself):
   ```
   voice.konu.in {
     reverse_proxy 127.0.0.1:8080
   }
   ```
4. Copy `.env.example` to `.env` on the server and fill it in (the keys are listed below).
5. Build and start the container:
   ```bash
   docker build -t konu-voice . && docker run -d --restart unless-stopped --env-file .env -p 127.0.0.1:8080:8080 --name konu-voice konu-voice
   ```
6. `curl https://voice.konu.in/health` should answer `{"ok":true,…}`. The logs list anything missing (`docker logs konu-voice`).

On stop (`docker stop`), the service takes no new calls and waits for calls in progress to finish.

## Connect it

| Where | What |
|---|---|
| **n8n** | Variable `KONU_VOICE_URL` = `https://voice.konu.in`, or replace `https://VOICE_AGENT_URL` in *Start call*. A Header Auth credential with name `x-konu-voice-key` and value `VOICE_API_KEY`, on *Start call*, *Voice: call ended* and the four *Tool* webhooks. Choosing it registers those 5 webhooks (until then they answer 404). Rebuild from `dashboard/n8n/build_workflow.py` and import. |
| **Plivo** | An Application with answer URL `https://voice.konu.in/plivo/inbound?k=<INBOUND_TOKEN>` (POST) and hangup URL `https://voice.konu.in/plivo/inbound-hangup?k=<INBOUND_TOKEN>` (POST). Attach the KONU number to it. Outgoing calls set their own URLs. |
| **Console** | Integrations → *KONU voice service*: the address and `VOICE_API_KEY`. **Check** shows whether it is up and how many lines are in use. Numbers & lines: add the KONU number and assign an agent to it for incoming calls. |

## Keys (all on the server's `.env`, never in the repo or the browser)

| Key | From |
|---|---|
| `VOICE_API_KEY`, `INBOUND_TOKEN` | Make them: `openssl rand -base64 36` |
| `KONU_SECRET` | The same as `N8N_SHARED_SECRET` in Supabase → Edge Functions → Secrets |
| `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `PLIVO_FROM_NUMBER` | Plivo console (India account with business KYC) |
| `SARVAM_API_KEY` | Sarvam dashboard (KONU's own organisation) |
| `ANTHROPIC_API_KEY` | Only with `BRAIN=anthropic` |

Use separate test and production keys, and set low-balance alerts on Plivo and Sarvam to KONU.

## Before calling it production-ready

- **Not yet tested against the real services.** The Plivo and Sarvam requests follow their public APIs, but no key was available while building. On the first test call, check:
  - the dial request and the webhooks' field names (`CallUUID`, `HangupCause`, `DialStatus`, `DialAction`);
  - the Stream messages (`playAudio`, `clearAudio`);
  - Sarvam's `speech-to-text`, `text-to-speech` and `v1/chat/completions` shapes.

  These live in `src/telephony/plivo.ts`, `src/speech.ts` and `src/brain.ts`.
- **Speed.** Each turn waits for speech recognition, the model and the voice, one after another (about 1.2–1.5 s from India). The service itself adds about 2 ms (`npm run loadtest`). Streaming recognition and voice would shorten the wait; that's the next step once the basics are proven on real calls.
- **Load test with real calls.** Run 2 simultaneous test calls (the demo), then 4, and compare the Plivo and Sarvam bills with the call records.
- **Promotional calls** to people who did not enquire need a registered 140-series number and DLT. Standard numbers are for service and incoming calls only.
