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

-- Realtime
select pg_temp.check((select count(*) from pg_publication_tables where pubname = 'supabase_realtime') = 5, 'realtime covers the 5 live tables');

select 'ALL CHECKS PASSED' as result;
