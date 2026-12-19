# KONU Voice console: build plan

The full brief is the "KONU Voice Agent Console" build prompt. This file is the plan agreed against it, and where each phase stands.

## Decisions

- **Keep the stack:** Vite, React 19, TypeScript, the app's own router (`src/lib/router.tsx`, now with `:id` parameters), plain CSS with tokens (`src/styles/tokens.css`), lucide icons. No UI kit and no second router.
- **Added:** `@supabase/supabase-js`, `@tanstack/react-query` (server paging, caching, optimistic updates), `jose` (token checks in `api/`), `vitest`. `motion` arrives with the landing page in phase 8.
- **The console keeps the ruled-sheet look** from `docs/design-prompt.md`. The sign-in screen is where the cinematic motion goes; the console has its own quieter motion layer (`src/styles/motion.css`).
- **Secrets:** the browser holds only the publishable key. Calls to n8n go out from Supabase Edge Functions, so the shared n8n secret never reaches the browser.

## Phases

| # | What | State |
|---|---|---|
| 1 | Database, sign-in lock, console shell (sidebar, top bar, live lines, notifications, ⌘K, themes) | **Done** |
| 2 | Projects, agents (list, wizard, the 8 tabs), agent compiler | **Done** |
| 3 | n8n contract: edge functions, signed calls, Realtime, the line guard wired in, test call | **Built**: deploy and wire n8n to finish |
| 4 | Conversations, Leads (pipeline, drawer), Incoming calls | **Done** |
| 5 | Instant leads, Campaigns (lists, scheduler, retries) | **Done** |
| 6 | Performance, Usage & cost, Home command center, notifications | **Done** |
| 7 | Integrations, Settings (DNC, caller memory, notifications) | **Done** |
| 10 | Ads: attribution on every lead, campaign → project in the console, a daily retry policy per source, lists from ad leads, conversions back to Meta and Google, cost per campaign, consent checked at dial time | **Built**: needs the Meta dataset ID and Google Ads customer and conversion action IDs on Integrations |
| 11 | Google Sheets: import a tab into a campaign, call new rows live and write each result back, keep a sheet of every lead | **Built**: connect Google Sheets on Integrations and deploy the `sheets` function |
| 13 | Follow-ups: every lead's next action, automatic follow-up calls, reminders, overdue alerts, pilot numbers | **Done**: WhatsApp reminders are sent once phase 12's sender is in |
| 14a | Requirement-intake template and the 108-scenario test suite (Agent → Tests) | **Done**: runs need the KONU assistant switched on (ANTHROPIC_API_KEY in Vercel) |
| 9 | The voice service (`voice/`): outgoing and incoming calls speak, handover to a person, missed-call call-backs | **Built**: needs the Plivo and Sarvam keys and a server to go live |
| 8 | Sign-in screen (the landing page was removed later), in-app motion, demo seed data, live question box, QA against the acceptance list | **Done** (QA steps that need real calls: `docs/qa.md`) |

## n8n contract (built in phase 3)

**Signing, both ways.** Header `X-Konu-Signature: t=<unix seconds>,n=<nonce>,v1=<hex HMAC-SHA256(N8N_SHARED_SECRET, "<t>.<n>.<raw body>")>`. Rejected when `t` is more than 5 minutes off, or when the nonce was seen before (`webhook_nonces`).

**Console → n8n** (sent by the `dispatch` edge function):
- `POST /webhook/konu/call.start` `{agent_id, lead_id, phone, variables, campaign_id?, dry_run?}`
- `POST /webhook/konu/campaign.control` `{campaign_id, action: start|pause|resume|stop}`
- `POST /webhook/konu/agent.sync` `{agent_id, version}`

**n8n → console** (`n8n-events` edge function): `call.ringing`, `call.answered`, `call.ended`, `call.analyzed`, `lead.created`, `action.done`, `error`. Each is stored once in `webhook_events` under the key `provider_call_id:event`, so a retry from n8n changes nothing.

**Agent compiler** (`agent-runtime` edge function): `GET ?agent_id=&version=`, signed. Returns one runtime payload: script, knowledge, project facts, rules, capture fields, voice config and tools.

**Line guard:** `claim_line(call_id)` takes one of the free lines (at most `settings.max_concurrent_lines`, 4) with `FOR UPDATE SKIP LOCKED`; a 5th dial gets null and goes back to its queue. `release_line` on `call.ended`; `release_stale_lines` frees a line stuck for 15 minutes.

**The existing n8n workflow** is wrapped, not rewritten: it keeps its trigger and gains nodes that post the events above. Its JSON export and the telephony provider it uses are needed before phase 3.

## Phase 2 notes

- **Real estate only.** Every template is a KONU calling job: inbound receptionist, new-lead instant caller, site-visit confirmation, post-visit follow-up, re-engage cold leads, channel-partner outreach, launch and EOI.
- **Versions.** Editing changes the working copy. Publish compiles it (`compileAgent`) and stores `{compiled, source}` as the next `agent_versions` row; callers get the published version. Restore copies an old version's `source` back into the working copy.
- **Compiler.** Fills what it knows at publish time (`{agent_name}`, `{business}`, `{project}` when the agent has one project); n8n fills the lead's variables (`{name}`, `{source}`…) at call time.
- **`agent-runtime`** is written and tested but not deployed yet: it needs `supabase functions deploy agent-runtime --no-verify-jwt` and the `N8N_SHARED_SECRET` secret, done with phase 3.
- **Test call** stays disabled until phase 3 connects n8n. Voice preview uses the browser's own speech and says so.
- **Integrations** (Meta Ads, Google Ads, LinkedIn, YouTube, Instagram, Facebook, Gmail, Outlook, Teams, Calendar…) are planned for phase 7 as cards that ask for keys or OAuth and test the connection server-side; the `integrations` table already accepts any kind.

## Phase 3 notes

- **Contract:** `docs/n8n-contract.md` is the reference for the n8n side (payloads, signing snippets, event table).
- **Decisions in the database:** `start_call` (agent live, DNC, calling window, lead, line) and `apply_call_event` (once-only events: call state, line, lead stage and captured fields, caller memory, notifications, DNC opt-out) are plpgsql, tested in `supabase/tests/access_test.sql`. Only the service role can run them.
- **Edge functions:** `dispatch` (admin only: test call, call, agent.sync, ping), `n8n-events` (signed), `agent-runtime` (signed). Not deployed from here: they need a Supabase access token.
- **Provider-agnostic:** nothing assumes Exotel, Plivo or Twilio. Once the existing workflow export and the provider are known, the n8n side is wrapped to post these events.
- **Numbers** accept landlines and toll-free numbers (`any_e164`), so an incoming call to `040…` finds its agent.
- **Housekeeping:** `konu_housekeeping()` every 5 minutes through pg_cron when it is available (frees stuck lines, forgets old nonces).

## Phase 4 notes

- **Real data only.** Conversations, Leads and Incoming calls read the database. The sample pages they replaced (and their drawers) are gone; Home and Performance still show the sample day until phase 6.
- **Views** (`…0005_results.sql`): `call_feed` (each call with lead, agent and number names, for server-side search and filters), `lead_stage_counts`, `missed_callers` (inbound calls in the last 30 days that did not get through, and whether anyone reached them since). All run as the reader, so the admin-only rules still apply.
- **Conversations:** server paging (50 a page), filters (direction, date, answered/missed/live, outcome, agent, needs review, test calls), search by name, phone or summary, CSV export (up to 5,000 rows, formulas neutralised). The call drawer has the recording (private bucket link or the provider's), summary, captured fields, insights, transcript, reviewed and training flags, notes, call now and do-not-call.
- **Leads:** a pipeline by stage (up to 100 per column, newest first, hot first) or a paged list; add a lead; the drawer edits stage, hot, name, owner, project and next step (times entered in IST), shows calls and the timeline, takes notes, and can call now, open WhatsApp or set do-not-call.
- **Incoming calls:** which number goes to which agent, callbacks owed (late ones in red), callers who did not get through with one-click call back, and All / Open / Resolved inbound calls (resolved = reviewed).
- **Call now** everywhere goes through `dispatch`, so DNC, the calling window and the 4-line limit still apply.

## Phase 5 notes

- **The queue lives in the database** (`…0006_queue.sql`): `enqueue_instant` (source → agent, callbacks, sources switched off), `pick_dials` (instant first, callbacks first of all, then campaigns within their window and share of the lines; `FOR UPDATE SKIP LOCKED` so two ticks never take the same item), `after_dial` (done / retry at the next delay / given up; campaign completes and notifies), `launch_campaign`, `stop_campaign`, `create_campaign_list` (E.164, repeats, bad numbers and DNC counted), `create_list_from_leads`, plus the `campaign_progress` and `instant_feed` views.
- **Event-driven dialler:** `n8n-events` dials after `lead.created`, `call.ended`, `error` and `whatsapp.in`; `tick` (from n8n every 15 minutes, or the console after launching a campaign or a manual retry) picks up whatever came due.
- **n8n console edition** (`n8n/`): rebuilt from the original workflow's useful parts; its own tables, queue and dispatcher are gone. See `n8n/README.md` for what moved where and the voice-service contract.
- **Uploads:** CSV (comma, semicolon or tab) or .xlsx, read in the browser; the phone column is guessed from the header or the values; other columns become call variables.

## Phase 6 notes

- **Numbers from the database** (`…0007_reports.sql`): `report(from, to)` returns totals with the previous equal period, a row per India day, answer rate per calling hour (8:00–21:00), outcomes, agents, campaigns and lead sources (how far leads that arrived in the period have got). `home_now()` returns today so far against yesterday at the same time, and what needs someone. Both run as the reader. Test calls never count.
- **Cost:** the provider's `cost_inr` when n8n sends it, else the rates on Usage & cost (₹/min telephony + ₹/min voice + ₹ per answered call). Cost per lead, qualified lead and site visit follow.
- **Charts:** single hue (the accent blue, checked against both surfaces), rounded data ends, 2px gaps, a tooltip on hover and keyboard focus, and a table view for each chart.
- **Home** keeps the voice-wave hero, then today's numbers, *Needs you* (overdue callbacks, hot leads not called in 2 days, missed callers, a late instant queue, unreviewed calls, n8n failures, no live agent), the 4 lines, running campaigns and the latest calls.
- **Bell:** `morning_brief()` at 09:01 IST through pg_cron posts yesterday's numbers, and an *agent struggling* note for an agent whose answered calls mostly ended badly (at least 5).
- The sample-day Home and Analytics pages are gone. The question box (Ask) still answers from the sample day; it moves to live data with phase 8.

## Phase 7 notes

- **Integrations** (`supabase/functions/_shared/integrations.ts`, one catalogue for the page and the server): Meta Ads, Facebook Page, Instagram, Google Ads, YouTube, LinkedIn, WhatsApp Business, Gmail, Outlook, Slack, Google Calendar, Microsoft Teams, Zoho CRM, Exotel, Twilio, Plivo, Sarvam, Claude, n8n. Enable asks for the keys; `save_integration` stores non-secret settings in `config` and the keys as one JSON in Vault (merged, so changing one key keeps the rest); the `integrations` edge function then checks with the provider itself (a read-only call: the ad account name, the mailbox address, the organisation…) and records Connected or the provider's own error. The browser never gets keys back. Google and Microsoft use refresh-token / app credentials pasted in; a full "Sign in with Google" redirect flow can replace that later.
- **Settings:** calling window, Sundays, lines in use (1–4), quiet hours, business name, default language; recording notice and AI disclosure; recording link retention (nightly `apply_retention`); which notifications reach the bell (enforced by a trigger, so a muted kind is never created); caller memory on/off and forgetting one caller; the do-not-call list (search, add, remove, CSV upload and export); the rules every agent follows; who can sign in (read-only).

## Phase 8 notes

- **Landing page** (`src/landing/`, redesigned twice after review): a full-screen KONU red hero with a huge greeting cycling Telugu, Hindi and English, a live call playing out on a phone card (waveform, timer, chat bubbles, "Site visit booked"), and a voice wave across the bottom; a dark section with the four steps from enquiry to visit; the console tilting flat on scroll; big Telugu, Hindi and English tiles to hear; a red closing band. Little copy. Lazy-loaded; LCP about 1 s; 60 fps; still under reduced motion. Sign in opens a split-screen email-and-password sign-in with voice waves, in place (Google and magic-link sign-in removed).
- **In the console:** KPI numbers tick up; live line slots and live status badges pulse; toasts slide in; skeletons shimmer; leads can be dragged between pipeline columns (moved at once, saved, put back with an error if saving fails; the drawer's stage menu stays the keyboard way); the call player has a waveform strip that fills as it plays and seeks on click. All of it respects reduced motion.
- **Question box:** counted from live `home_now()`; the rest goes to Claude with live facts read under the admin's token.
- **Demo seed:** `scripts/seed-demo.mjs` behind `SEED_DEMO=true`, with `--clear`. Checked by loading its rows into the migrated test database, where `report()` reads them back.
- Removed the sample-day modules the question box was the last user of (`lib/live`, `lib/focus`, `lib/time`, `lib/motion`, `components/Live`, `components/Together`).

## After phase 8

- **The public landing page is gone.** Signed-out visitors get the sign-in screen at any address (`src/signin/`): voice ribbons that swell as you type and surge while signing in, a glass live-call card cycling Telugu, Hindi and English lines, a greeting in all three, a Caps Lock warning, and a form that shakes on a refused sign-in. The drifting background light is drawn with gradients rather than a blur filter, which keeps it at 60 fps.
- **Console motion layer** (`src/styles/motion.css`): page changes fade with a short lift (view transitions on `main` only); titles, sections, cards, tiles, table rows and kanban cards arrive one after another; the sidebar highlight slides on a spring; cards lift with a light that follows the pointer (`src/app/useSpotlight.ts`); buttons press in; popups move on springs. The Home voice wave fades at both ends, shows who is speaking, and pauses off screen. All skipped under reduced motion.

## Phase 9 notes: the voice service

- **Where:** `voice/`, a small Node service KONU runs on its own server (Docker; Lightsail Mumbai is enough for 4 lines). Plivo streams each call's audio to it over a websocket. Sarvam recognises speech (Saarika) and speaks (Bulbul); the agent thinks with Sarvam's chat model, or Claude with `BRAIN=anthropic`. The provider, speech and model each sit behind a small interface, so Exotel or Twilio can be added beside Plivo.
- **Same contract:** n8n starts outgoing calls exactly as before (`POST /calls/start`), and the end and the tools go to n8n's existing webhooks. Incoming calls use the console's existing inbound `call.ringing`. Only small n8n changes were needed: the `KONU_VOICE_URL` variable, and falling back to the call's `context` for incoming calls.
- **Database (`…0009_voice.sql`):** `queue_missed_call` puts an incoming caller who never got through on the instant queue as a call-back (Settings switch, on by default; DNC respected). `flag_failed_handover` notifies the admin when a handover did not connect, and gives the lead the person tried as its owner and a next step. New notification kind `handover_failed`.
- **Console:** Integrations → *KONU voice service* (address + key, with a live check); Settings → *Call back missed incoming calls*, and the *Handover did not connect* notification.
- **Tested:** 42 service tests (whole calls against fakes: barge-in, tools, booking, handover and its fallback, language switch, failures), the database checks, and a load test: 24 calls pushed at once, never more than 4 at a time, every call reported. The service adds about 2 ms to each turn, on top of the speech and model APIs.
- **Not yet tested against Plivo and Sarvam:** no keys were available. The first real test call is the acceptance step (`docs/qa.md` §9).

## UI polish pass (before the client demo)

- **Motion is reduced, not removed.** `html[data-motion]` is `full`, `reduced` or `off`, from Settings → Appearance (stored on the device) or, by default, the device's own setting. A device that asks for less motion gets the gentle mode (fades, loops 3× slower, canvases at a quarter speed with no sparks), not a frozen screen. Off stops everything. `src/lib/motionPref.ts`, `src/styles/motion.css`.
- **One set of tokens and shared parts** (`src/styles/polish.css`, `src/app/kit.tsx`): spacing scale, page padding 32/24/16, 40px filter controls, 28/34 page titles, tabular numbers; Alert, SectionHead, InfoTip, Why (disabled with a reason), DateRange, MoreFilters, NotFound; KPI cards always three rows; empty states centred in the rest of the screen.
- **No internal names in the UI:** no n8n, Supabase, Claude, Vault or `allowed_users`. The calling-engine connection moved from Numbers & lines to Settings → Advanced (collapsed); Numbers & lines shows a status chip.
- **Shell:** Ask is an overlay drawer; top bar controls 36px; avatar menu with name, Guide, Settings, theme, Sign out; sidebar footer with the signed-in user; icon rail with tooltips at 1025–1280px; on phones a logo in the top bar and a bottom tab bar.
- **Pages:** Settings in tabs (Calling rules, Scripts & recordings, Notifications, Caller memory, Do-not-call, Agent rules, Access, Appearance, Advanced) with the save bar; Integrations with brand marks (Simple Icons where available, brand-coloured monograms otherwise), search and category tabs; date-range picker on Performance and Usage; Home hero bound to the real lines.
- **Checked:** every page at 1440, 1024, 768 and 390, light and dark, no horizontal scroll; axe-core finds no WCAG A/AA or best-practice problems on Home (light, dark, phone) and Sign-in.

## Phase 14a notes: intake template and scenario tests

- **Requirement intake** (`src/lib/templates.ts`): a new template that follows the KONU intake script (confirm, category, transaction, location, budget, purpose, funding, category details, timeline, follow-up time, close), with its capture fields; every choice accepts "pending", and lead temperature is set hot / warm / cold by rule.
- **108 scenarios** (`src/data/scenarios.ts`): the spec's 12 groups of 9, each with a caller line, the expected behaviour and the checks that apply (intent, amount, unit, locality).
- **Agent → Tests**: pick languages and groups and run. Per case the browser makes three short calls to `api/agent-ai`: `say_as` (the line in Telugu, Hindi or English), `chat` (the agent's draft answers, as in Rehearse) and `judge` (an independent grade). Test calls have their own rate allowance. Results go to `scenario_runs` / `scenario_results` (`…0010_scenarios.sql`), scored per language by the `scenario_scores` view against the 95% target, with every failure listed with the reason.

## Phase 13 notes: follow-ups

- **`follow_ups`** (`…0011_follow_ups.sql`): one open follow-up per lead and kind (callback, handover, visit confirmation, visit reminder, after-visit call, nurture, price change, manual), with channel call / WhatsApp / task and a due time.
- **Planned by the database:** a visit booked → a WhatsApp confirmation now and a reminder the day before; visited → reminders stop and a feedback call the next morning at 11:00 IST; a next step with a time (a callback, a failed handover) → a task; no contact for `nurture_after_days` (30) → a nurture call. Booked, lost or do-not-call → every open follow-up is cancelled, including calls already on the queue.
- **`run_follow_ups()`** runs with the 5-minute housekeeping: due calls go on the instant queue (reason `follow_up:<kind>`, dialled inside the calling window) and are marked done when the queue item finishes; anything an hour overdue reaches the bell once (`follow_up_overdue`).
- **`pilot_metrics(day)`**: connected calls, qualified needs, visits booked and attended, opt-outs, failed handovers and overdue callbacks. Weekly cost by campaign is on Usage & cost.
- **Follow-ups page:** Overdue / Today / Upcoming, with call now, +1 h, tomorrow 11:00, done and cancel; add a follow-up for any lead; today's pilot numbers on top.

## Phase 11 notes: Google Sheets

- **Integration** (`google_sheets` in `_shared/integrations.ts`): a service-account JSON key (recommended; share each sheet with its `client_email` as Editor) or an OAuth client + refresh token with the spreadsheets scope. The check signs in and, given a test sheet link, opens it. Tokens are made on the server (`_shared/google.ts`, RS256 with Web Crypto); the key stays in Vault.
- **Import:** New campaign → *Google Sheet*: paste the link, pick the tab, read rows; the same column mapping and checks as a CSV upload.
- **Live sync** (`sheet_syncs`, `sheet_rows` in `…0012_sheets.sql`; Instant leads → Google Sheets): each new row with a phone becomes `lead.created` (source `sheet`, ref `sheet:<sync>:<row>`, so a row is never added twice) and is dialled like a form lead, inside the window. Rows after the last one with a phone wait for the next run, in case someone is typing. Results (stage, outcome, summary, next action, last contact, India time) go to five *KONU* columns right of the sheet's own, whenever the lead changes (`sheet_rows_to_write`). Bad numbers are marked *Not called* with the reason.
- **Export:** a tab is replaced with every lead, their latest call and a column per captured field, when anything changed (`sheet_lead_results` view).
- **When it runs:** on every engine tick (n8n, every few minutes) before the dialler, and from *Sync now*; up to 200 rows per sheet per run. One sheet failing records its error and never stops the others.
- **Deploy:** `npx supabase functions deploy sheets` (and redeploy `n8n-events` and `integrations`).

## Phase 10 notes: ad-driven outbound

- **Attribution** (`…0013_ads.sql`): `lead.created` takes `attribution` {platform, campaign_id, campaign_name, adset_id, ad_id, form_id, lead_id, gclid, fbclid, utm_*}. `apply_call_event` now wraps the old handler (`apply_call_event_core`) and calls `attribute_lead`, which keeps the lead's first ad, lists the campaign in `ad_campaigns`, and fills an empty project from the campaign's mapping. n8n's intake lane sends the attribution; the old `PROJECT_BY_CAMPAIGN` Code-node table is gone. Instant leads → *Ad campaigns* sets each campaign's project, and doing so fills the project on that campaign's earlier leads.
- **Speed:** a lead is queued and dialled straight after `lead.created` (the existing path), inside the calling window; outside it, it waits for the window.
- **Retry policy per source:** `lead_sources.retry_policy` is `{"mode": "agent"}` (the agent's delays) or `{"mode": "daily", "days": 4}`: one try on each of the next calling days, at the time of the first try. A requested callback replaces the plan. New Meta sources default to 4 days.
- **Campaigns from ad leads:** New campaign → Leads already here can filter by ad campaign and arrival dates.
- **Conversions:** reaching interested / visit scheduled / visited / booked records `QualifiedLead`, `VisitBooked`, `VisitAttended`, `Booked` (with any earlier milestone not yet sent) in `ad_conversions`. Each engine tick sends them (`_shared/ads.ts`): Meta Conversions API to the dataset (event_id `konu-<id>`, Meta lead id or hashed phone and email, within 7 days), Google Ads `uploadClickConversions` (gclid, else hashed phone and email; one conversion action per milestone; within 90 days). Failures retry up to 5 times; without the keys they wait.
- **Cost per campaign:** spend for the last 30 days is pulled hourly (Meta insights, Google Ads `googleAds:search`) into `ad_spend`. Performance → *Ad campaigns* shows spend, leads, qualified, visits and bookings, with cost per lead, per qualified lead and per visit (`ad_campaign_report`).
- **Consent at dial time:** `start_call` checks permission again, separately from "able to dial" (a valid number not on DNC): an ad lead that did not agree to calls is not dialled, and a campaign marked *Promotional* (people who never enquired) cannot start, or dial, until Settings → Calling confirms the registered 140-series number and DLT.
