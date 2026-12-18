# KONU Voice Agent dashboard

A dashboard for the KONU AI voice agent: how the day is going, every call, who to follow up, and a question box that answers from the numbers. It shows **sample data** for now. No real person, price or call is in here.

## Run it

```
cd dashboard
npm install
npm run dev
```

`npm run build` makes the site in `dist`.

## Use real Sarvam voices

The recordings ship with open-source stand-in voices. To switch:

1. Get an API key from the Sarvam dashboard.
2. In Vercel, open this project, then Settings, Environment Variables. Add `SARVAM_API_KEY`.
3. Redeploy.

The build asks Sarvam (Bulbul v3) for every line in `src/data/conversations.json` and replaces the recordings. Lines are kept between builds, so a line that has not changed is not paid for twice. If Sarvam cannot be reached, the stand-in voices stay. Change who speaks with `voices` in the same file. The key is used only while building and never reaches the browser.

## The question box

It works without any key. `src/lib/ask.ts` counts the answer from the same data the pages use, and says so when it cannot find one.

To let Claude Haiku 5.5 take the questions it cannot count, add `ANTHROPIC_API_KEY` in the same place as above and redeploy. The key stays on the server, in `api/ask.js`. The site has no login, so anyone with the link could then spend from that key: set a spending limit on it first, or add a login.

## Where things are

| What | File |
| --- | --- |
| The sample day of calls. Every number is counted from this list | `src/data/calls.json`, read by `src/data/day.ts` |
| Who is on the phone now, in the sample | `src/lib/live.ts` |
| The question box | `src/lib/ask.ts`, `src/components/Ask.tsx` |
| The voice waves and live transcript at the top of Today | `src/components/Theatre.tsx`, `src/lib/voicewave.ts` |
| The tiles against yesterday, and the sample week | `src/components/Kpis.tsx`, `src/data/week.ts` |
| The lead panel on Leads (notes stay in the browser) | `src/components/LeadDrawer.tsx` |
| Analytics | `src/pages/Analytics.tsx` |
| The charts | `src/components/charts.tsx` |
| One call: recording, summary, words | `src/components/CallDetail.tsx` |
| The four sample conversations, with English meaning | `src/data/conversations.json` |
| Their summaries, written by Claude Haiku 5.5 from the conversations | `src/data/summaries.json` |
| The recordings, and where each line starts | `public/audio/`, `src/data/audio.json` |
| Makes the recordings | `scripts/voices.mjs` |
| The design prompt this was built from | `docs/design-prompt.md` |

If you change a conversation, its summary and recording need to be made again.

## Before real client data goes in

The site has no login. Anyone with the link can open it. Add one first.

## Voice credits

Telugu stand-ins: [Piper](https://github.com/rhasspy/piper) voices padmavathi and venkatesh (AI4Bharat IndicVoices-R, CC BY 4.0) and google (OpenSLR 66, CC BY-SA 4.0). Hindi stand-ins: [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0).
