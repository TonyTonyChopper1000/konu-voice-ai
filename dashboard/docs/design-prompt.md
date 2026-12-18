# Design prompt: KONU Voice Agent dashboard

Version 5, 18 December 2026. The owner did not like the radar either. The hero is now a **voice wave theatre**: the four sample calls replay one after another as Siri-like voice waves driven by each recording's real loudness, blue when the AI speaks and pink when the client speaks, with the words appearing as chat bubbles in Telugu or Hindi with English underneath. When a call ends, its outcome card shows. Listen with sound plays the real recording in sync. The four funnel numbers sit underneath.

Version 4, 18 December 2026. The owner wanted more features and detail, and a cooler hero than the stream. Changes from version 3:

- **Hero:** a dark "live call centre" radar. Each of the day's calls is a blip at the time it was made; the closer to the glowing core, the further the call got (called, picked up, interested, visit). Visits glow pink with names. A sweep turns, calls drop in from the edge, the AI voices circle the core. Beside it, four glass funnel cards and a live feed. Play the day replays 10 am to now.
- **Tiles under the hero:** six numbers against yesterday with a 7-day sparkline.
- **Calls:** filters for property, voice, score and language, a running total, and CSV export.
- **Leads:** filters and sort, a chance-of-visit bar, and a lead panel with history, next step, copy-ready WhatsApp message and a private note.
- **Analytics page:** last 7 days, best hours, each property's funnel, mood, what held people back, Preeti and Rohit scorecard, talk length against result, languages.

Version 3 notes follow.

Version 3, 18 December 2026. Version 2 was a light blue sky with a 3D arch of calls. The owner found it too plain and empty, and did not want the sky, the 3D arch or that layout. He chose "clean white": white and compact, with clear numbers and charts and only touches of sky blue.

## The job

A dashboard for KONU Proptech's AI voice agent. Two AI callers, Rohit and Preeti, phone property leads in Hyderabad in Telugu, Hindi and English, and book site visits.

**Who opens it.** KONU's sales team and founders, on a laptop or on a phone at a site.

**What they need.** At a glance: how many calls turned into visits, and who is on the phone now. In a minute: what was said on a call, and who to follow up. Anything else: ask, in their own words.

**Not on the site.** How the automations work, setup steps, keys, addresses, phone numbers.

## The idea: one ruled sheet

No floating cards, no shadows, no background picture. The whole page is one white sheet divided by thin rules, like a ledger, and every part carries numbers.

The one bold thing is the hero, **From call to visit**: 34 people called, 21 picked up, 18 still interested, 5 visits booked. It is a living stream across the whole page, as thick as the number of people still in it.

- It pours in when the page opens, and each number counts up as the stream reaches it.
- Real names ride on it. Each person leaves at the step where their call really ended. A booked visit turns pink, with its day and time.
- It bends under the pointer. Point at a name to stop it and read who it is; click to open that call.
- **Play the day** runs 10 am to now in about 20 seconds. The stream starts as a thread and swells as people answer.
- On a phone it runs down the page instead of across.

## Look

| Token | Value | Use |
|---|---|---|
| Paper | `#FFFFFF` | Everything |
| Rule | `#E3EAF0` | Lines between parts |
| Blue | `#2F8FDC` | Picked up, bars, the chosen tab |
| Deep blue | `#0D62A6` | Links, main buttons |
| Pale blue | `#E4F1FB` | The open row, the next step, calls an answer is about |
| Grey | `#BCCBD6` | No answer |
| Ink, soft ink | `#0B2030`, `#526979` | Text |
| KONU pink | `#F4004D` | The logo, and a booked visit. Nothing else |

Blue and pink were tested with the dataviz checker: they stay apart for color-blind readers. Every color also has a word beside it.

**Type.** Schibsted Grotesk, the same font as KONU's main dashboard. Telugu and Hindi use Noto Sans.

## Layout

- **Top bar:** logo, four pages, and the question box, always in reach. Pressing `/` jumps to it.
- **Hero:** full width, at the top of Today.
- **Left:** the charts. **Right, always the same column:** who is on the phone on Today, the chosen call on Calls, and the answer when you ask something.
- **Below:** booked visits by day, call backs, recordings, latest calls.
- On a phone there is one thing at a time, and the question box is behind an Ask button.

## Pages

1. **Today.** From call to visit, calls by the hour, how they ended, by property with every budget on one scale, Preeti and Rohit side by side, live lines, calls at the same time, visits, call backs, four recordings, latest calls.
2. **Calls.** The whole day in a table. Choose a name and the call opens beside it: recording, summary, next step, every word.
3. **Leads.** Four columns from hot to cold.
4. **Guide.** One page for new people.

## Data

- Sample data, marked "Sample data" on every page. Every number is counted from one list of calls, so nothing can disagree.
- Claude Haiku 5.5 wrote the four call summaries from the sample conversations.
- The question box counts. It never guesses.

## Motion

The stream and the live lines keep moving, and one button in the hero stops both. Charts draw once. With reduced motion on, everything starts still, with the final numbers showing, and nothing moves until somebody presses Start motion or Play the day.

## Skills applied

impeccable, interface-design, design-taste-frontend, emil-design-eng, dataviz.

## Done means

- Works from 1920 down to 320 wide with no sideways scroll.
- Every control and every chart works by keyboard.
- Asking works in English, and in common Telugu and Hindi words.
