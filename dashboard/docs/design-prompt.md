# Design prompt: KONU Voice Agent dashboard

Version 2, 17 December 2026. Version 1 explained the plan of the workflow and showed "unavailable" for every number. The owner asked for a working dashboard with sample data instead, then for a question box and a 3D scene. This is the prompt the site was rebuilt from.

## The job

Design and build the dashboard for KONU Proptech's AI voice agent. Two AI callers, Rohit and Preeti, phone property leads in Hyderabad in Telugu, Hindi and English, and book site visits.

**Who opens it.** KONU's sales team and founders, between meetings, on a laptop or on a phone at a site.

**What they need.** In five seconds: how the day is going, and who is on the phone now. In a minute: what was said on a call, and who to follow up. Anything else: ask, in their own words.

**Not on the site.** How the automations work, setup steps, keys, addresses, phone numbers. New people get one short Guide page.

## Data

- Sample data, marked "Sample data" on every page. People, prices and calls are made up.
- Every number is counted from one list of calls, so two parts of the site can never disagree.
- Four sample conversations in natural Hyderabad Telugu and Hindi, with English underneath and a recording of both voices.
- Claude Haiku 5.5 writes the summaries, in the same fields the n8n workflow asks for.
- The question box counts. It never guesses. If it cannot find an answer, it says so.

## The idea: the calling day

Calls go out between morning and evening, so the dashboard opens on the sky over a working day. KONU's three calling lines are strung across it like cables, rising at 7 am and coming down at 7 pm. Each call is a bead on its line, at the minute it was made: pink for a visit booked, blue for picked up, a hollow ring for no answer. Longer calls are bigger beads. Where the day has got to, three pale beads hum for as long as somebody is talking, and signals run down the wire to them.

The scene is also the answer to a question. Ask who booked a visit, and those five beads rise and grow while the rest fade.

That is the one bold thing. Everything around it stays quiet.

## Look

| Token | Value | Use |
|---|---|---|
| Sky | `#8BD3FF` to `#DDF3FF` | The sky, drawn live with slow clouds |
| Daylight | `#F4FAFF` | Page |
| Cloud | `#FFFFFF` | Sheets |
| Signal | `#4DBBFF` | Main button, selected item, live marks |
| Deep sky | `#0A639C` | Links, calls that were picked up |
| Ink | `#08283D` | Text |
| Haze | `#48667B` | Secondary text |
| KONU pink | `#F4004D` | The logo, and a booked visit. Nothing else |

Always light blue, also in the evening. No orange, cream or purple, no gradient text, no glass panels.

**Type.** Schibsted Grotesk, the same font as KONU's main dashboard, so the two read as one product. Headings are bold and set tight. Telugu and Hindi use Noto Sans.

**A call is drawn as two voices on one horizon:** the agent above the line, the client below it.

## Pages

1. **Today.** The calling day in 3D, the question box, who is on the phone now, calls at the same time, four calls to play, how calls ended, visits, call backs.
2. **Calls.** Every call, with filters. Open a recorded one to hear it, read it and see its summary.
3. **Leads.** Who to follow up, closest to buying first, and what happens next.
4. **Guide.** One page for new people.

**Ask** is on every page. It opens beside the page and the page makes room for it. On a phone it fills the screen.

## Motion

- One entrance: the lines are drawn from morning to now, and the beads arrive as the line reaches them.
- After that only live things move: signals, live beads, live lines, clouds. One button stops all of it.
- Pressing something answers within 250 ms. With reduced motion on, everything is still.

## Skills applied

- **impeccable:** Operate mode, the craft floor, and the overdrive rule that a 3D effect must carry the data.
- **interface-design:** domain first, one focal point per page.
- **design-taste-frontend:** plain copy, equal edges, no stock AI look.
- **emil-design-eng, animate, animation-performance:** springs for the beads, only transform and opacity elsewhere, nothing drawn while it is off screen.

## Done means

- Works at 1920, 1440, 1200, 1024, 768, 390 and 320 wide with no sideways scroll.
- Every control works by keyboard with a visible focus ring.
- Without 3D support the same day shows as a flat curve.
- Asking works in English, and in common Telugu and Hindi words.
