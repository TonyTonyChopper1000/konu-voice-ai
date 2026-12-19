# KONU Voice: the AI voice agent console

The control room for KONU's AI voice agents, for incoming calls and outgoing campaigns. n8n places and receives the calls; this console is where agents are set up and where every call, lead and result is kept (Supabase). One workspace, one admin login.

It was built in eight phases (see `docs/build-plan.md`), **all now in:** the database, the sign-in lock, the console shell, Projects, AI agents (list, new-agent wizard, the 8 agent tabs, rehearsal, versions and publishing), the n8n connection (test calls, Numbers & lines, signed edge functions), Conversations, Leads and Incoming calls on real data, Instant leads and Campaigns with a queue the console runs itself, Home, Performance and Usage & cost on live numbers, Integrations and Settings, and (Phase 8) the sign-in screen, motion through the console, the live question box and demo seed data. `docs/qa.md` walks through the acceptance checks.

## Run it

```
cd dashboard
npm install
cp .env.example .env.local   # fill in the two NEXT_PUBLIC_ values
npm run dev
```

`npm run build` makes the site in `dist`. `npm test` runs the app tests; `npm run test:db` runs the database checks on a throwaway local Postgres (needs Postgres 15+ installed).

To look around locally without signing in, add `VITE_DEV_SKIP_AUTH=true` to `.env.local`. It only works in `npm run dev`, never in a build.

## Set up Supabase (once)

1. **Apply the schema.** In the Supabase dashboard open SQL Editor and run each file in `supabase/migrations/` in name order (`…0001_konu_core.sql` through `…0008_settings.sql`). Or with the CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`.
2. **Turn on the sign-up lock.** Authentication, Hooks, add a *Before User Created* hook, type *Postgres*, schema `public`, function `hook_before_user_created`. From then on Supabase refuses to create any account except the allowed one.
3. **Sign-in methods.** Authentication, Sign In / Providers: keep Email on. For Google, turn on Google and paste a Google OAuth client ID and secret (Google Cloud console, OAuth client for a web app, redirect URI `https://<ref>.supabase.co/auth/v1/callback`).
4. **Addresses.** Authentication, URL Configuration: set Site URL to the console's address and add it (and `http://localhost:5173` for local work) to Redirect URLs.
5. **Vercel.** Add the variables in `.env.example`, then redeploy.

Who can get in is decided by `public.allowed_users` in the database (it holds `aiforkokku@gmail.com`). Every table only answers to a signed-in, email-confirmed address on that list; anyone else signed in gets nothing back, and is signed straight out of the console.

## Use real Sarvam voices

The recordings ship with open-source stand-in voices. To switch:

1. Get an API key from the Sarvam dashboard.
2. In Vercel, open this project, then Settings, Environment Variables. Add `SARVAM_API_KEY`.
3. Redeploy.

The build asks Sarvam (Bulbul v3) for every line in `src/data/conversations.json` and replaces the recordings. Lines are kept between builds, so a line that has not changed is not paid for twice. If Sarvam cannot be reached, the stand-in voices stay. Change who speaks with `voices` in the same file. The key is used only while building and never reaches the browser.

## Connect n8n (calls)

1. Make a long random secret (`openssl rand -hex 32`). In Supabase: Edge Functions, Secrets, add `N8N_SHARED_SECRET`. In n8n, save the same value as `KONU_SECRET`.
2. Deploy the functions (needs the Supabase CLI logged in, `npx supabase login`):
   ```
   npx supabase link --project-ref <ref>
   npx supabase functions deploy agent-runtime --no-verify-jwt
   npx supabase functions deploy n8n-events --no-verify-jwt
   npx supabase functions deploy dispatch
   npx supabase functions deploy integrations
   npx supabase functions deploy sheets
   ```
3. In n8n, import `n8n/konu-console-edition.json` and follow `n8n/README.md` (or build your own against `docs/n8n-contract.md`).
4. In the console, open Numbers & lines: check the n8n address, click Check connection, add your KONU numbers, then try a Test call from an agent.

## Claude in the agent builder

Without a key everything works from KONU's seven real-estate templates. With `ANTHROPIC_API_KEY` set in Vercel, `api/agent-ai.js` uses Claude Opus 5.5 to:

- write a new agent's script, facts, rules and capture fields from a description (the wizard),
- change a script from a plain-English instruction (Script tab),
- play the agent in a typed rehearsal (Rehearse, Training → Try it),
- read facts from a brochure page or price sheet photo (Projects → Fill from a photo, Training).

It only answers the signed-in admin, from the console's own address. Server-side refusal fallback is on (`fallbacks: "default"`): if the model declines a request for policy reasons, the API retries it on its default fallback model.

## The question box

It works without any key. `src/lib/ask.ts` counts everyday questions (calls, answered, visits, qualified, new leads, callbacks, hot leads, missed calls, the queue, failures, campaigns, cost; today or yesterday; English, Telugu or Hindi) from the live `home_now()` numbers, and says so when it cannot place one.

To let Claude Haiku 5.5 take the rest, add `ANTHROPIC_API_KEY` and `SUPABASE_PUBLISHABLE_KEY` (the same value as the `NEXT_PUBLIC_` one) in Vercel and redeploy. `api/ask.js` only answers the signed-in admin, and reads today's numbers, the last 7 days and the latest call summaries from Supabase with the admin's own token, so the same access rules apply.

## Sign-in

Signed-out visitors at any address get the sign-in screen (`src/signin/`): a KONU-red panel with voice ribbons that react as you type, a live-call card speaking Telugu, Hindi and English, and the admin-only form (email and password, the user set in Supabase → Authentication → Users; there is no sign-up, Google or magic link). There is no public landing page. It uses `motion`, holds 60 fps, and stands still under reduced motion.

## Demo data

To fill an empty project with something to look at: about 200 leads, 500 calls over 30 days, 3 agents and 2 campaigns, all marked (`demo` tag, `demo` template, `Demo:` names).

```
SEED_DEMO=true SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SECRET_KEY=<service key> npm run seed:demo
SEED_DEMO=true SUPABASE_URL=... SUPABASE_SECRET_KEY=... npm run seed:demo -- --clear
```

Run it from your own machine; it needs the service key, which never goes in the site.

## Where things are

| What | File |
| --- | --- |
| The database: tables, access rules, the 4-line guard, starting data | `supabase/migrations/` |
| The database checks | `supabase/tests/`, `scripts/test-db.sh` |
| Sign-in and the admin check | `src/lib/auth.tsx`, `src/app/SignIn.tsx` |
| Sidebar, top bar, live lines, notifications, ⌘K | `src/app/` |
| Every page and its address | `src/app/routes.tsx`, `src/app/nav.ts` |
| Projects | `src/pages/Projects.tsx` |
| Agents: list, wizard, the 8 tabs, rehearsal | `src/pages/Agents.tsx`, `src/pages/NewAgent.tsx`, `src/pages/agent/` |
| Reading and saving agents and projects | `src/lib/agents.ts` |
| KONU templates, voices | `src/lib/templates.ts`, `src/lib/voices.ts` |
| The agent compiler (shared with the edge function) | `supabase/functions/_shared/compile.ts` |
| What n8n fetches before a call (signed) | `supabase/functions/agent-runtime/` |
| Console → n8n, and n8n → console | `supabase/functions/dispatch/`, `supabase/functions/n8n-events/`, logic in `supabase/functions/_shared/` and `…0004_n8n.sql` |
| The n8n contract | `docs/n8n-contract.md` |
| The n8n workflow (console edition) and its builder | `n8n/konu-console-edition.json`, `n8n/build_workflow.py`, `n8n/README.md` |
| Integrations (catalogue and checks), Settings | `src/pages/Integrations.tsx`, `supabase/functions/_shared/integrations.ts`, `supabase/functions/integrations/`, `src/pages/Settings.tsx` |
| Home, Performance, Usage & cost, charts | `src/pages/Home.tsx`, `src/pages/Performance.tsx`, `src/pages/Usage.tsx`, `src/app/charts.tsx`, data in `src/lib/reports.ts` |
| Instant leads, Campaigns | `src/pages/Instant.tsx`, `src/pages/Campaigns.tsx`, data in `src/lib/queue.ts`, sheet reading in `src/lib/sheet.ts` |
| Numbers & lines, test calls | `src/pages/Numbers.tsx`, `src/app/TestCall.tsx`, `src/lib/calls.ts` |
| Conversations, Leads, Incoming calls | `src/pages/Conversations.tsx`, `src/pages/Leads.tsx`, `src/pages/Incoming.tsx`, shared parts in `src/app/calls.tsx`, data in `src/lib/results.ts` |
| Claude for the agent builder | `api/agent-ai.js`, `src/lib/agentAi.ts` |
| Colours for light and dark | `src/styles/tokens.css` |
| Phone numbers (+91), India time and ₹ | `src/lib/phone.ts`, `src/lib/format.ts` |
| The question box | `src/lib/ask.ts`, `src/lib/dock.ts`, `src/components/Ask.tsx`, `api/ask.js` |
| The sign-in screen | `src/signin/` |
| Motion through the console | `src/styles/motion.css`, `src/app/useSpotlight.ts` |
| Demo seed data | `scripts/seed-demo.mjs` |
| The acceptance checklist | `docs/qa.md` |
| Every key and where it goes (PDF) | `docs/KONU-Voice-keys-checklist.pdf` |
| The sample day the Guide page explains with | `src/data/`, read by `src/data/day.ts` |
| The voice-wave hero at the top of Home | `src/components/Theatre.tsx`, `src/lib/voicewave.ts` |
| The four sample conversations, with English meaning | `src/data/conversations.json` |
| Their summaries, written by Claude Haiku 5.5 from the conversations | `src/data/summaries.json` |
| The recordings, and where each line starts | `public/audio/`, `src/data/audio.json` |
| Makes the recordings | `scripts/voices.mjs` |
| The design prompt this was built from | `docs/design-prompt.md` |

If you change a conversation, its summary and recording need to be made again.

## Security

- Sign-in is locked to one address in four places: the Supabase sign-up hook, the database rules on every table, the console's route guard, and `api/ask.js`, which only answers a valid Supabase token for that address.
- The browser only ever holds the publishable key. The secret key belongs in Vercel and Supabase secrets, never in a file or a `NEXT_PUBLIC_` variable.
- Recordings and brochures live in private storage buckets.
- Integration credentials go in Supabase Vault through `set_integration_secret`; the console can write them but never read them back.

## Voice credits

Telugu stand-ins: [Piper](https://github.com/rhasspy/piper) voices padmavathi and venkatesh (AI4Bharat IndicVoices-R, CC BY 4.0) and google (OpenSLR 66, CC BY-SA 4.0). Hindi stand-ins: [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0).
