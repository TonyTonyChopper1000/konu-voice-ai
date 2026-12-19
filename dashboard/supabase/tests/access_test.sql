-- Checks the sign-in lock, the access rules, DNC and the 4-line guard. Any failure raises.
\set ON_ERROR_STOP on

insert into auth.users values
  ('00000000-0000-0000-0000-000000000001', 'aiforkokku@gmail.com', now()),
  ('00000000-0000-0000-0000-000000000002', 'someone@else.com', now()),
  ('00000000-0000-0000-0000-000000000003', 'AIforKokku@gmail.com', null);  -- right address, never confirmed

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;

-- The sign-up hook
select pg_temp.check(public.hook_before_user_created('{"user": {"email": "AIFORKOKKU@gmail.com"}}') = '{}', 'hook lets the admin sign up');
select pg_temp.check(public.hook_before_user_created('{"user": {"email": "someone@else.com"}}') #>> '{error,http_code}' = '403', 'hook refuses anyone else');
select pg_temp.check(public.hook_before_user_created('{}') ? 'error', 'hook refuses an empty event');

-- Data the admin will read
insert into public.leads (phone, name) values ('+919876543210', 'Test Lead');
insert into public.calls (direction, to_e164, status) values ('outbound', '+919876543210', 'completed');

-- Admin
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
select pg_temp.check(public.am_i_admin(), 'admin is admin');
select pg_temp.check((select count(*) from public.leads) = 1, 'admin reads leads');
select pg_temp.check((select count(*) from public.call_lines) = 4, 'admin reads the 4 lines');
select pg_temp.check((select count(*) from public.projects where slug = 'ira-moonglade') = 1, 'IRA Moonglade is there');
insert into public.agents (name, job) values ('Test agent', 'inbound');
select pg_temp.check((select count(*) from public.audit_log where action = 'agent.create') = 1, 'creating an agent is audited');
select public.set_integration_secret('whatsapp', 'top-secret');
do $$ begin
  perform public.get_integration_secret('whatsapp');
  raise exception 'FAILED: admin could read a secret back';
exception when insufficient_privilege then raise notice 'ok: admin cannot read a secret back';
end $$;
do $$ begin
  perform public.claim_line(gen_random_uuid());
  raise exception 'FAILED: the browser could claim a line';
exception when insufficient_privilege then raise notice 'ok: the browser cannot claim a line';
end $$;
do $$ begin
  insert into public.allowed_users (email) values ('me@evil.com');
  raise exception 'FAILED: admin could add an allowed user from the app';
exception when insufficient_privilege then raise notice 'ok: the allowed list cannot be changed from the app';
end $$;
do $$ begin
  update public.agents set taking_calls = true;
  raise exception 'FAILED: a draft took calls';
exception when check_violation then raise notice 'ok: a draft cannot take calls';
end $$;

-- Someone else, signed in
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
select pg_temp.check(not public.am_i_admin(), 'another account is not admin');
select pg_temp.check((select count(*) from public.leads) = 0, 'another account reads no leads');
select pg_temp.check((select count(*) from public.calls) = 0, 'another account reads no calls');
select pg_temp.check((select count(*) from public.settings) = 0, 'another account reads no settings');
select pg_temp.check((select count(*) from public.allowed_users) = 0, 'another account cannot see the allowed list');
update public.leads set name = 'hacked';
do $$ begin
  insert into public.leads (phone) values ('+919999999999');
  raise exception 'FAILED: another account wrote a lead';
exception when insufficient_privilege then raise notice 'ok: another account cannot write';
end $$;

-- A JWT that claims the admin email but belongs to an unconfirmed user
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000003", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
select pg_temp.check((select count(*) from public.leads) = 0, 'an unconfirmed address reads nothing');

-- Signed out
reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
do $$ begin
  perform count(*) from public.leads;
  raise exception 'FAILED: anon read leads';
exception when insufficient_privilege then raise notice 'ok: signed-out visitors cannot read';
end $$;
reset role;

select pg_temp.check((select name from public.leads) = 'Test Lead', 'the other account''s update changed nothing');

-- Phone numbers
select pg_temp.check(public.to_e164('098765 43210') = '+919876543210', 'to_e164: leading 0');
select pg_temp.check(public.to_e164('91-98765-43210') = '+919876543210', 'to_e164: 91 prefix');
select pg_temp.check(public.to_e164('+91 98765 43210') = '+919876543210', 'to_e164: +91');
select pg_temp.check(public.to_e164('12345') is null, 'to_e164: too short');
select pg_temp.check(public.to_e164('+91 12345 67890') is null, 'to_e164: Indian mobile must start 6-9');

-- DNC
insert into public.agents (id, name, job) values ('00000000-0000-0000-0000-0000000000a1', 'Campaign agent', 'campaign');
insert into public.campaigns (id, name, agent_id) values ('00000000-0000-0000-0000-0000000000c1', 'Test', '00000000-0000-0000-0000-0000000000a1');
insert into public.campaign_contacts (campaign_id, phone) values ('00000000-0000-0000-0000-0000000000c1', '+919876543210');
insert into public.dnc (phone, reason) values ('+919876543210', 'asked');
select pg_temp.check((select dnc from public.leads where phone = '+919876543210'), 'DNC marks the lead');
select pg_temp.check((select status from public.campaign_contacts) = 'skipped_dnc', 'DNC takes the contact out of the campaign');
do $$ begin
  insert into public.calls (direction, to_e164) values ('outbound', '+919876543210');
  raise exception 'FAILED: a DNC number was dialled';
exception when raise_exception then raise notice 'ok: a DNC number cannot be dialled';
end $$;
update public.leads set stage = 'contacted' where phone = '+919876543210';
select pg_temp.check((select count(*) from public.lead_events where kind = 'stage_change') = 1, 'a stage change lands on the timeline');

-- The 4-line guard (service role, as the edge functions run)
set role service_role;
create temp table dials as select gen_random_uuid() as id, n from generate_series(1, 5) n;
insert into public.calls (id, direction, to_e164) select id, 'outbound', '+91987654321' || n from dials;
create temp table got as select n, public.claim_line(id) as line from dials order by n;
select pg_temp.check((select count(*) from got where line is not null) = 4, '4 dials get a line');
select pg_temp.check((select line from got where n = 5) is null, 'the 5th dial is refused');
select pg_temp.check(public.claim_line((select id from dials where n = 1)) = (select line from got where n = 1), 'asking twice for one call keeps its line');
select public.release_line((select id from dials where n = 2));
select pg_temp.check(public.claim_line((select id from dials where n = 5)) is not null, 'a freed line can be taken again');
update public.call_lines set since = now() - interval '1 hour' where id = 1;
select pg_temp.check(public.release_stale_lines() = 1, 'a stuck line is freed');
select pg_temp.check(public.get_integration_secret('whatsapp') = 'top-secret', 'the service role reads a secret');
reset role;

-- Phase 2: agents
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
create temp table made as select public.create_agent(jsonb_build_object(
  'name', 'Moonglade receptionist', 'job', 'inbound', 'languages', '["te","en"]'::jsonb,
  'project_ids', jsonb_build_array((select id from public.projects where slug = 'ira-moonglade')),
  'script', '{"opening_line": "Namaskaram, KONU nunchi.", "steps": [{"id": "s1", "name": "Greet", "instruction": "Ask their name"}]}'::jsonb,
  'facts', '[{"body": "Site office open 10 to 6", "tag": "visits"}]'::jsonb,
  'rules', '[{"body": "Speak Telugu first", "tag": "language"}]'::jsonb)) as id;
select pg_temp.check((select status from public.agents where id = (select id from made)) = 'draft', 'a new agent is a draft');
select pg_temp.check((select count(*) from public.agent_projects where agent_id = (select id from made)) = 1, 'the agent gets its project');
select pg_temp.check((select count(*) from public.capture_fields where agent_id = (select id from made)) = 11, 'the agent gets the default capture fields');
select pg_temp.check((select count(*) from public.knowledge_items where agent_id = (select id from made)) = 2, 'the agent gets its own fact and rule');
select pg_temp.check((select opening_line from public.scripts where agent_id = (select id from made)) = 'Namaskaram, KONU nunchi.', 'the script is saved');
select pg_temp.check(public.save_agent_version((select id from made), '{"source": {"script": {"opening_line": "Version one"}, "capture_fields": [{"key": "budget_range", "label": "Budget"}]}}', 'first', true) = 1, 'publishing makes version 1');
select pg_temp.check((select status = 'live' and taking_calls and published_version = 1 from public.agents where id = (select id from made)), 'a published agent is live and taking calls');
select pg_temp.check((select count(*) from public.audit_log where action = 'agent.live') = 1, 'publishing is audited');
update public.scripts set opening_line = 'Changed' where agent_id = (select id from made);
select pg_temp.check((select count(*) from public.audit_log where action = 'script.update') = 1, 'a script edit is audited');
select public.restore_agent_version((select id from made), 1);
select pg_temp.check((select opening_line from public.scripts where agent_id = (select id from made)) = 'Version one', 'restoring a version brings the script back');
select pg_temp.check((select count(*) from public.capture_fields where agent_id = (select id from made)) = 1, 'restoring a version brings the capture fields back');
create temp table copy as select public.duplicate_agent((select id from made)) as id;
select pg_temp.check((select name = 'Moonglade receptionist (copy)' and status = 'draft' from public.agents where id = (select id from copy)), 'a copy is a new draft');
select pg_temp.check((select count(*) from public.knowledge_items where agent_id = (select id from copy)) = 2, 'a copy keeps the knowledge');
update public.agents set status = 'paused', taking_calls = false where id = (select id from made);
select pg_temp.check((select count(*) from public.agent_stats) = 0, 'agent stats read (no calls yet)');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
do $$ begin
  perform public.create_agent('{"name": "x", "job": "inbound"}');
  raise exception 'FAILED: another account made an agent';
exception when insufficient_privilege then raise notice 'ok: another account cannot make an agent';
end $$;
select pg_temp.check((select count(*) from public.agent_versions) = 0, 'another account sees no versions');
reset role;

-- Phase 3: the n8n contract
update public.call_lines set state = 'idle', call_id = null, agent_id = null, lead_id = null, since = null;
update public.settings set calling_window_start = '00:00', calling_window_end = '23:59:59', no_sundays = false;
insert into public.numbers (id, e164, label, inbound_enabled) values ('00000000-0000-0000-0000-0000000000e1', '+914012345678', 'Main line', true);
insert into public.agents (id, name, job, status, taking_calls, published_version, current_version, number_id)
  values ('00000000-0000-0000-0000-0000000000a3', 'Live receptionist', 'inbound', 'live', true, 1, 2, '00000000-0000-0000-0000-0000000000e1');
insert into public.agents (id, name, job) values ('00000000-0000-0000-0000-0000000000a4', 'Draft caller', 'instant');
set role service_role;
select pg_temp.check(public.start_call('{"agent_id": "00000000-0000-0000-0000-0000000000a4", "phone": "9811111111"}') ->> 'reason' = 'agent_not_live', 'a draft agent cannot place real calls');
select pg_temp.check(public.start_call('{"agent_id": "00000000-0000-0000-0000-0000000000a3", "phone": "+919876543210"}') ->> 'reason' = 'dnc', 'start_call refuses a DNC number');
select pg_temp.check(public.start_call('{"agent_id": "00000000-0000-0000-0000-0000000000a3", "phone": "123"}') ->> 'reason' = 'bad_phone', 'start_call refuses a bad number');
create temp table test_call as select public.start_call('{"agent_id": "00000000-0000-0000-0000-0000000000a4", "phone": "9822222222", "test": true}') as r;
select pg_temp.check((select (r ->> 'ok')::boolean and (r ->> 'test')::boolean and r ->> 'line_id' is not null from test_call), 'a test call works for a draft and takes a line');
select pg_temp.check((select dry_run and lead_id is null from public.calls where id = (select (r ->> 'call_id')::uuid from test_call)), 'a test call is dry run and makes no lead');
create temp table real_call as select public.start_call('{"agent_id": "00000000-0000-0000-0000-0000000000a3", "phone": "098333 33333", "source": "meta"}') as r;
select pg_temp.check((select (r ->> 'ok')::boolean and r ->> 'phone' = '+919833333333' and (r ->> 'agent_version')::int = 1 from real_call), 'a real call goes out on the published version');
select pg_temp.check((select source from public.leads where phone = '+919833333333') = 'meta', 'a real call makes its lead');
update public.settings set calling_window_start = '00:00', calling_window_end = '00:00:01';
select pg_temp.check(public.start_call('{"agent_id": "00000000-0000-0000-0000-0000000000a3", "phone": "9844444444"}') ->> 'reason' = 'outside_window', 'no real calls outside the calling window');
update public.settings set calling_window_end = '23:59:59';
-- the life of the real call
create temp table rc as select (r ->> 'call_id')::uuid as id from real_call;
select pg_temp.check((public.apply_call_event(jsonb_build_object('event', 'call.ringing', 'call_id', (select id from rc), 'provider_call_id', 'pv-1')) ->> 'ok')::boolean, 'ringing is applied');
select pg_temp.check((select state from public.call_lines where call_id = (select id from rc)) = 'ringing', 'the line shows ringing');
select pg_temp.check((public.apply_call_event('{"event": "call.ringing", "provider_call_id": "pv-1"}'::jsonb || jsonb_build_object('call_id', (select id from rc))) ->> 'duplicate')::boolean, 'a repeated event changes nothing');
select public.apply_call_event('{"event": "call.answered", "provider_call_id": "pv-1", "at": "2026-12-19T10:00:00Z"}');
select pg_temp.check((select status from public.calls where id = (select id from rc)) = 'in_progress', 'answered by provider call id');
select pg_temp.check((select state from public.call_lines where call_id = (select id from rc)) = 'talking', 'the line shows talking');
select public.apply_call_event('{"event": "call.ended", "provider_call_id": "pv-1", "at": "2026-12-19T10:03:00Z", "recording_url": "https://rec.example/1"}');
select pg_temp.check((select status = 'completed' and duration_s = 180 from public.calls where id = (select id from rc)), 'ending works out status and duration');
select pg_temp.check(not exists (select 1 from public.call_lines where call_id = (select id from rc)), 'ending frees the line');
select pg_temp.check((select stage from public.leads where phone = '+919833333333') = 'contacted', 'an answered call moves the lead to contacted');
select public.apply_call_event('{"event": "call.analyzed", "provider_call_id": "pv-1", "outcome": "qualified", "summary": "Wants a 3 BHK.", "extracted": {"name": "Ravi", "configuration": "3 BHK", "visit_at": "2026-12-21T05:30:00Z"}}');
select pg_temp.check((select name = 'Ravi' and captured ->> 'configuration' = '3 BHK' and is_hot and stage = 'visit_scheduled' from public.leads where phone = '+919833333333'), 'analysis fills the lead and books the visit');
select pg_temp.check((select count(*) from public.notifications where kind = 'visit_booked') = 1, 'a booked visit notifies');
select pg_temp.check((select summary from public.caller_memory where phone = '+919833333333') = 'Wants a 3 BHK.', 'caller memory is kept');
select pg_temp.check((select count(*) from public.lead_events where kind = 'call' and lead_id = (select id from public.leads where phone = '+919833333333')) = 1, 'the call lands on the lead timeline');
-- an inbound call
create temp table inb as select public.apply_call_event('{"event": "call.ringing", "direction": "inbound", "provider_call_id": "pv-2", "from": "+919833333333", "to": "+914012345678"}') as r;
select pg_temp.check((select (r ->> 'accept')::boolean and r ->> 'agent_id' = '00000000-0000-0000-0000-0000000000a3' from inb), 'an inbound call goes to the agent on that number');
select pg_temp.check((select r -> 'memory' ->> 'summary' from inb) = 'Wants a 3 BHK.', 'a returning caller comes with their memory');
select public.apply_call_event('{"event": "call.analyzed", "provider_call_id": "pv-2", "opt_out": true}');
select pg_temp.check(exists (select 1 from public.dnc where phone = '+919833333333' and source = 'call_opt_out'), 'opting out on a call adds the number to DNC');
select public.apply_call_event('{"event": "call.ended", "provider_call_id": "pv-2"}');
select pg_temp.check((select (public.apply_call_event('{"event": "call.ringing", "direction": "inbound", "provider_call_id": "pv-3", "from": "9855555555", "to": "+914099999999"}') ->> 'accept')::boolean) = false, 'a number with no agent is not answered');
select pg_temp.check(public.any_e164('040 1234 5678') = '+914012345678' and public.any_e164('1800 123 4567') = '+9118001234567' and public.any_e164('123') is null and public.any_e164('+91 40 1234 5678') = '+914012345678' and public.any_e164('98111 11111') = '+919811111111', 'any_e164 handles landlines and mobiles');
-- n8n trouble and odd input
select pg_temp.check((public.apply_call_event('{"event": "call.answered", "provider_call_id": "nope"}') ->> 'ok')::boolean = false, 'an unknown call is refused, not invented');
select pg_temp.check((select status from public.webhook_events where idempotency_key = 'nope:call.answered') = 'failed', 'the refusal is logged');
select pg_temp.check((public.apply_call_event('{"event": "rm -rf"}') ->> 'ok')::boolean = false, 'unknown events are refused');
select public.apply_call_event(jsonb_build_object('event', 'error', 'call_id', (select r ->> 'call_id' from test_call), 'message', 'Telephony down'));
select pg_temp.check((select status = 'failed' from public.calls where id = (select (r ->> 'call_id')::uuid from test_call)), 'an n8n error fails its call');
select pg_temp.check(not exists (select 1 from public.call_lines where state <> 'idle'), 'and every line is free again');
select pg_temp.check((select count(*) from public.notifications where kind = 'n8n_failure') = 1, 'an n8n error notifies');
select pg_temp.check((public.apply_call_event('{"event": "lead.created", "phone": "9866666666", "name": "Sita", "source": "meta", "ref": "fb-1"}') ->> 'lead_id') is not null, 'n8n can add a lead');
select public.konu_housekeeping();
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
do $$ begin
  perform public.start_call('{"agent_id": "00000000-0000-0000-0000-0000000000a3", "phone": "9877777777"}');
  raise exception 'FAILED: the browser could start a call directly';
exception when insufficient_privilege then raise notice 'ok: even the admin''s browser cannot call start_call directly';
end $$;
do $$ begin
  perform public.apply_call_event('{"event": "lead.created", "phone": "9877777777"}');
  raise exception 'FAILED: the browser could post n8n events';
exception when insufficient_privilege then raise notice 'ok: the browser cannot post n8n events';
end $$;
reset role;

-- Phase 4: what the result pages read
select set_config('t.rc', (select id::text from rc), false);
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
select pg_temp.check((select lead_name = 'Ravi' and agent_name = 'Live receptionist' and phone = '+919833333333' and has_recording from public.call_feed where id = current_setting('t.rc')::uuid), 'call_feed has the names the pages show');
select pg_temp.check((select count(*) from public.call_feed where lead_name ilike '%rav%') >= 1, 'call_feed can be searched by name');
select pg_temp.check((select sum(leads) from public.lead_stage_counts) = (select count(*) from public.leads), 'stage counts add up to every lead');
select pg_temp.check((select tries from public.missed_callers where phone = '+919855555555') = 1, 'a caller who did not get through is a missed caller');
select pg_temp.check((select not reached_since from public.missed_callers where phone = '+919855555555'), 'and nobody has called them back yet');
reset role;
set role service_role;
create temp table back as select public.start_call('{"agent_id": "00000000-0000-0000-0000-0000000000a3", "phone": "9855555555"}') as r;
reset role;
select pg_temp.check((select reached_since from public.missed_callers where phone = '+919855555555'), 'calling them back marks them reached');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
set role authenticated;
select pg_temp.check((select count(*) from public.call_feed) = 0 and (select count(*) from public.missed_callers) = 0 and (select count(*) from public.lead_stage_counts) = 0, 'another account sees nothing in the result views');
reset role;

-- Phase 5: instant leads, retries, WhatsApp, campaigns
update public.call_lines set state = 'idle', call_id = null, agent_id = null, lead_id = null, since = null;
update public.calls set status = 'completed', ended_at = now() where status in ('queued', 'ringing', 'in_progress');
insert into public.agents (id, name, job, status, taking_calls, published_version, current_version, job_config)
  values ('00000000-0000-0000-0000-0000000000a5', 'Instant caller', 'instant', 'live', true, 1, 1, '{"sources": ["meta"], "retries_min": [10, 60], "max_attempts": 2}');
set role service_role;
create temp table nl as select public.apply_call_event('{"event": "lead.created", "phone": "9870000001", "name": "Meera", "source": "meta", "ref": "fb-77", "consent": true}') as r;
select pg_temp.check((select (r ->> 'queued')::boolean and r ->> 'agent_id' = '00000000-0000-0000-0000-0000000000a5' from nl), 'a Meta lead is queued for the instant agent');
select pg_temp.check((select (r ->> 'queued')::boolean = false and r ->> 'reason' = 'no_instant_agent' from (select public.apply_call_event('{"event": "lead.created", "phone": "9870000002", "source": "portal", "ref": "p-1"}') as r) x), 'a source no agent takes is not queued');
create temp table d1 as select public.pick_dials(4) as r;
select pg_temp.check((select jsonb_array_length(r) = 1 and r -> 0 -> 'variables' ->> 'name' = 'Meera' and r -> 0 ->> 'queue_id' is not null from d1), 'the dialler picks the queued lead with its variables');
select pg_temp.check((select status = 'dialling' and attempts = 1 and first_dial_at is not null from public.instant_queue where lead_id = (select (r ->> 'lead_id')::uuid from nl)), 'the queue item is dialling, try 1');
select pg_temp.check(jsonb_array_length(public.pick_dials(4)) = 0, 'nothing more to dial');
select public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', (select r -> 0 ->> 'call_id' from d1), 'status', 'no_answer'));
select pg_temp.check((select status = 'pending' and next_attempt_at > now() + interval '9 minutes' from public.instant_queue where lead_id = (select (r ->> 'lead_id')::uuid from nl)), 'no answer: retried after the agent''s first delay');
update public.instant_queue set next_attempt_at = now() where lead_id = (select (r ->> 'lead_id')::uuid from nl);
create temp table d2 as select public.pick_dials(4) as r;
select public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', (select r -> 0 ->> 'call_id' from d2), 'status', 'busy'));
select pg_temp.check((select status = 'failed' and error like 'Not reached after 2%' from public.instant_queue where lead_id = (select (r ->> 'lead_id')::uuid from nl)), 'after the agent''s most tries it gives up');
-- answered on a later lead
create temp table nl2 as select public.apply_call_event('{"event": "lead.created", "phone": "9870000003", "source": "meta", "ref": "fb-78", "consent": true}') as r;
create temp table d3 as select public.pick_dials(4) as r;
select public.apply_call_event(jsonb_build_object('event', 'call.answered', 'call_id', (select r -> 0 ->> 'call_id' from d3)));
select public.apply_call_event(jsonb_build_object('event', 'call.fields', 'call_id', (select r -> 0 ->> 'call_id' from d3), 'fields', jsonb_build_object('budget_range', '₹1–1.5Cr', 'name', 'Kiran')));
select pg_temp.check((select captured ->> 'budget_range' = '₹1–1.5Cr' and name = 'Kiran' from public.leads where phone = '+919870000003'), 'answers saved live during the call reach the lead');
select public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', (select r -> 0 ->> 'call_id' from d3)));
select pg_temp.check((select status from public.instant_queue where lead_id = (select (r ->> 'lead_id')::uuid from nl2)) = 'done', 'an answered call finishes the queue item');
select public.apply_call_event(jsonb_build_object('event', 'call.analyzed', 'call_id', (select r -> 0 ->> 'call_id' from d3), 'outcome', 'callback', 'extracted', jsonb_build_object('callback_at', (now() + interval '2 hours')::text)));
select pg_temp.check((select status = 'pending' and reason = 'callback' and next_attempt_at > now() + interval '1 hour' from public.instant_queue where lead_id = (select (r ->> 'lead_id')::uuid from nl2) and status = 'pending'), 'a callback is queued at the time they asked');
insert into public.lead_sources (kind, name, enabled) values ('website', 'Website (off)', false);
select pg_temp.check((public.apply_call_event('{"event": "lead.created", "phone": "9870000009", "source": "website", "ref": "w-1"}') ->> 'reason') = 'source_off', 'a source switched off saves its leads but does not call them');
select public.apply_call_event('{"event": "lead.created", "phone": "9870000010", "source": "portal", "ref": "p-2", "project_name": "ira moonglade"}');
select pg_temp.check((select project_id is not null from public.leads where phone = '+919870000010'), 'a lead names its project and is linked to it');
-- WhatsApp
select pg_temp.check((public.apply_call_event('{"event": "whatsapp.in", "phone": "9870000004", "text": "Please call me now", "intent": "call_now", "ref": "wa-1"}') ->> 'queued')::boolean, 'a WhatsApp "call me" queues a call');
select public.apply_call_event('{"event": "whatsapp.in", "phone": "9870000004", "text": "STOP", "ref": "wa-2"}');
select pg_temp.check(exists (select 1 from public.dnc where phone = '+919870000004' and source = 'whatsapp_opt_out'), 'STOP on WhatsApp adds the number to DNC');
select pg_temp.check((select status from public.instant_queue where lead_id = (select id from public.leads where phone = '+919870000004')) = 'canceled', 'and cancels its queued call');
select pg_temp.check((public.apply_call_event('{"event": "whatsapp.in", "phone": "9870000005", "text": "10 am tomorrow", "intent": "callback", "callback_at": "2030-01-01T04:30:00Z", "ref": "wa-3"}') ->> 'action') = 'callback', 'a time on WhatsApp becomes a callback');
-- outside the calling window, an instant lead waits for the window to open
update public.settings set calling_window_end = '00:00:01';
select public.apply_call_event('{"event": "lead.created", "phone": "9870000006", "source": "meta", "ref": "fb-79", "consent": true}');
select pg_temp.check(jsonb_array_length(public.pick_dials(4)) = 0, 'no calls outside the window');
select pg_temp.check((select next_attempt_at > now() from public.instant_queue where lead_id = (select id from public.leads where phone = '+919870000006')), 'the lead waits for the window to open');
update public.settings set calling_window_end = '23:59:59';
update public.instant_queue set status = 'canceled' where status = 'pending';
reset role;

-- campaigns, as the admin
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
create temp table lst as select public.create_campaign_list('Kokapet old leads', '[{"phone": "9880000001", "name": "A"}, {"phone": "098800 00002", "variables": {"project": "IRA Moonglade"}}, {"phone": "9880000001"}, {"phone": "123"}, {"phone": "+919876543210"}, {"phone": "9880000003"}]') as r;
select pg_temp.check((select (r ->> 'rows')::int = 4 and (r ->> 'invalid')::int = 1 and (r ->> 'duplicates')::int = 1 and (r ->> 'dnc')::int = 1 from lst), 'a list counts good, bad, repeated and DNC numbers');
insert into public.campaigns (id, name, agent_id, list_id, concurrency_share, max_attempts, window_start, window_end, no_sundays, retry_policy)
  values ('00000000-0000-0000-0000-0000000000c2', 'Old leads', '00000000-0000-0000-0000-0000000000a3', (select (r ->> 'list_id')::uuid from lst), 2, 2, '00:00', '23:59:59', false, '{"delays_min": [30]}');
select pg_temp.check((public.launch_campaign('00000000-0000-0000-0000-0000000000c2') ->> 'added')::int = 4, 'launching fills the campaign from its list');
select pg_temp.check((select count(*) from public.campaign_contacts where campaign_id = '00000000-0000-0000-0000-0000000000c2' and status = 'skipped_dnc') = 1, 'the DNC number is skipped');
select pg_temp.check((select status from public.campaigns where id = '00000000-0000-0000-0000-0000000000c2') = 'running', 'the campaign is running');
do $$ begin
  perform public.pick_dials(4);
  raise exception 'FAILED: the browser could run the dialler';
exception when insufficient_privilege then raise notice 'ok: the browser cannot run the dialler';
end $$;
reset role;
set role service_role;
create temp table d4 as select public.pick_dials(4) as r;
select pg_temp.check((select jsonb_array_length(r) from d4) = 2, 'a campaign uses only its share of the lines (2)');
select pg_temp.check((select r -> 0 ->> 'campaign_id' from d4) = '00000000-0000-0000-0000-0000000000c2', 'the calls belong to the campaign');
select public.apply_call_event(jsonb_build_object('event', 'call.answered', 'call_id', (select r -> 0 ->> 'call_id' from d4)));
select public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', (select r -> 0 ->> 'call_id' from d4)));
select public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', (select r -> 1 ->> 'call_id' from d4), 'status', 'no_answer'));
select pg_temp.check((select count(*) from public.campaign_contacts where campaign_id = '00000000-0000-0000-0000-0000000000c2' and status = 'done') = 1, 'the answered contact is done');
select pg_temp.check((select count(*) from public.campaign_contacts where campaign_id = '00000000-0000-0000-0000-0000000000c2' and status = 'queued' and attempts = 1 and next_attempt_at > now() + interval '29 minutes') = 1, 'the unanswered one waits for its retry');
create temp table d5 as select public.pick_dials(4) as r;
select public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', (select r -> 0 ->> 'call_id' from d5), 'status', 'no_answer'));
update public.campaign_contacts set next_attempt_at = now() where campaign_id = '00000000-0000-0000-0000-0000000000c2' and status = 'queued';
create temp table d6 as select public.pick_dials(4) as r;
select public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', e ->> 'call_id', 'status', 'no_answer')) from d6, jsonb_array_elements(d6.r) e;
select pg_temp.check((select count(*) from public.campaign_contacts where campaign_id = '00000000-0000-0000-0000-0000000000c2' and status = 'max_attempts') = 2, 'after its most tries a contact is given up');
select pg_temp.check((select status = 'completed' and finished_at is not null from public.campaigns where id = '00000000-0000-0000-0000-0000000000c2'), 'the campaign completes when nobody is left');
select pg_temp.check((select count(*) from public.notifications where kind = 'campaign_finished') = 1, 'and says so');
select pg_temp.check((select reached = 1 and not_reached = 2 and skipped_dnc = 1 and calls = 5 from public.campaign_progress where campaign_id = '00000000-0000-0000-0000-0000000000c2'), 'campaign progress adds up');
select pg_temp.check((select count(*) from public.instant_feed) > 0, 'the instant feed reads');
reset role;

-- Phase 6: reports, home, morning brief
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
create temp table rep as select public.report(now() - interval '7 days', now() + interval '1 minute') as r;
select pg_temp.check((select (r -> 'totals' ->> 'calls')::int = (select count(*) from public.calls where not dry_run and coalesce(started_at, queued_at) >= now() - interval '7 days') from rep), 'report counts every real call, not test calls');
select pg_temp.check((select jsonb_array_length(r -> 'daily') in (8, 9) and jsonb_array_length(r -> 'hourly') = 14 from rep), 'report has a row per day and per calling hour');
select pg_temp.check((select (r -> 'totals' ->> 'qualified')::int >= 1 and jsonb_array_length(r -> 'agents') >= 1 and jsonb_array_length(r -> 'outcomes') >= 1 from rep), 'report has outcomes and agents');
select pg_temp.check((select (r -> 'totals' ->> 'leads')::int = (select count(*) from public.leads where created_at >= now() - interval '7 days') from rep), 'report counts new leads');
select pg_temp.check((select r -> 'previous' ? 'calls' from rep), 'report compares with the period before');
select pg_temp.check((select (public.home_now() ?& array['today', 'yesterday', 'callbacks_due', 'missed_waiting', 'queue', 'campaigns'])), 'home has today and what needs attention');
do $$ begin
  perform public.report(now(), now() - interval '1 day');
  raise exception 'FAILED: a backwards period was accepted';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a backwards period is refused';
end $$;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
select pg_temp.check((public.report(now() - interval '7 days', now()) -> 'totals' ->> 'calls')::int = 0 and (public.home_now() -> 'today' ->> 'calls')::int = 0, 'another account sees zeros in reports');
reset role;
update public.settings set cost_rates = '{"telephony_per_min_inr": 1.2, "tts_per_min_inr": 0.5, "llm_per_call_inr": 0.3}';
select pg_temp.check(public.call_cost(row(gen_random_uuid(), null, 'outbound', null, null, null, null, null, null, null, null, null, 1, 'completed', null, null, false, now(), now(), now(), now(), 120, null, null, null, null, '{}', '{}', null, false, false, null, now(), now())::public.calls, (select cost_rates from public.settings)) = 3.70, 'cost from the rates: 2 min x 1.70 + 0.30');
update public.calls set started_at = now() - interval '1 day', queued_at = now() - interval '1 day' where id = (select id from rc);
set role service_role;
select public.morning_brief();
reset role;
select pg_temp.check((select count(*) from public.notifications where kind = 'morning_brief') = 1, 'the morning brief lands in the bell');

-- Phase 7: integrations, notification choices, retention, forgetting a caller
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
select public.save_integration('meta_ads', 'Meta Ads', 'api_key', '{"ad_account_id": "act_123"}', '{"access_token": "tok-1", "app_secret": "s-1"}');
select pg_temp.check((select secret_id is not null and config ->> 'ad_account_id' = 'act_123' from public.integrations where kind = 'meta_ads'), 'a new integration is saved with its keys in Vault');
select public.save_integration('meta_ads', 'Meta Ads', 'api_key', '{}', '{"access_token": "tok-2"}');
do $$ begin
  perform public.get_integration_secret('meta_ads');
  raise exception 'FAILED: the admin could read keys back';
exception when insufficient_privilege then raise notice 'ok: the admin still cannot read keys back';
end $$;
reset role;
select pg_temp.check((select public.get_integration_secret('meta_ads')::jsonb = '{"access_token": "tok-2", "app_secret": "s-1"}'::jsonb), 'changing one key keeps the others');
set role authenticated;
select public.disconnect_integration('meta_ads');
select pg_temp.check((select secret_id is null and not enabled from public.integrations where kind = 'meta_ads'), 'disconnecting forgets the keys');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
do $$ begin
  perform public.save_integration('gmail', 'Gmail', 'oauth', '{}', '{"refresh_token": "x"}');
  raise exception 'FAILED: another account saved an integration';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: another account cannot save an integration';
end $$;
reset role;
select pg_temp.check(not exists (select 1 from vault.secrets where name = 'konu_integration_meta_ads'), 'its Vault secret is gone');
update public.settings set notification_matrix = '{"hot_lead": false}';
insert into public.notifications (kind, title) values ('hot_lead', 'muted'), ('visit_booked', 'kept');
select pg_temp.check(not exists (select 1 from public.notifications where title = 'muted') and exists (select 1 from public.notifications where title = 'kept'), 'a notification switched off in Settings is not created');
update public.settings set recording_retention_days = 1;
update public.calls set ended_at = now() - interval '3 days', recording_url = 'https://rec.example/old' where id = (select id from rc);
set role service_role;
select pg_temp.check(public.apply_retention() >= 1, 'old recording links are dropped');
reset role;
select pg_temp.check((select recording_url is null from public.calls where id = (select id from rc)), 'the old call has no recording link');
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
select public.forget_caller('98333 33333');
select pg_temp.check(not exists (select 1 from public.caller_memory where phone = '+919833333333'), 'a caller can be forgotten');
reset role;

-- Phase 9: the voice service
set role service_role;
-- all 4 lines busy: an incoming call is refused, and the caller is queued for a call-back
select public.apply_call_event(jsonb_build_object('event', 'call.ringing', 'direction', 'inbound', 'provider_call_id', 'pv-8' || n, 'from', '+91984444450' || n, 'to', '+914012345678')) from generate_series(1, 4) n;
create temp table inb_busy as select public.apply_call_event('{"event": "call.ringing", "direction": "inbound", "provider_call_id": "pv-90", "from": "+919844444401", "to": "+914012345678"}') as r;
select pg_temp.check((select r ->> 'reason' = 'no_free_line' and not (r ->> 'accept')::boolean from inb_busy), 'an incoming call with every line busy is refused');
select pg_temp.check(exists (select 1 from public.instant_queue q join public.leads l on l.id = q.lead_id where l.phone = '+919844444401' and q.reason = 'missed_call' and q.status = 'pending'), 'the busy caller is queued for a call-back');
select pg_temp.check(exists (select 1 from public.lead_events e join public.leads l on l.id = e.lead_id where l.phone = '+919844444401' and e.title = 'Missed call: calling back'), 'the call-back shows on the lead');
select public.apply_call_event(jsonb_build_object('event', e, 'provider_call_id', 'pv-8' || n)) from generate_series(1, 4) n, unnest(array['call.answered', 'call.ended']) e order by n, e;
-- a caller who hangs up while it rings is called back too, unless that is switched off
select public.apply_call_event('{"event": "call.ringing", "direction": "inbound", "provider_call_id": "pv-91", "from": "+919844444402", "to": "+914012345678"}');
select public.apply_call_event('{"event": "call.ended", "provider_call_id": "pv-91", "status": "no_answer"}');
select pg_temp.check(exists (select 1 from public.instant_queue q join public.leads l on l.id = q.lead_id where l.phone = '+919844444402' and q.reason = 'missed_call'), 'a caller who gave up while it rang is queued for a call-back');
update public.settings set missed_call_callback = false where id = 1;
select public.apply_call_event('{"event": "call.ringing", "direction": "inbound", "provider_call_id": "pv-92", "from": "+919844444403", "to": "+914012345678"}');
select public.apply_call_event('{"event": "call.ended", "provider_call_id": "pv-92", "status": "no_answer"}');
select pg_temp.check(not exists (select 1 from public.instant_queue q join public.leads l on l.id = q.lead_id where l.phone = '+919844444403'), 'with missed-call call-backs off, nobody is queued');
update public.settings set missed_call_callback = true where id = 1;
-- an answered call is not a missed call
select public.apply_call_event('{"event": "call.ringing", "direction": "inbound", "provider_call_id": "pv-93", "from": "+919844444404", "to": "+914012345678"}');
select public.apply_call_event('{"event": "call.answered", "provider_call_id": "pv-93"}');
-- the agent tried to hand over and nobody took it
select public.apply_call_event('{"event": "action.done", "provider_call_id": "pv-93", "action": "handover_failed", "ok": false, "detail": {"rep": "Ramesh", "reason": "nobody_answered"}}');
select pg_temp.check(exists (select 1 from public.notifications where kind = 'handover_failed' and body like '%tried Ramesh%'), 'a failed handover notifies the admin');
select pg_temp.check((select assigned_to = 'Ramesh' and next_action is not null from public.leads where phone = '+919844444404'), 'and the lead gets an owner and a next step');
select public.apply_call_event('{"event": "call.ended", "provider_call_id": "pv-93", "status": "completed"}');
select pg_temp.check(not exists (select 1 from public.instant_queue q join public.leads l on l.id = q.lead_id where l.phone = '+919844444404' and q.reason = 'missed_call'), 'an answered incoming call is not called back as missed');
select pg_temp.check(not exists (select 1 from public.call_lines where state <> 'idle'), 'every line is free again');
reset role;

-- Phase 14a: scenario test runs
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
insert into public.scenario_runs (id, agent_id, languages, scenario_ids) values ('00000000-0000-0000-0000-00000000c0de', '00000000-0000-0000-0000-0000000000a3', array['te', 'en'], array[1, 21]);
create temp table srun as select '00000000-0000-0000-0000-00000000c0de'::uuid as id;
insert into public.scenario_results (run_id, scenario_id, lang, caller, reply, verdict, pass) values
  ((select id from srun), 21, 'te', 'నేను పదిహేను అన్నాను', 'సరే, పదిహేను లక్షలు', '{"pass": true, "intent_ok": true, "amount_ok": true, "unit_ok": true, "locality_ok": null}', true),
  ((select id from srun), 21, 'en', 'I said fifteen', 'Fifty lakhs, got it', '{"pass": false, "intent_ok": true, "amount_ok": false, "unit_ok": true, "locality_ok": null}', false);
select pg_temp.check((select passed = 1 and graded = 1 and amount_ok = 1 and amount_n = 1 and locality_n = 0 from public.scenario_scores where run_id = (select id from srun) and lang = 'te'), 'scores count passes and checks per language');
select pg_temp.check((select passed = 0 and amount_ok = 0 from public.scenario_scores where run_id = (select id from srun) and lang = 'en'), 'a wrong amount is counted against its language');
do $$ begin
  insert into public.scenario_runs (agent_id, languages, scenario_ids) values ('00000000-0000-0000-0000-0000000000a3', array['ta'], array[1]);
  raise exception 'FAILED: an unknown language was accepted';
exception when check_violation then raise notice 'ok: only Telugu, Hindi and English can be tested';
end $$;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
select pg_temp.check((select count(*) from public.scenario_results) = 0 and (select count(*) from public.scenario_scores) = 0, 'another account sees no test results');
reset role;

-- Phase 13: follow-ups
set role service_role;
insert into public.agents (id, name, job, status, taking_calls, published_version, current_version)
  values ('00000000-0000-0000-0000-0000000000f1', 'Follow-up caller', 'instant', 'live', true, 1, 1) on conflict do nothing;
insert into public.leads (id, phone, name, stage) values ('00000000-0000-0000-0000-00000000f001', '+919877700001', 'Kiran', 'interested');
update public.leads set stage = 'visit_scheduled', captured = captured || jsonb_build_object('visit_at', (now() + interval '3 days')::text) where id = '00000000-0000-0000-0000-00000000f001';
select pg_temp.check((select count(*) from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f001' and status = 'pending' and channel = 'whatsapp' and kind in ('visit_confirm', 'visit_reminder')) = 2, 'a booked visit plans a WhatsApp confirmation and a reminder');
select pg_temp.check((select due_at between now() + interval '1 day 23 hours' and now() + interval '2 days 1 hour' from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f001' and kind = 'visit_reminder'), 'the reminder is the day before the visit');
update public.leads set stage = 'visited' where id = '00000000-0000-0000-0000-00000000f001';
select pg_temp.check((select count(*) from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f001' and kind in ('visit_confirm', 'visit_reminder') and status = 'canceled') = 2, 'after the visit its reminders stop');
select pg_temp.check((select channel = 'call' and extract(hour from due_at at time zone 'Asia/Kolkata') = 11 from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f001' and kind = 'post_visit' and status = 'pending'), 'a feedback call is planned for 11:00 IST');
-- the feedback call comes due: it goes on the queue, and is done when the queue is
update public.follow_ups set due_at = now() - interval '1 minute' where lead_id = '00000000-0000-0000-0000-00000000f001' and kind = 'post_visit';
select public.run_follow_ups();
select pg_temp.check((select status from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f001' and kind = 'post_visit') = 'queued', 'a due follow-up call is queued');
select pg_temp.check(exists (select 1 from public.instant_queue where lead_id = '00000000-0000-0000-0000-00000000f001' and reason = 'follow_up:post_visit' and status = 'pending'), 'it is on the instant queue');
update public.instant_queue set status = 'done' where lead_id = '00000000-0000-0000-0000-00000000f001' and reason = 'follow_up:post_visit';
select pg_temp.check((select status from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f001' and kind = 'post_visit') = 'done', 'the follow-up is done when the call is');
-- a callback time is somebody's task; do-not-call stops everything
update public.leads set next_action = 'Call back about parking', next_action_at = now() + interval '2 hours' where id = '00000000-0000-0000-0000-00000000f001';
select pg_temp.check((select channel = 'task' from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f001' and kind = 'callback' and status = 'pending'), 'a callback time becomes a task');
update public.leads set dnc = true where id = '00000000-0000-0000-0000-00000000f001';
select pg_temp.check(not exists (select 1 from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f001' and status in ('pending', 'queued')), 'do-not-call cancels every follow-up');
-- a lead nobody has spoken to for longer than the nurture period gets a call; an overdue task reaches the bell
insert into public.leads (id, phone, name, stage, last_contacted_at) values ('00000000-0000-0000-0000-00000000f002', '+919877700002', 'Latha', 'contacted', now() - interval '40 days');
select public.run_follow_ups();
select pg_temp.check(exists (select 1 from public.follow_ups where lead_id = '00000000-0000-0000-0000-00000000f002' and kind = 'nurture' and status = 'pending'), 'a cold lead gets a nurture call');
update public.follow_ups set due_at = now() - interval '2 hours', channel = 'task' where lead_id = '00000000-0000-0000-0000-00000000f002' and kind = 'nurture';
select public.run_follow_ups();
select pg_temp.check((select count(*) from public.notifications where kind = 'follow_up_overdue' and data ->> 'lead_id' = '00000000-0000-0000-0000-00000000f002') = 1, 'an overdue follow-up reaches the bell once');
select public.run_follow_ups();
select pg_temp.check((select count(*) from public.notifications where kind = 'follow_up_overdue' and data ->> 'lead_id' = '00000000-0000-0000-0000-00000000f002') = 1, 'and only once');
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
select pg_temp.check((select public.pilot_metrics() ?& array['connected', 'qualified', 'bookings', 'visits_attended', 'opt_outs', 'failed_handovers', 'overdue_callbacks']), 'pilot numbers have every measure');
select pg_temp.check(public.plan_follow_up('00000000-0000-0000-0000-00000000f002', 'manual', 'task', now() + interval '1 day', 'Send the floor plan') is not null, 'the admin can add a follow-up');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
do $$ begin
  perform public.plan_follow_up('00000000-0000-0000-0000-00000000f002', 'manual', 'task', now(), 'x');
  raise exception 'FAILED: another account planned a follow-up';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: another account cannot plan follow-ups';
end $$;
select pg_temp.check((select count(*) from public.follow_ups) = 0, 'another account sees no follow-ups');
reset role;

-- Phase 11: Google Sheets
set role service_role;
insert into public.sheet_syncs (id, title, spreadsheet_id, tab, mode, phone_col, name_col)
  values ('00000000-0000-0000-0000-0000000005e1', 'Site visit sign-ups', '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789', 'Form responses 1', 'leads_in', 2, 1);
do $$ begin
  insert into public.sheet_syncs (title, spreadsheet_id, tab, mode) values ('No phone', '1AbCdEfGhIjKlMnOpQrStUvWxYz9999999999', 'Sheet1', 'leads_in');
  raise exception 'FAILED: a leads sheet without a phone column was accepted';
exception when check_violation then raise notice 'ok: a leads sheet needs a phone column';
end $$;
select public.apply_call_event(jsonb_build_object('event', 'lead.created', 'phone', '+919877700051', 'name', 'Sheet Lead', 'source', 'sheet', 'ref', 'sheet:00000000-0000-0000-0000-0000000005e1:2', 'call', false));
insert into public.sheet_rows (sync_id, row_no, lead_id, phone)
  select '00000000-0000-0000-0000-0000000005e1', 2, id, phone from public.leads where phone = '+919877700051';
select pg_temp.check((select count(*) from public.sheet_rows_to_write('00000000-0000-0000-0000-0000000005e1')) = 1, 'a new sheet row waits for its result');
update public.sheet_rows set written_at = now() + interval '1 second' where sync_id = '00000000-0000-0000-0000-0000000005e1';
select pg_temp.check((select count(*) from public.sheet_rows_to_write('00000000-0000-0000-0000-0000000005e1')) = 0, 'a written row is not written again');
update public.sheet_rows set written_at = now() - interval '1 minute' where sync_id = '00000000-0000-0000-0000-0000000005e1';
update public.leads set stage = 'interested' where phone = '+919877700051';
select pg_temp.check((select stage from public.sheet_rows_to_write('00000000-0000-0000-0000-0000000005e1')) = 'interested', 'a changed lead is written back with its new stage');
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
select pg_temp.check((select count(*) from public.sheet_syncs) = 1 and (select count(*) from public.sheet_lead_results) > 0, 'the admin sees sheet syncs and results');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
select pg_temp.check((select count(*) from public.sheet_syncs) = 0 and (select count(*) from public.sheet_rows) = 0 and (select count(*) from public.sheet_lead_results) = 0, 'another account sees no sheets or leads in them');
reset role;

-- Phase 10: ads
set role service_role;
update public.settings set calling_window_start = '00:00', calling_window_end = '23:59:59', no_sundays = false;
insert into public.agents (id, name, job, status, taking_calls, published_version, current_version)
  values ('00000000-0000-0000-0000-0000000000ad', 'Ad caller', 'instant', 'live', true, 1, 1) on conflict do nothing;
update public.agents set taking_calls = false where job = 'instant' and id <> '00000000-0000-0000-0000-0000000000ad';
insert into public.lead_sources (kind, name, enabled, agent_id, retry_policy) values ('meta', 'Meta (daily)', true, '00000000-0000-0000-0000-0000000000ad', '{"mode": "daily", "days": 4}');
do $$ begin
  insert into public.lead_sources (kind, name, retry_policy) values ('google', 'Bad policy', '{"mode": "daily", "days": 12}');
  raise exception 'FAILED: a 12-day policy was accepted';
exception when check_violation then raise notice 'ok: a daily policy is 1 to 7 days';
end $$;
create temp table ad1 as select public.apply_call_event('{"event": "lead.created", "phone": "9871100001", "name": "Ad Lead", "source": "meta", "ref": "meta:5551", "consent": true,
  "attribution": {"platform": "meta", "campaign_id": "2385001", "campaign_name": "Moonglade Dec", "adset_id": "77", "ad_id": "88", "form_id": "99", "lead_id": "5551", "junk": "x"}}') as r;
select pg_temp.check((select ad_platform = 'meta' and ad_campaign_id = '2385001' and attribution ->> 'form_id' = '99' and not attribution ? 'junk' from public.leads where phone = '+919871100001'), 'an ad lead keeps its campaign, ad set, ad and form');
select pg_temp.check((select leads = 1 and name = 'Moonglade Dec' and project_id is null from public.ad_campaigns where campaign_id = '2385001'), 'its campaign is listed for mapping');
update public.ad_campaigns set project_id = (select id from public.projects order by created_at limit 1) where campaign_id = '2385001';
select pg_temp.check((select project_id is not null from public.leads where phone = '+919871100001'), 'mapping the campaign to a project fills its leads');
select public.apply_call_event('{"event": "lead.created", "phone": "9871100002", "source": "meta", "ref": "meta:5552", "consent": true, "attribution": {"platform": "meta", "campaign_id": "2385001"}}');
select pg_temp.check((select project_id is not null from public.leads where phone = '+919871100002'), 'and new leads from it get the project straight away');
-- unanswered: one try a day for four days
create temp table ad2 as select public.pick_dials(4) as r;
select public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', e ->> 'call_id', 'status', 'no_answer')) from ad2, jsonb_array_elements(ad2.r) e;
select pg_temp.check((select status = 'pending' and next_attempt_at > now() + interval '1 hour' and (next_attempt_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date + 1
  from public.instant_queue where lead_id = (select id from public.leads where phone = '+919871100001')), 'no answer on a daily policy: the next try is tomorrow');
do $$ declare i int; begin
  for i in 2..4 loop
    update public.instant_queue set next_attempt_at = now() where lead_id = (select id from public.leads where phone = '+919871100001') and status = 'pending';
    perform public.apply_call_event(jsonb_build_object('event', 'call.ended', 'call_id', e ->> 'call_id', 'status', 'no_answer')) from jsonb_array_elements(public.pick_dials(4)) e;
  end loop;
end $$;
select pg_temp.check((select status = 'failed' and attempts = 4 from public.instant_queue where lead_id = (select id from public.leads where phone = '+919871100001')), 'after four days of tries it stops');
-- consent is checked when dialling
select public.apply_call_event('{"event": "lead.created", "phone": "9871100003", "source": "meta", "ref": "meta:5553", "attribution": {"platform": "meta", "campaign_id": "2385001"}}');
update public.instant_queue set status = 'canceled' where status = 'pending' and lead_id <> (select id from public.leads where phone = '+919871100003');
select public.pick_dials(4);
select pg_temp.check((select status = 'failed' and error = 'no_consent' from public.instant_queue where lead_id = (select id from public.leads where phone = '+919871100003')), 'an ad lead without permission to call is not dialled');
update public.settings set promo_calling_ready = false;
insert into public.campaigns (id, name, agent_id, list_id, consent_basis) values ('00000000-0000-0000-0000-0000000000c9', 'Cold list', '00000000-0000-0000-0000-0000000000ad', (select list_id from public.campaigns where list_id is not null limit 1), 'promotional');
do $$ begin
  update public.campaigns set status = 'running' where id = '00000000-0000-0000-0000-0000000000c9';
  raise exception 'FAILED: a promotional campaign started without DLT';
exception when raise_exception then
  if sqlerrm like 'FAILED%' then raise; end if;
  raise notice 'ok: a promotional campaign needs the 140-series number and DLT first';
end $$;
-- conversions: reaching a milestone records it and the ones before
update public.leads set stage = 'visit_scheduled' where phone = '+919871100002';
select pg_temp.check((select array_agg(event order by id) = array['QualifiedLead', 'VisitBooked'] from public.ad_conversions where lead_id = (select id from public.leads where phone = '+919871100002')), 'a booked visit sends qualified and visit booked');
update public.leads set stage = 'interested' where phone = '+919871100002';
select pg_temp.check((select count(*) from public.ad_conversions where lead_id = (select id from public.leads where phone = '+919871100002')) = 2, 'going back does not send again');
select pg_temp.check((select count(*) from public.conversions_to_send()) >= 2, 'they wait to be sent');
insert into public.ad_spend (platform, campaign_id, day, campaign_name, spend_inr) values ('meta', '2385001', (now() at time zone 'Asia/Kolkata')::date, 'Moonglade Dec', 3000);
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000001", "email": "aiforkokku@gmail.com", "role": "authenticated"}', false);
select pg_temp.check((select spend_inr = 3000 and leads = 3 and qualified = 1 and visits_booked = 1 from public.ad_campaign_report(current_date - 1, current_date + 1) where campaign_id = '2385001'), 'cost per campaign: spend, leads, qualified and visits add up');
select pg_temp.check(((public.create_list_from_leads('Re-engage Moonglade ads', '{"ad_platform": "meta", "ad_campaign_id": "2385001"}')) ->> 'rows')::int = 3, 'a calling list from one ad campaign''s leads');
do $$ begin
  perform public.attribute_lead((select id from public.leads limit 1), '{"campaign_id": "x"}');
  raise exception 'FAILED: the browser could set attribution';
exception when insufficient_privilege then raise notice 'ok: only the server records attribution';
end $$;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-000000000002", "email": "someone@else.com", "role": "authenticated"}', false);
select pg_temp.check((select count(*) from public.ad_campaigns) = 0 and (select count(*) from public.ad_conversions) = 0 and (select count(*) from public.ad_spend) = 0
  and (select count(*) from public.ad_campaign_report(current_date - 1, current_date + 1)) = 0, 'another account sees no ad data');
reset role;

-- Realtime
select pg_temp.check((select count(*) from pg_publication_tables where pubname = 'supabase_realtime') = 5, 'realtime covers the 5 live tables');

select 'ALL CHECKS PASSED' as result;
