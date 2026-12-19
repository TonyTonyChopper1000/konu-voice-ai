# QA against the acceptance list (brief, section 11)

Each line says what is already proven by automated checks, and what you still do by hand on the live
system. The hand steps need real phone calls, so they can only be done with the n8n workflow and the
voice provider live.

Automated checks: `npm test` (app, 131 tests), `npm run test:db` (database rules on a throwaway Postgres),
`npm run build`, `npm run lint`.

## 1. Only aiforkokku@gmail.com can sign in

- **Proven:** `access_test.sql` signs in as another account and reads every table: nothing comes back,
  and every write is refused. The console's own check (`am_i_admin`) and the Vercel functions (`api/_admin.js`)
  refuse any other email. Live: anonymous calls to `save_integration` and the `integrations` function are refused (401).
- **By hand:** enter a different email → "That email cannot sign in"; a wrong password → "Wrong email or password"; any other Supabase account that does get a session → "That account cannot use KONU Voice, so it has been signed out";
  sign in as aiforkokku@gmail.com → the console opens.

## 2. Agent from a template to a real inbound call

- **Proven:** templates and the compiler (`templates.test.ts`, compile tests); publishing and versions
  (`access_test.sql`); `agent-runtime` signature checks; `apply_call_event` turning n8n events into a
  call with transcript, summary, outcome and fields (`access_test.sql`, Phase 3 and 5 blocks).
- **By hand:**
  1. AI agents → New agent → "Inbound receptionist" → choose IRA Moonglade.
  2. Script tab: change the opening line. Knowledge tab: teach one fact ("The clubhouse is 45,000 sq ft").
  3. Test call → your phone → the agent should say the new opening line and know the fact.
  4. Publish, turn on Taking calls, and put the main number on the agent (Numbers & lines).
  5. Call the number from another phone. The call shows in the top-bar lines and on Home → Right now while it is on,
     then in Conversations with transcript, summary, outcome and captured fields.
  - Needs first: the Header Auth credential on the 5 voice and tool webhooks in n8n (see `n8n/README.md`).

## 3. A Meta or form lead is dialled within 30 seconds

- **Proven:** `lead.created` queues the lead and the dialler runs straight after (`access_test.sql`, Phase 5);
  a switched-off source gives `source_off`; DNC numbers are skipped.
- **By hand:** publish an Instant caller agent and switch on its source in Instant leads → Sources. Submit the
  website form (or Meta's lead-ad test tool). Within 30 s the lead is in Instant → Queue, then the phone rings,
  then it moves to Activity with the result. The Speed column shows the seconds from form to first ring.

## 4. A campaign from a CSV

- **Proven:** `pick_dials` never hands out more than the free lines (4 at most, `FOR UPDATE SKIP LOCKED`),
  respects the calling window and Sundays (`next_window`), retries by the policy's delays and stops at
  max attempts, and skips DNC (`access_test.sql`, Phase 5); the sheet reader (`sheet.test.ts`).
- **By hand:** Campaigns → New → upload a CSV of 5–10 numbers including one on the DNC list → launch inside the
  window. Watch Numbers & lines: never more than 4 busy. The DNC number shows "Skipped (DNC)". Unanswered numbers
  come back after the first retry delay. Launch outside the window: nothing dials until it opens.

## 5. Leads move through the kanban; the drawer shows the full timeline

- **Proven:** a stage change lands on the lead timeline (trigger `lead_stage_event`, `access_test.sql`).
- **By hand:** Leads → Pipeline → drag a card to another column (or use the stage menu in the drawer). The toast
  confirms it; reload and it stays. Open the lead: the timeline lists the calls, the stage change and any notes.

## 6. Performance charts match the raw calls table

- **Proven:** `report()` is checked against hand counts in `access_test.sql` (Phase 6); the seeded demo data
  (500 calls) was loaded into the test database and `report()` read back the same totals.
- **By hand:** in the Supabase SQL editor, for today in India time:
  ```sql
  select count(*) calls, count(*) filter (where answered_at is not null) answered
  from calls where not dry_run and queued_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata');
  ```
  The numbers equal Performance → Today (Calls, Answered). Each chart also has a table view to compare.

## 7. The sign-in screen runs at 60 fps and degrades with reduced motion

- **Measured** (headless Chromium, production build, 1440×900 and iPhone 13): 59–60 fps with the p95 frame at 16.8 ms,
  voice ribbons, live-call card and greeting running; LCP about 0.25 s. No horizontal overflow at 390 px, and on a phone
  the whole form fits on the first screen.
- With reduced motion: the ribbons stand still, the card shows its first line and the greeting stays on నమస్కారం.
- **By hand:** open the site signed out on a mid-range laptop and a phone; then turn on "Reduce motion" in the OS and reload.

## 8. The existing n8n workflow still works

- **Proven live** (workflow MZE4fd1dCxDIfLar): `konu/ping`, `agent.sync` and `call.start` answer as expected for
  unsigned calls; `lead/web` accepts a form; `lead/google` checks its key.
- **Outstanding:** the 5 header-auth webhooks (`konu/voice/call-ended`, `konu/tool/{save-answer,slots,book,transfer}`)
  are not registered until their Header Auth credential is set and the workflow republished. Then run
  Numbers & lines → Check connection.

## 9. The voice service speaks (phase 9)

- **Automated:** `cd voice && npm test` (whole calls against fakes) and `npm run loadtest` (24 calls, the 4-line limit, every call reported). Database: the Phase 9 block in `access_test.sql` (busy and missed incoming calls are called back, a failed handover notifies and assigns an owner).
- **By hand, once the server and keys are in place** (`voice/README.md`):
  1. Integrations → *KONU voice service* → Check: "Up · plivo · 0 of 4 lines in use".
  2. Publish an agent with Telugu as its first language. Use **Test call** to your own phone: it rings, the agent says its opening line in Telugu, and the call shows live on Home and the top bar.
  3. Say "Hindi lo matladandi", then something in Hindi: the agent switches to Hindi.
  4. Talk over the agent: it stops within half a second.
  5. Ask for a person: the rep's phone rings, they hear a summary and press 1. Try again with the rep not answering: you are back with the agent, which offers a call-back. The bell shows *Handover did not connect*.
  6. Call the KONU number from another phone: the inbound agent answers, the call is live on Incoming, then shows in Conversations with its transcript, summary, outcome and captured fields.
  7. Make 4 calls busy and call the number: the caller hears the busy message, and Instant leads shows a call-back queued.
- Report live calling and transfers as **untested** until this has been done.

## 10. Scenario tests (phase 14a)

- **Automated:** `src/data/scenarios.test.ts` (108 cases, 12 × 9), the template test, the endpoint tests for `say_as` / `judge`, and the Phase 14a block in `access_test.sql`.
- **By hand** (needs `ANTHROPIC_API_KEY` in Vercel): create an agent from *Requirement intake*, open Tests, run one group in all three languages, then all 108. Target: 95% per language on intent, amount, unit and locality. Fix the script or training for any failure, publish, and run again.

## 12. Ads (phase 10)

- **Automated:** `tests/ads.test.ts` (Meta and Google payloads, hashing, partial failures, retries, skipping old events, spend from both platforms and the hourly limit) and the Phase 10 block in `access_test.sql` (attribution, campaign → project, the 4-day policy, consent at dial time, the promotional block, conversions, the cost report, lists from an ad campaign, and that no other account sees any of it).
- **By hand:** submit a Meta test lead (Lead Ads Testing Tool) that ticks the call permission: it is called within 30 s inside the window and its campaign appears under Instant leads → Ad campaigns; set the project and check the lead. Leave it unanswered: the next try is tomorrow at the same time, for 4 days. Move a lead to *Visit scheduled*: within a tick, Events Manager → Test events shows `QualifiedLead` and `VisitBooked`. After an hour, Performance → Ad campaigns shows spend and cost per lead.

## 11. Google Sheets (phase 11)

- **Automated:** `tests/sheets.test.ts` (token signing verified with a real RSA key; a fake Google: new rows become leads, results written to the right row and only again when the lead changes, a broken sheet does not stop the others, export replaces the tab only on change, the endpoint answers only the admin) and the Phase 11 block in `access_test.sql`.
- **By hand (acceptance):** connect Google Sheets on Integrations with a test sheet link → *Connected*. Instant leads → Connect sheet → *Call new rows* on a Google Form's response sheet. Add a row with your own number inside the calling window: within one tick it is called; after the call the row shows stage, outcome, summary and next step in the *KONU* columns. Add a row with a bad number: it shows *Not called*. Then New campaign → Google Sheet with the same link: the rows load into the mapping.

## Demo data for looking around

`SEED_DEMO=true … npm run seed:demo` adds marked demo rows; `-- --clear` removes them. See the README.
