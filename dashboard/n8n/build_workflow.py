"""Builds n8n/konu-console-edition.json: the KONU n8n workflow, wired to the console.

The console (Supabase) is the system of record and decides who is called and when. This
workflow does the parts n8n is good at: lead intake from ads, the website and WhatsApp; the
bridge to the KONU voice service; the call summary with Claude; WhatsApp messages; Google
Calendar visits; and the tools the voice agent uses during a call.

Run:  python3 n8n/build_workflow.py
"""
import json
import pathlib
import uuid

OUT = pathlib.Path(__file__).with_name('konu-console-edition.json')
NS = uuid.UUID('6b1f8c2e-6a54-4f8e-9a51-0a6f6d0b6c11')
nodes, connections = [], {}


def nid(name):
    return str(uuid.uuid5(NS, name))


def node(name, type_, params, x, y, version=1, **extra):
    n = {'parameters': params, 'id': nid(name), 'name': name, 'type': f'n8n-nodes-base.{type_}', 'typeVersion': version, 'position': [x, y]}
    if type_ in ('webhook', 'whatsAppTrigger', 'facebookLeadAdsTrigger', 'whatsApp', 'emailSend'):
        n['webhookId'] = nid(name + ':hook')
    n.update(extra)
    nodes.append(n)
    return name


def link(a, b, out=0, inp=0):
    outs = connections.setdefault(a, {'main': []})['main']
    while len(outs) <= out:
        outs.append([])
    outs[out].append({'node': b, 'type': 'main', 'index': inp})


def chain(*names):
    for a, b in zip(names, names[1:]):
        link(a, b)


def sticky(name, text, x, y, w=1400, h=520, color=7):
    nodes.append({'parameters': {'content': text, 'height': h, 'width': w, 'color': color}, 'id': nid(name), 'name': name,
                  'type': 'n8n-nodes-base.stickyNote', 'typeVersion': 1, 'position': [x, y]})


# ---------------------------------------------------------------- shared code

KONU = r"""// KONU settings. Set the n8n Variables KONU_SECRET, KONU_SUPABASE_URL and KONU_N8N_URL,
// or replace the placeholders below (search the workflow for PASTE_KONU_SECRET).
const crypto = require('crypto');
const pickVar = (k, d) => { try { if ($vars && $vars[k]) return $vars[k]; } catch (e) {} try { if ($env && $env[k]) return $env[k]; } catch (e) {} return d; };
const KONU = {
  secret: pickVar('KONU_SECRET', 'PASTE_KONU_SECRET'),
  supabase: pickVar('KONU_SUPABASE_URL', 'https://xrdrpvcbgctyydamhmnd.supabase.co'),
  n8n: pickVar('KONU_N8N_URL', 'https://konuproptech.app.n8n.cloud'),
};
const sign = (payload) => {
  const t = Math.floor(Date.now() / 1000); const n = crypto.randomUUID();
  return `t=${t},n=${n},v1=${crypto.createHmac('sha256', KONU.secret).update(`${t}.${n}.${payload}`).digest('hex')}`;
};
const verify = (header, raw) => {
  const h = Object.fromEntries(String(header || '').split(',').map((p) => { const i = p.indexOf('='); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
  if (!h.t || !h.n || !/^[0-9a-f]{64}$/.test(h.v1 || '') || Math.abs(Date.now() / 1000 - Number(h.t)) > 300) return false;
  const want = crypto.createHmac('sha256', KONU.secret).update(`${h.t}.${h.n}.${raw}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(h.v1));
};
// One signed message for the console's n8n-events function.
const toConsole = (obj) => { const body = JSON.stringify(obj); return { url: `${KONU.supabase}/functions/v1/n8n-events`, body, signature: sign(body) }; };
// The call a tool or the voice service refers to: the console's id when it is one, else the voice service's own.
const callRef = (b) => { const id = String(b.konu_call_id || b.call_id || ''); return /^[0-9a-f-]{36}$/i.test(id) ? { call_id: id } : { provider_call_id: id }; };
"""

REPS = r"""// EDIT HERE: sales reps (same list in every node whose name starts with "Reps").
const REPS = [
  { name: 'Sales Rep 1', phone: '+910000000001', calendar_id: 'rep1@example.com', projects: ['*'], can_take_transfers: true },
  { name: 'Sales Rep 2', phone: '+910000000002', calendar_id: 'rep2@example.com', projects: ['*'], can_take_transfers: true },
];
const SITE_HOURS = { start: 10, end: 18, slot_minutes: 60, days_ahead: 3 }; // site visit hours (IST)
const repFor = (project) => REPS.find((r) => r.projects.includes(project)) || REPS.find((r) => r.projects.includes('*')) || REPS[0];
"""

VERIFY = KONU + r"""
// Checks the console's signature over the exact body it sent.
const it = $input.first();
let raw = '';
try { raw = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8'); } catch (e) { raw = JSON.stringify(it.json.body ?? {}); }
const ok = verify((it.json.headers || {})['x-konu-signature'], raw);
let body = {}; try { body = JSON.parse(raw); } catch (e) { body = it.json.body || {}; }
return [{ json: { ok, body } }];
"""


def code(name, js, x, y, each=False, **extra):
    p = {'jsCode': js}
    if each:
        p['mode'] = 'runOnceForEachItem'
    return node(name, 'code', p, x, y, 2, **extra)


def webhook(name, path, x, y, raw=False, header_auth=False, method='POST'):
    p = {'httpMethod': method, 'path': path, 'responseMode': 'responseNode', 'options': {'rawBody': True} if raw else {}}
    if header_auth:
        p['authentication'] = 'headerAuth'
    return node(name, 'webhook', p, x, y, 2)


def respond(name, body_expr, x, y, status=None):
    p = {'respondWith': 'json', 'responseBody': body_expr, 'options': {'responseCode': status} if status else {}}
    return node(name, 'respondToWebhook', p, x, y, 1.1)


def iff(name, expr, x, y):
    return node(name, 'if', {'conditions': {'options': {'caseSensitive': True, 'leftValue': '', 'typeValidation': 'loose', 'version': 2},
        'conditions': [{'id': nid(name + ':c'), 'leftValue': expr, 'rightValue': '', 'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}],
        'combinator': 'and'}, 'options': {}}, x, y, 2)


def send(name, x, y):
    """POSTs the item's signed {url, body, signature} to the console."""
    return node(name, 'httpRequest', {
        'method': 'POST', 'url': '={{ $json.url }}',
        'sendHeaders': True, 'headerParameters': {'parameters': [{'name': 'X-Konu-Signature', 'value': '={{ $json.signature }}'}]},
        'sendBody': True, 'contentType': 'raw', 'rawContentType': 'application/json', 'body': '={{ $json.body }}',
        'options': {'timeout': 30000},
    }, x, y, 4.2, onError='continueRegularOutput', alwaysOutputData=True)


def claude(name, x, y, max_tokens=1200):
    return node(name, 'httpRequest', {
        'method': 'POST', 'url': 'https://api.anthropic.com/v1/messages',
        'authentication': 'genericCredentialType', 'genericAuthType': 'httpHeaderAuth',
        'sendHeaders': True, 'headerParameters': {'parameters': [{'name': 'anthropic-version', 'value': '2023-06-01'}]},
        'sendBody': True, 'specifyBody': 'json',
        'jsonBody': "={{ JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: %d, system: $json.system, messages: [ { role: 'user', content: $json.prompt } ] }) }}" % max_tokens,
        'options': {'timeout': 60000},
    }, x, y, 4.2, onError='continueRegularOutput', alwaysOutputData=True)


def whatsapp(name, recipient, template, params, x, y):
    return node(name, 'whatsApp', {
        'phoneNumberId': 'YOUR_WA_PHONE_NUMBER_ID', 'recipientPhoneNumber': recipient, 'template': template,
        'components': {'component': [{'bodyParameters': {'parameter': [{'text': p} for p in params]}}]},
    }, x, y, 1, onError='continueRegularOutput', alwaysOutputData=True)


X = lambda i: 200 + i * 260  # noqa: E731

# ================================================================ lane 1: lead intake
Y = 0
sticky('Lane 1', '## 1. Lead intake: Meta, Google, website, social\nEvery new lead goes to the console as `lead.created`. The console saves it, dedupes on phone and, if it may be called, '
       'puts it in the instant queue and dials at once (within the calling window; outside it, when the window opens). '
       'With call permission: pre-call WhatsApp. Without: a WhatsApp asking permission; a "yes" reply calls them (lane 5).', 120, Y - 80)
node('Meta Lead Ads', 'facebookLeadAdsTrigger', {'page': {'__rl': True, 'value': '', 'mode': 'list'}, 'form': {'__rl': True, 'value': '', 'mode': 'list'}, 'options': {}}, X(0), Y)
code('Map Meta lead', r"""const j = $json; let f = {};
if (Array.isArray(j.field_data)) { for (const x of j.field_data) f[x.name] = (x.values || [])[0]; } else Object.assign(f, j.data || {}, j);
const pick = (...ks) => { for (const k of ks) if (f[k] !== undefined && f[k] !== '') return f[k]; return ''; };
return { json: { source: 'meta', name: pick('full_name', 'name', 'first_name'), phone: pick('phone_number', 'phone', 'mobile_number', 'mobile'), email: pick('email'),
  campaign: (j.campaign && j.campaign.name) || j.campaign_name || pick('campaign'), project: pick('project', 'which_project', 'project_name'),
  attribution: { platform: 'meta', campaign_id: String((j.campaign && j.campaign.id) || j.campaign_id || ''), campaign_name: (j.campaign && j.campaign.name) || j.campaign_name || '',
    adset_id: String((j.adset && j.adset.id) || j.adset_id || ''), adset_name: (j.adset && j.adset.name) || '', ad_id: String((j.ad && j.ad.id) || j.ad_id || ''),
    form_id: String((j.form && j.form.id) || j.form_id || ''), lead_id: String(j.id || j.leadgen_id || '') },
  ref: 'meta:' + String(j.id || j.leadgen_id || pick('id') || ''), consent_call: pick('okay_to_call_and_whatsapp_me', 'consent', 'permission', 'okay_to_call'),
  consent_whatsapp: pick('okay_to_call_and_whatsapp_me', 'consent', 'permission', 'okay_to_whatsapp') } };""", X(1), Y, each=True)
webhook('Google lead form', 'konu/lead/google', X(0), Y + 180)
iff('Google key valid?', "={{ $json.body && $json.body.google_key === 'YOUR_GOOGLE_LEAD_FORM_KEY' }}", X(1), Y + 180)
respond('Google: 200 OK', '={{ JSON.stringify({ ok: true }) }}', X(2), Y + 120)
respond('Google: 403', '={{ JSON.stringify({ ok: false }) }}', X(2), Y + 260, 403)
code('Map Google lead', r"""const b = $('Google lead form').first().json.body || {}; const f = {};
for (const c of (b.user_column_data || [])) f[(c.column_id || c.column_name || '').toUpperCase()] = c.string_value;
const consent = Object.entries(f).find(([k]) => /CONSENT|PERMISSION|OKAY/.test(k));
return [{ json: { source: 'google', name: f.FULL_NAME || [f.FIRST_NAME, f.LAST_NAME].filter(Boolean).join(' '), phone: f.PHONE_NUMBER || '', email: f.EMAIL || '',
  campaign: String(b.campaign_id || ''), project: f.PROJECT || '', ref: 'google:' + (b.lead_id || ''), gclid: b.gcl_id || b.gclid || '',
  attribution: { platform: 'google', campaign_id: String(b.campaign_id || ''), adset_id: String(b.adgroup_id || ''), ad_id: String(b.creative_id || ''),
    form_id: String(b.form_id || ''), lead_id: String(b.lead_id || ''), gclid: b.gcl_id || b.gclid || '' },
  consent_call: consent ? consent[1] : '', consent_whatsapp: consent ? consent[1] : '', is_test: !!b.is_test } }];""", X(3), Y + 120)
webhook('Website or social lead', 'konu/lead/web', X(0), Y + 380)
respond('Web: 200 OK', '={{ JSON.stringify({ ok: true }) }}', X(1), Y + 440)
code('Map web lead', r"""const b = $('Website or social lead').first().json.body || {};
return [{ json: { source: ['website', 'social', 'portal', 'manual'].includes(b.source) ? b.source : 'website', name: b.name || '', phone: b.phone || b.whatsapp || '', email: b.email || '',
  campaign: b.campaign || b.utm_campaign || '', project: b.project || '', ref: b.ref ? 'web:' + b.ref : '', gclid: b.gclid || '',
  attribution: { platform: b.gclid ? 'google' : b.fbclid ? 'meta' : '', campaign_id: String(b.campaign_id || b.utm_campaign || ''), campaign_name: b.utm_campaign || '',
    gclid: b.gclid || '', fbclid: b.fbclid || '', utm_source: b.utm_source || '', utm_medium: b.utm_medium || '', utm_campaign: b.utm_campaign || '' },
  consent_call: b.permission_call ?? b.consent ?? '', consent_whatsapp: b.permission_whatsapp ?? b.consent ?? '' } }];""", X(2), Y + 380)
code('Clean lead and sign', KONU + r"""
// The project for an ad campaign is set in the console (Instant leads → Ad campaigns), from the attribution sent below.
const yes = (v) => v === true || /^(y|yes|true|1|agree|agreed|ok|okay|on|checked)/i.test(String(v || '').trim());
const j = $input.first().json;
let p = String(j.phone || '').replace(/[^\d+]/g, '');
if (p.startsWith('00')) p = '+' + p.slice(2);
if (!p.startsWith('+')) { p = p.replace(/^0+/, ''); if (p.length === 10) p = '+91' + p; else if (p.length === 12 && p.startsWith('91')) p = '+' + p; else p = '+' + p; }
if (!/^\+[1-9]\d{9,14}$/.test(p) || j.is_test) return [];
const project = String(j.project || '').trim();
const attribution = Object.fromEntries(Object.entries(j.attribution || {}).filter(([, v]) => v !== '' && v !== null && v !== undefined));
const call = yes(j.consent_call);
const lead = { event: 'lead.created', phone: p, name: String(j.name || '').trim(), email: String(j.email || '').trim().toLowerCase(), source: j.source,
  source_ref: j.gclid || null, ref: j.ref || null, consent: call, call, channel: j.source, project_name: project || null,
  ...(Object.keys(attribution).length ? { attribution } : {}) };
return [{ json: { ...toConsole(lead), lead, whatsapp_ok: yes(j.consent_whatsapp) || call } }];""", X(4), Y + 180)
send('Send lead to console', X(5), Y + 180)
code('After intake', r"""const c = $('Clean lead and sign').first().json; let r = $json || {};
return [{ json: { phone: c.lead.phone.replace('+', ''), name: c.lead.name || 'there', project: c.lead.project_name || 'your property enquiry',
  pre_call: !!r.queued && c.whatsapp_ok, ask_permission: !c.lead.call && c.whatsapp_ok && r.reason !== 'dnc' } }];""", X(6), Y + 180)
iff('Will we call?', '={{ $json.pre_call }}', X(7), Y + 100)
whatsapp('WA pre-call', '={{ $json.phone }}', 'konu_pre_call|en', ["={{ $json.name }}", "={{ 'Our assistant from KONU will call you in a few minutes about ' + $json.project + '.' }}"], X(8), Y + 40)
iff('Ask permission?', '={{ $json.ask_permission }}', X(8), Y + 220)
whatsapp('WA ask permission', '={{ $json.phone }}', 'konu_ask_permission|en', ["={{ $('After intake').first().json.name }}", "={{ $('After intake').first().json.project }}"], X(9), Y + 220)
chain('Meta Lead Ads', 'Map Meta lead', 'Clean lead and sign')
link('Google lead form', 'Google key valid?')
link('Google key valid?', 'Google: 200 OK', 0)
link('Google key valid?', 'Google: 403', 1)
chain('Google: 200 OK', 'Map Google lead', 'Clean lead and sign')
chain('Website or social lead', 'Web: 200 OK', 'Map web lead', 'Clean lead and sign')
chain('Clean lead and sign', 'Send lead to console', 'After intake', 'Will we call?')
link('Will we call?', 'WA pre-call', 0)
link('Will we call?', 'Ask permission?', 1)
link('Ask permission?', 'WA ask permission', 0)

# ================================================================ lane 2: console asks for a call
Y = 800
sticky('Lane 2', '## 2. call.start from the console -> voice service\nThe console has already checked DNC, the calling window and the 4-line limit, and taken a line. '
       'This lane checks its signature, fetches the agent (prompt, voice, tools, fields) from agent-runtime, fills {name} and friends, '
       'and starts the call on the KONU voice service. If the voice service fails, it answers 502 and the console frees the line and plans the retry.', 120, Y - 80)
webhook('call.start', 'konu/call.start', X(0), Y, raw=True)
code('Check signature (call.start)', VERIFY, X(1), Y)
iff('Signed? (call.start)', '={{ $json.ok }}', X(2), Y)
respond('call.start: 401', '={{ JSON.stringify({ error: "bad signature" }) }}', X(3), Y + 180, 401)
code('Sign runtime request', KONU + r"""
const b = $input.first().json.body; const qs = new URL(b.runtime_url).search.replace(/^\?/, '');
return [{ json: { ...b, runtime_signature: sign(qs) } }];""", X(3), Y)
node('Get agent (agent-runtime)', 'httpRequest', {
    'url': '={{ $json.runtime_url }}', 'sendHeaders': True,
    'headerParameters': {'parameters': [{'name': 'X-Konu-Signature', 'value': '={{ $json.runtime_signature }}'}]}, 'options': {'timeout': 15000},
}, X(4), Y, 4.2, onError='continueErrorOutput')
code('Build voice request', KONU + r"""
const s = $('Sign runtime request').first().json; const rt = ($input.first().json || {}).payload;
if (!rt) throw new Error('agent-runtime returned no payload');
const vars = Object.assign({ agent_name: rt.agent.name, project: (rt.projects[0] || {}).name || '' }, s.variables || {});
const fill = (t) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== '' ? String(vars[k]) : m));
// Remembered for the summary and the in-call tools (kept a day).
const sd = $getWorkflowStaticData('global'); sd.calls = sd.calls || {};
for (const [k, v] of Object.entries(sd.calls)) if (Date.now() - v.at > 86400000) delete sd.calls[k];
const pin = ((rt.projects[0] || {}).location_pin) || {};
sd.calls[s.call_id] = { at: Date.now(), agent: rt.agent.name, phone: s.phone, name: vars.name || '', project: vars.project, test: !!s.test,
  outcomes: rt.outcomes.map((o) => o.key), fields: rt.capture.fields.map((f) => f.key), maps: pin.maps_url || '',
  transfer: (rt.job.transfer && rt.job.transfer.enabled && rt.job.transfer.number) || null, whatsapp: rt.tools.some((t) => t.name === 'whatsapp_send') };
const T = `${KONU.n8n}/webhook/konu/tool`;
return [{ json: { body: {
  konu_call_id: s.call_id, call_id: s.call_id, queue_id: s.queue_id, lead_id: s.lead_id, campaign_id: s.campaign_id, phone: s.phone, test: !!s.test,
  name: vars.name || '', project: vars.project, reason: s.reason || (s.campaign_id ? 'campaign' : 'new_lead'), attempt: s.attempt || 1,
  agent_name: rt.agent.name, agent_version: rt.agent.version, language_hint: rt.language.primary, languages: [rt.language.primary, ...rt.language.also],
  system_prompt: fill(rt.system_prompt), opening_line: fill(rt.opening_line), say_and_end: rt.say_and_end ? fill(rt.say_and_end) : null,
  voice: rt.voice, behaviour: rt.behaviour, limits: rt.limits, compliance: rt.compliance, tools: rt.tools, capture_schema: rt.capture.json_schema,
  tool_urls: { save_answer: `${T}/save-answer`, slots: `${T}/slots`, book: `${T}/book`, transfer: `${T}/transfer` },
  ended_url: `${KONU.n8n}/webhook/konu/voice/call-ended` } } }];""", X(5), Y)
node('Start call (voice service)', 'httpRequest', {
    'method': 'POST', 'url': "={{ String($vars.KONU_VOICE_URL || 'https://VOICE_AGENT_URL').replace(/\\/+$/, '') }}/calls/start", 'authentication': 'genericCredentialType', 'genericAuthType': 'httpHeaderAuth',
    'sendBody': True, 'specifyBody': 'json', 'jsonBody': '={{ JSON.stringify($json.body) }}', 'options': {'timeout': 12000},
}, X(6), Y, 4.2, onError='continueErrorOutput')
respond('call.start: started', '={{ JSON.stringify({ provider_call_id: String($json.call_id || $json.id || $json.provider_call_id || "") || null }) }}', X(7), Y - 60)
respond('call.start: failed', '={{ JSON.stringify({ message: "voice service: " + String(($json.error && ($json.error.message || $json.error)) || "failed").slice(0, 200) }) }}', X(7), Y + 120, 502)
chain('call.start', 'Check signature (call.start)', 'Signed? (call.start)')
link('Signed? (call.start)', 'Sign runtime request', 0)
link('Signed? (call.start)', 'call.start: 401', 1)
chain('Sign runtime request', 'Get agent (agent-runtime)')
link('Get agent (agent-runtime)', 'Build voice request', 0)
link('Get agent (agent-runtime)', 'call.start: failed', 1)
link('Build voice request', 'Start call (voice service)')
link('Start call (voice service)', 'call.start: started', 0)
link('Start call (voice service)', 'call.start: failed', 1)

# ================================================================ lane 3: call ended
Y = 1600
sticky('Lane 3', '## 3. Call ended (voice service -> console)\nThe voice service posts here (header key). The console gets `call.answered` + `call.ended`: that frees the line and plans '
       'retries. Answered calls get a Claude Haiku summary with the agent\'s own outcomes and fields -> `call.analyzed` (lead stage, hot lead, callbacks, DNC on opt-out). '
       'Then, if the client agreed: brochure and location on WhatsApp; for a booked visit, a hot or angry client, or a request for a person: a WhatsApp alert to the sales rep.', 120, Y - 80)
webhook('Voice: call ended', 'konu/voice/call-ended', X(0), Y, header_auth=True)
code('Call ended -> events', KONU + r"""
const b = $input.first().json.body || {};
const ref = callRef(b);
const pickup = ['answered', 'no_answer', 'busy', 'switched_off', 'failed'].includes(b.pickup) ? b.pickup : 'no_answer';
const dur = Math.max(0, Number(b.duration_sec || b.duration_s || 0));
const ended = b.ended_at ? new Date(b.ended_at) : new Date();
const items = [];
if (pickup === 'answered') items.push({ json: toConsole({ event: 'call.answered', ...ref, at: new Date(ended.getTime() - dur * 1000).toISOString() }) });
items.push({ json: toConsole({ event: 'call.ended', ...ref, at: ended.toISOString(), duration_s: dur, recording_url: b.recording_url || null,
  status: { answered: 'completed', no_answer: 'no_answer', busy: 'busy', switched_off: 'no_answer', failed: 'failed' }[pickup],
  end_reason: b.end_reason || (pickup === 'switched_off' ? 'switched_off' : null) }) });
return items;""", X(1), Y)
send('Send call ended', X(2), Y)
respond('Voice: 200', '={{ JSON.stringify({ ok: true }) }}', X(3), Y)
code('Build summary prompt', r"""
const b = $('Voice: call ended').first().json.body || {};
if (b.pickup !== 'answered' || !Array.isArray(b.transcript) || !b.transcript.length) return [];
const id = String(b.konu_call_id || b.call_id || ''); const mem = ($getWorkflowStaticData('global').calls || {})[id] || b.context || {};
const outcomes = mem.outcomes && mem.outcomes.length ? mem.outcomes : ['qualified', 'interested', 'callback', 'not_interested', 'voicemail', 'wrong_number', 'dnc_requested'];
const fields = mem.fields && mem.fields.length ? mem.fields : ['budget_range', 'configuration', 'purpose', 'possession_timeline', 'visit_at'];
const transcript = b.transcript.map((t) => `${t.role || t.speaker}: ${t.text}`).join('\n').slice(0, 40000);
const system = `You review KONU real-estate sales calls (Hyderabad; Telugu/Hindi/English mixed). Reply with ONLY one JSON object, no prose, no code fences.
Keys: summary (max 3 short English sentences), outcome (exactly one of: ${outcomes.join(', ')}),
extracted (object; only these keys, only when clearly said: ${fields.join(', ')}, name, callback_at as ISO 8601 with +05:30, visit_at as ISO 8601 with +05:30, visit_booked true/false),
insights (object: score Hot|Warm|Normal|Cold, sentiment positive|neutral|negative, objections array, next_step, promised, angry true/false, wants_person true/false, brochure_ok true only if the client said yes to brochure/location on WhatsApp),
opt_out (true if the client said stop / don't call / don't contact).
Rules: qualified = a site visit was confirmed or firm intent to buy. callback only with a time they asked for. Never invent numbers.`;
return [{ json: { system, prompt: `Call time (IST): ${$now.setZone('Asia/Kolkata').toISO()}\nLead: ${mem.name || b.name || ''}, project ${mem.project || b.project || ''}\nTranscript:\n${transcript}`, mem, id, b } }];""", X(4), Y)
claude('Claude Haiku: summary', X(5), Y, 1500)
code('Analysis -> event', KONU + r"""
const p = $('Build summary prompt').first().json; const txt = (($input.first().json.content || [])[0] || {}).text || '';
let r = {}; try { r = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1)); } catch (e) { r = { summary: txt.slice(0, 500) }; }
const outcomes = p.mem.outcomes || [];
const outcome = outcomes.length && !outcomes.includes(r.outcome) ? null : r.outcome || null;
const insights = r.insights && typeof r.insights === 'object' ? r.insights : {};
if (p.b.wants_person) insights.wants_person = true; if (p.b.angry) insights.angry = true;
const extracted = r.extracted && typeof r.extracted === 'object' ? r.extracted : {};
if (p.b.callback_at && !extracted.callback_at) extracted.callback_at = p.b.callback_at;
const ev = toConsole({ event: 'call.analyzed', ...callRef(p.b), outcome, summary: r.summary || null, extracted, insights, opt_out: !!r.opt_out,
  transcript: p.b.transcript.map((t) => ({ speaker: t.role || t.speaker, text: t.text, start_s: t.start_s ?? t.start ?? null })) });
const visit = outcome === 'qualified' || extracted.visit_booked === true;
return [{ json: { ...ev, alert: !p.mem.test && (visit || insights.score === 'Hot' || !!insights.angry || !!insights.wants_person),
  brochure: !p.mem.test && !!insights.brochure_ok && p.mem.whatsapp !== false && !r.opt_out,
  why: visit ? 'Visit booked' : insights.angry ? 'ANGRY client' : insights.wants_person ? 'Wants a person' : 'Hot buyer',
  summary: r.summary || '', phone: String(p.mem.phone || p.b.phone || '').replace('+', ''), name: p.mem.name || p.b.name || 'there', project: p.mem.project || p.b.project || '', maps: p.mem.maps || '' } }];""", X(6), Y)
send('Send analysis', X(7), Y)
iff('Brochure OK?', "={{ $('Analysis -> event').first().json.brochure }}", X(8), Y - 100)
whatsapp('WA brochure + location', "={{ $('Analysis -> event').first().json.phone }}", 'konu_brochure|en',
         ["={{ $('Analysis -> event').first().json.name }}", "={{ ($('Analysis -> event').first().json.project || 'the project') + ($('Analysis -> event').first().json.maps ? ' - location: ' + $('Analysis -> event').first().json.maps : '') }}"], X(9), Y - 100)
iff('Alert sales rep?', "={{ $('Analysis -> event').first().json.alert }}", X(8), Y + 120)
code('Reps: pick rep for alert', REPS + r"""
const a = $('Analysis -> event').first().json; const rep = repFor(a.project);
return [{ json: { rep_name: rep.name, rep_phone: rep.phone.replace('+', ''), text: `${a.why}: ${a.name} +${a.phone}, ${a.project}. ${a.summary}`.slice(0, 900) } }];""", X(9), Y + 120)
whatsapp('WA alert to sales rep', '={{ $json.rep_phone }}', 'konu_rep_alert|en', ['={{ $json.rep_name }}', '={{ $json.text }}'], X(10), Y + 120)
chain('Voice: call ended', 'Call ended -> events', 'Send call ended', 'Voice: 200', 'Build summary prompt', 'Claude Haiku: summary', 'Analysis -> event', 'Send analysis')
link('Send analysis', 'Brochure OK?')
link('Send analysis', 'Alert sales rep?')
link('Brochure OK?', 'WA brochure + location', 0)
link('Alert sales rep?', 'Reps: pick rep for alert', 0)
link('Reps: pick rep for alert', 'WA alert to sales rep')

# ================================================================ lane 4: in-call tools
Y = 2400
sticky('Lane 4', '## 4. Tools the voice agent uses during a call (header key)\n- /konu/tool/save-answer {call_id, fields} -> console `call.fields` (lead updated live)\n'
       '- /konu/tool/slots {call_id} -> the next 2 free site-visit slots from the reps\' Google Calendars, held 10 minutes for this call\n'
       '- /konu/tool/book {call_id, slot_id} -> books the held slot in Google Calendar, tells the console (visit_at, visit_booked)\n'
       '- /konu/tool/transfer {call_id} -> the number to hand over to: the agent\'s transfer number, else a rep who takes transfers', 120, Y - 80, h=900)
webhook('Tool: save answer', 'konu/tool/save-answer', X(0), Y, header_auth=True)
code('Answer -> call.fields', KONU + r"""
const b = $input.first().json.body || {}; const fields = b.fields && typeof b.fields === 'object' ? b.fields : (b.key ? { [b.key]: b.value } : {});
return [{ json: toConsole({ event: 'call.fields', ...callRef(b), fields }) }];""", X(1), Y)
send('Send answer', X(2), Y)
respond('Respond saved', '={{ JSON.stringify({ saved: !!($json && $json.ok) }) }}', X(3), Y)
chain('Tool: save answer', 'Answer -> call.fields', 'Send answer', 'Respond saved')

webhook('Tool: transfer', 'konu/tool/transfer', X(0), Y + 200, header_auth=True)
code('Reps: transfer number', KONU + REPS + r"""
const b = $input.first().json.body || {}; const mem = ($getWorkflowStaticData('global').calls || {})[String(b.konu_call_id || b.call_id || '')] || b.context || {};
const rep = REPS.find((r) => r.can_take_transfers && (r.projects.includes(mem.project) || r.projects.includes('*')));
const number = mem.transfer || (rep && rep.phone) || null;
return [{ json: { number, ...toConsole({ event: 'action.done', ...callRef(b), action: 'transfer', ok: !!number, detail: { to: number, rep: rep ? rep.name : null } }) } }];""", X(1), Y + 200)
respond('Respond transfer number', '={{ JSON.stringify({ number: $json.number }) }}', X(2), Y + 200)
send('Send transfer', X(3), Y + 200)
chain('Tool: transfer', 'Reps: transfer number', 'Respond transfer number', 'Send transfer')

webhook('Tool: slots', 'konu/tool/slots', X(0), Y + 420, header_auth=True)
code('Reps: calendars', REPS + r"""return REPS.map((r) => ({ json: { rep: r.name, calendar_id: r.calendar_id, projects: r.projects } }));""", X(1), Y + 420)
node('Google Calendar: rep events', 'googleCalendar', {
    'operation': 'getAll', 'calendar': {'__rl': True, 'value': '={{ $json.calendar_id }}', 'mode': 'id'}, 'returnAll': True,
    'options': {'timeMin': '={{ $now.toISO() }}', 'timeMax': '={{ $now.plus({ days: 4 }).toISO() }}', 'singleEvents': True},
}, X(2), Y + 420, 1.2, alwaysOutputData=True, onError='continueRegularOutput')
code('Reps: free slots, hold 2', REPS + r"""
const b = $('Tool: slots').first().json.body || {}; const callId = String(b.konu_call_id || b.call_id || '');
const reps = $('Reps: calendars').all().map((i) => i.json);
const busy = reps.map(() => []);
for (const it of $input.all()) { const e = it.json; if (!e || !e.start) continue; const i = it.pairedItem && typeof it.pairedItem.item === 'number' ? it.pairedItem.item : -1;
  if (i >= 0 && e.status !== 'cancelled') busy[i].push([new Date(e.start.dateTime || e.start.date).getTime(), new Date(e.end.dateTime || e.end.date).getTime()]); }
const sd = $getWorkflowStaticData('global'); sd.holds = (sd.holds || []).filter((h) => h.expires > Date.now() && h.call !== callId);
const now = DateTime.now().setZone('Asia/Kolkata'); const out = [];
for (let d = 0; d < SITE_HOURS.days_ahead && out.length < 2; d++) {
  for (let h = SITE_HOURS.start; h < SITE_HOURS.end && out.length < 2; h++) {
    const s = now.plus({ days: d }).set({ hour: h, minute: 0, second: 0, millisecond: 0 }); if (s < now.plus({ hours: 2 })) continue;
    const ms = s.toMillis(), me = ms + SITE_HOURS.slot_minutes * 60000;
    if (out.some((o) => o.ms === ms)) continue;
    const i = reps.findIndex((r, k) => !busy[k].some(([a, z]) => a < me && z > ms) && !sd.holds.some((x) => x.rep === r.rep && x.ms === ms));
    if (i === -1) continue;
    const slot = { slot_id: `${reps[i].rep}|${ms}`, starts_at: s.toISO(), ends_at: DateTime.fromMillis(me).setZone('Asia/Kolkata').toISO(), rep: reps[i].rep, ms };
    sd.holds.push({ call: callId, rep: reps[i].rep, ms, slot_id: slot.slot_id, calendar_id: reps[i].calendar_id, starts_at: slot.starts_at, ends_at: slot.ends_at, expires: Date.now() + 10 * 60000 });
    out.push(slot);
  }
}
return [{ json: { slots: out.map(({ ms, ...s }) => s) } }];""", X(3), Y + 420)
respond('Respond slots', '={{ JSON.stringify({ slots: $json.slots }) }}', X(4), Y + 420)
chain('Tool: slots', 'Reps: calendars', 'Google Calendar: rep events', 'Reps: free slots, hold 2', 'Respond slots')

webhook('Tool: book', 'konu/tool/book', X(0), Y + 640, header_auth=True)
code('Check hold', r"""
const b = $input.first().json.body || {}; const callId = String(b.konu_call_id || b.call_id || '');
const sd = $getWorkflowStaticData('global'); const h = (sd.holds || []).find((x) => x.slot_id === b.slot_id && x.call === callId && x.expires > Date.now());
const mem = (sd.calls || {})[callId] || b.context || {};
return [{ json: { ok: !!h, hold: h || null, b, name: mem.name || b.name || '', phone: mem.phone || b.phone || '', project: mem.project || b.project || '' } }];""", X(1), Y + 640)
iff('Hold still ours?', '={{ $json.ok }}', X(2), Y + 640)
respond('Respond book failed', '={{ JSON.stringify({ booked: false, reason: "That slot is no longer held. Ask for slots again." }) }}', X(3), Y + 760)
node('Google Calendar: create visit', 'googleCalendar', {
    'calendar': {'__rl': True, 'value': '={{ $json.hold.calendar_id }}', 'mode': 'id'},
    'start': '={{ $json.hold.starts_at }}', 'end': '={{ $json.hold.ends_at }}',
    'additionalFields': {'summary': '=KONU visit: {{ $json.name || $json.phone }} ({{ $json.project }})', 'description': '=Lead {{ $json.phone }}. Booked by the KONU AI agent on call {{ $json.b.call_id }}.'},
}, X(3), Y + 580, 1.2, onError='continueErrorOutput')
code('Booked -> events', KONU + r"""
const c = $('Check hold').first().json; const sd = $getWorkflowStaticData('global');
sd.holds = (sd.holds || []).filter((x) => x.call !== String(c.b.konu_call_id || c.b.call_id || ''));
const ref = callRef(c.b);
return [
  { json: toConsole({ event: 'call.fields', ...ref, fields: { visit_at: c.hold.starts_at, visit_booked: true, visit_rep: c.hold.rep } }) },
  { json: toConsole({ event: 'action.done', ...ref, action: 'site_visit_booked', ok: true, detail: { at: c.hold.starts_at, rep: c.hold.rep, event_id: $input.first().json.id || null } }) },
];""", X(4), Y + 580)
send('Send booking', X(5), Y + 580)
respond('Respond booked', "={{ JSON.stringify({ booked: true, starts_at: $('Check hold').first().json.hold.starts_at, rep: $('Check hold').first().json.hold.rep }) }}", X(6), Y + 580)
respond('Respond calendar failed', '={{ JSON.stringify({ booked: false, reason: "The calendar could not be updated. Offer a call back from the team." }) }}', X(4), Y + 760)
chain('Tool: book', 'Check hold', 'Hold still ours?')
link('Hold still ours?', 'Google Calendar: create visit', 0)
link('Hold still ours?', 'Respond book failed', 1)
link('Google Calendar: create visit', 'Booked -> events', 0)
link('Google Calendar: create visit', 'Respond calendar failed', 1)
node('Only first reply', 'code', {'jsCode': 'return [$input.first()];'}, X(5), Y + 700, 2)
link('Booked -> events', 'Send booking')
link('Send booking', 'Only first reply')
link('Only first reply', 'Respond booked')

# ================================================================ lane 5: WhatsApp replies
Y = 3500
sticky('Lane 5', '## 5. WhatsApp replies\nStop words go straight to the console as `whatsapp.in` intent stop (DNC at once, queued calls cancelled, no AI). '
       'Anything else: Claude Haiku reads the intent. A time -> callback at that exact time; yes / a question -> call now; else logged on the lead\'s timeline. '
       'A number the console does not know becomes a WhatsApp lead.', 120, Y - 80)
node('WhatsApp Trigger', 'whatsAppTrigger', {'updates': ['messages'], 'options': {}}, X(0), Y)
code('Normalize WhatsApp', r"""
const out = [];
for (const it of $input.all()) {
  const j = it.json; const v = (j.entry && j.entry[0] && j.entry[0].changes && j.entry[0].changes[0].value) || j;
  const m = (v.messages || [])[0]; if (!m) continue; // delivery statuses are ignored
  const text = (m.text && m.text.body) || (m.button && m.button.text) || (m.interactive && ((m.interactive.button_reply || {}).title || (m.interactive.list_reply || {}).title)) || '';
  const name = ((v.contacts || [])[0] || {}).profile ? v.contacts[0].profile.name : '';
  out.push({ json: { phone: '+' + String(m.from).replace(/\D/g, ''), text: String(text).trim(), ref: 'wa:' + m.id, name,
    stop: /^(stop|unsubscribe|stop all)$|don'?t (call|contact|message)|do not (call|contact|message)|no more (calls|messages)|remove my number/i.test(String(text).trim()) } });
}
return out.slice(0, 1);""", X(1), Y)
iff('Stop?', '={{ $json.stop }}', X(2), Y)
code('Stop -> event', KONU + r"""const m = $input.first().json; return [{ json: { ...toConsole({ event: 'whatsapp.in', phone: m.phone, name: m.name, text: m.text, intent: 'stop', ref: m.ref }), to: m.phone.replace('+', '') } }];""", X(3), Y - 100)
send('Send stop', X(4), Y - 100)
whatsapp('WA: you will not hear from us', "={{ $('Stop -> event').first().json.to }}", 'konu_stop_confirm|en', ["={{ $('Normalize WhatsApp').first().json.name || 'there' }}"], X(5), Y - 100)
code('Build intent prompt', r"""const m = $input.first().json;
return [{ json: { system: 'Classify a WhatsApp reply from a real-estate lead in Hyderabad (Telugu/Hindi/English). Reply ONLY with JSON {"intent":"time|yes|no|question|other","callback_at":ISO-8601 with +05:30 or null}. intent=time when they give a time/day to be called; resolve relative times (tomorrow 6pm, evening = 18:00, morning = 10:30, lunch = 13:00) against now.',
  prompt: `Now (IST): ${$now.setZone('Asia/Kolkata').toISO()}\nReply: ${m.text}` } }];""", X(3), Y + 120)
claude('Claude Haiku: reply intent', X(4), Y + 120, 200)
code('Reply -> event', KONU + r"""
const m = $('Normalize WhatsApp').first().json; const txt = (($input.first().json.content || [])[0] || {}).text || '';
let r = {}; try { r = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1)); } catch (e) {}
let at = r.callback_at ? new Date(r.callback_at) : null; if (at && (isNaN(at) || at < Date.now() - 60000)) at = null;
const intent = r.intent === 'time' && at ? 'callback' : r.intent === 'yes' || r.intent === 'question' ? 'call_now' : 'other';
return [{ json: { ...toConsole({ event: 'whatsapp.in', phone: m.phone, name: m.name, text: m.text, intent, callback_at: at ? at.toISOString() : null, ref: m.ref }),
  intent, to: m.phone.replace('+', ''), when: at ? DateTime.fromJSDate(at).setZone('Asia/Kolkata').toFormat('ccc d LLL, h:mm a') : '' } }];""", X(5), Y + 120)
send('Send reply', X(6), Y + 120)
iff('Callback?', "={{ $('Reply -> event').first().json.intent === 'callback' }}", X(7), Y + 120)
whatsapp('WA: we will call you then', "={{ $('Reply -> event').first().json.to }}", 'konu_callback_confirm|en', ["={{ $('Normalize WhatsApp').first().json.name || 'there' }}", "={{ $('Reply -> event').first().json.when }}"], X(8), Y + 120)
chain('WhatsApp Trigger', 'Normalize WhatsApp', 'Stop?')
link('Stop?', 'Stop -> event', 0)
link('Stop?', 'Build intent prompt', 1)
chain('Stop -> event', 'Send stop', 'WA: you will not hear from us')
chain('Build intent prompt', 'Claude Haiku: reply intent', 'Reply -> event', 'Send reply', 'Callback?')
link('Callback?', 'WA: we will call you then', 0)

# ================================================================ lane 6: timer + console checks
Y = 4100
sticky('Lane 6', '## 6. Safety tick, ping, agent.sync\nThe console dials on its own when a lead arrives or a line frees. Every 15 minutes in the calling window a signed `tick` '
       'starts retries, callbacks and campaign calls that came due in between (~36 executions a day). '
       'ping and agent.sync are the console checking in (Numbers & lines -> Check connection; after each publish).', 120, Y - 80, h=420)
node('Every 15 min (10:00-19:00 IST)', 'scheduleTrigger', {'rule': {'interval': [{'field': 'cronExpression', 'expression': '*/15 10-18 * * *'}]}}, X(0), Y, 1.2)
code('Tick -> event', KONU + r"""return [{ json: toConsole({ event: 'tick' }) }];""", X(1), Y)
send('Send tick', X(2), Y)
chain('Every 15 min (10:00-19:00 IST)', 'Tick -> event', 'Send tick')
webhook('ping', 'konu/ping', X(0), Y + 180, raw=True)
code('Check signature (ping)', VERIFY, X(1), Y + 180)
respond('Respond ping', '={{ JSON.stringify({ ok: $json.ok }) }}', X(2), Y + 180)
chain('ping', 'Check signature (ping)', 'Respond ping')
webhook('agent.sync', 'konu/agent.sync', X(0), Y + 340, raw=True)
code('Check signature (agent.sync)', VERIFY, X(1), Y + 340)
respond('Respond agent.sync', '={{ JSON.stringify({ ok: $json.ok }) }}', X(2), Y + 340)
chain('agent.sync', 'Check signature (agent.sync)', 'Respond agent.sync')

sticky('SETUP', '## SETUP (search the workflow for these)\n'
       '- n8n Variables (Settings -> Variables): `KONU_SECRET` = the same value as `N8N_SHARED_SECRET` in Supabase; optional `KONU_SUPABASE_URL`, `KONU_N8N_URL`. '
       'No Variables on your plan? Replace `PASTE_KONU_SECRET` in the Code nodes instead.\n'
       '- The KONU voice service: set the n8n Variable `KONU_VOICE_URL` (e.g. https://voice.konu.in), or replace `https://VOICE_AGENT_URL` in **Start call**. Credential: header auth `x-konu-voice-key` = the server\'s VOICE_API_KEY, on **Start call** and on the voice/tool webhooks (same key).\n'
       '- Anthropic: header auth credential (`x-api-key`) on both **Claude Haiku** nodes.\n'
       '- WhatsApp Cloud API credential + `YOUR_WA_PHONE_NUMBER_ID`; approved templates: konu_pre_call, konu_ask_permission, konu_brochure, konu_rep_alert, konu_stop_confirm, konu_callback_confirm.\n'
       '- Google Calendar credential; reps in every node named `Reps ...`; `YOUR_GOOGLE_LEAD_FORM_KEY`.\n'
       '- In the console, Numbers & lines: webhook path `/webhook/konu`, then Check connection.\n'
       '- The voice service must echo `konu_call_id` (or the `call_id` it returned) in call-ended and tool calls.', 120, -720, w=1400, h=560, color=3)

wf = {
    'name': 'KONU Voice: console edition',
    'nodes': nodes,
    'connections': connections,
    'active': False,
    'settings': {'executionOrder': 'v1', 'binaryMode': 'separate', 'timezone': 'Asia/Kolkata', 'saveManualExecutions': True},
    'pinData': {},
    'meta': {'templateCredsSetupCompleted': False},
    'tags': [],
}
OUT.write_text(json.dumps(wf, indent=2, ensure_ascii=False) + '\n')
print(f'{OUT.name}: {len([n for n in nodes if not n["type"].endswith("stickyNote")])} nodes')
