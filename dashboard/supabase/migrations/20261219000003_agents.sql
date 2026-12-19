-- Phase 2: agents. Each change that touches several tables runs as one function, so a
-- half-made agent or a half-published version can never be left behind.
-- These run as the caller (security invoker), so the admin-only rules still apply.

/** Makes a draft agent with its script, projects, capture fields and own facts and rules. */
create function public.create_agent(p jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  aid uuid;
  item jsonb;
  n smallint := 0;
begin
  insert into public.agents (name, role, job, description, template, primary_language, languages, voice, behaviour, job_config, actions, config)
  values (
    coalesce(nullif(trim(p ->> 'name'), ''), 'New agent'),
    p ->> 'role',
    (p ->> 'job')::public.agent_job,
    p ->> 'description',
    p ->> 'template',
    coalesce(p ->> 'primary_language', 'te'),
    coalesce((select array_agg(x) from jsonb_array_elements_text(p -> 'languages') x), '{te,en,hi}'),
    coalesce(p -> 'voice', '{"provider": "piper", "voice_id": "", "language": "te", "speed": 1, "pitch": 0, "ambient": "quiet", "ambient_volume": 0.2}'),
    coalesce(p -> 'behaviour', '{"interruption": 0.5, "silence_timeout_s": 8}'),
    coalesce(p -> 'job_config', '{}'),
    coalesce(p -> 'actions', '{"enabled": false}'),
    coalesce(p -> 'config', '{"recording_notice": true, "ai_disclosure": true, "max_call_s": 600}')
  ) returning id into aid;

  insert into public.scripts (agent_id, opening_line, steps, end_rule, variables, strictness)
  values (
    aid,
    coalesce(p #>> '{script,opening_line}', ''),
    coalesce(p #> '{script,steps}', '[]'),
    coalesce(p #>> '{script,end_rule}', ''),
    coalesce((select array_agg(x) from jsonb_array_elements_text(p #> '{script,variables}') x), '{name,project,source,budget}'),
    coalesce((p #>> '{script,strictness}')::smallint, 50)
  );

  insert into public.agent_projects (agent_id, project_id)
  select aid, x::uuid from jsonb_array_elements_text(coalesce(p -> 'project_ids', '[]')) x;

  if jsonb_typeof(p -> 'capture_fields') = 'array' and jsonb_array_length(p -> 'capture_fields') > 0 then
    for item in select * from jsonb_array_elements(p -> 'capture_fields') loop
      n := n + 1;
      insert into public.capture_fields (agent_id, key, label, type, options, required, sort)
      values (aid, item ->> 'key', item ->> 'label', coalesce(item ->> 'type', 'text')::public.field_type,
              coalesce((select array_agg(x) from jsonb_array_elements_text(item -> 'options') x), '{}'),
              coalesce((item ->> 'required')::boolean, false), n);
    end loop;
  else
    insert into public.capture_fields (agent_id, key, label, type, options, required, sort)
    select aid, key, label, type, options, required, sort from public.capture_fields where agent_id is null;
  end if;

  insert into public.knowledge_items (agent_id, type, tag, body, source)
  select aid, 'fact', x ->> 'tag', x ->> 'body', 'text' from jsonb_array_elements(coalesce(p -> 'facts', '[]')) x where length(x ->> 'body') > 0;
  insert into public.knowledge_items (agent_id, type, tag, body, source)
  select aid, 'rule', x ->> 'tag', x ->> 'body', 'text' from jsonb_array_elements(coalesce(p -> 'rules', '[]')) x where length(x ->> 'body') > 0;

  return aid;
end $$;

/** Saves a numbered version of the agent. With publish it also goes live on that version. */
create function public.save_agent_version(p_agent uuid, p_snapshot jsonb, p_note text default null, p_publish boolean default false)
returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  a public.agents;
  v integer;
begin
  select * into a from public.agents where id = p_agent for update;
  if not found then raise exception 'No such agent'; end if;
  if a.status = 'archived' then raise exception 'An archived agent cannot be changed'; end if;
  v := a.current_version + 1;
  insert into public.agent_versions (agent_id, version, snapshot, note) values (p_agent, v, p_snapshot, p_note);
  if p_publish then
    update public.agents set current_version = v, published_version = v, status = 'live', taking_calls = true where id = p_agent;
  else
    update public.agents set current_version = v where id = p_agent;
  end if;
  return v;
end $$;

/** Copies an agent as a new draft: settings, script, projects, capture fields and its own knowledge. */
create function public.duplicate_agent(p_agent uuid, p_name text default null) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare aid uuid;
begin
  insert into public.agents (name, role, job, description, template, primary_language, languages, voice, behaviour, job_config, actions, config)
  select coalesce(nullif(trim(p_name), ''), name || ' (copy)'), role, job, description, template, primary_language, languages, voice, behaviour, job_config, actions, config
  from public.agents where id = p_agent
  returning id into aid;
  if aid is null then raise exception 'No such agent'; end if;
  insert into public.scripts (agent_id, opening_line, steps, end_rule, variables, strictness, raw_prompt)
  select aid, opening_line, steps, end_rule, variables, strictness, raw_prompt from public.scripts where agent_id = p_agent;
  insert into public.agent_projects (agent_id, project_id) select aid, project_id from public.agent_projects where agent_id = p_agent;
  insert into public.capture_fields (agent_id, key, label, type, options, required, sort)
  select aid, key, label, type, options, required, sort from public.capture_fields where agent_id = p_agent;
  insert into public.knowledge_items (agent_id, project_id, type, tag, body, source, active)
  select aid, project_id, type, tag, body, source, active from public.knowledge_items where agent_id = p_agent;
  return aid;
end $$;

/**
 * Puts a saved version back into the working copy (settings, script, projects, capture fields).
 * What callers hear does not change until the agent is published again.
 */
create function public.restore_agent_version(p_agent uuid, p_version integer) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  src jsonb;
  item jsonb;
  n smallint := 0;
begin
  select snapshot -> 'source' into src from public.agent_versions where agent_id = p_agent and version = p_version;
  if src is null then raise exception 'Version % has nothing to restore', p_version; end if;

  update public.agents set
    name = coalesce(src #>> '{agent,name}', name),
    role = src #>> '{agent,role}',
    description = src #>> '{agent,description}',
    primary_language = coalesce(src #>> '{agent,primary_language}', primary_language),
    languages = coalesce((select array_agg(x) from jsonb_array_elements_text(src #> '{agent,languages}') x), languages),
    voice = coalesce(src #> '{agent,voice}', voice),
    behaviour = coalesce(src #> '{agent,behaviour}', behaviour),
    job_config = coalesce(src #> '{agent,job_config}', job_config),
    actions = coalesce(src #> '{agent,actions}', actions),
    config = coalesce(src #> '{agent,config}', config)
  where id = p_agent;

  update public.scripts set
    opening_line = coalesce(src #>> '{script,opening_line}', ''),
    steps = coalesce(src #> '{script,steps}', '[]'),
    end_rule = coalesce(src #>> '{script,end_rule}', ''),
    variables = coalesce((select array_agg(x) from jsonb_array_elements_text(src #> '{script,variables}') x), variables),
    strictness = coalesce((src #>> '{script,strictness}')::smallint, strictness),
    raw_prompt = src #>> '{script,raw_prompt}'
  where agent_id = p_agent;

  if src ? 'project_ids' then
    delete from public.agent_projects where agent_id = p_agent;
    insert into public.agent_projects (agent_id, project_id)
    select p_agent, x::uuid from jsonb_array_elements_text(src -> 'project_ids') x
    where exists (select 1 from public.projects where id = x::uuid);
  end if;

  if jsonb_typeof(src -> 'capture_fields') = 'array' then
    delete from public.capture_fields where agent_id = p_agent;
    for item in select * from jsonb_array_elements(src -> 'capture_fields') loop
      n := n + 1;
      insert into public.capture_fields (agent_id, key, label, type, options, required, sort)
      values (p_agent, item ->> 'key', item ->> 'label', coalesce(item ->> 'type', 'text')::public.field_type,
              coalesce((select array_agg(x) from jsonb_array_elements_text(item -> 'options') x), '{}'),
              coalesce((item ->> 'required')::boolean, false), n);
    end loop;
  end if;
end $$;

/** Calls, people reached and qualified leads per agent: today (India time) and all time. */
create view public.agent_stats with (security_invoker = true) as
select
  agent_id,
  count(*) filter (where started_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')) as calls_today,
  count(distinct lead_id) filter (where started_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')) as leads_today,
  count(*) filter (where outcome = 'qualified' and started_at >= (date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')) as qualified_today,
  coalesce(sum(duration_s), 0) as seconds_total
from public.calls
where agent_id is not null and not dry_run
group by agent_id;

grant select on public.agent_stats to authenticated, service_role;
grant execute on function public.create_agent(jsonb), public.save_agent_version(uuid, jsonb, text, boolean),
  public.duplicate_agent(uuid, text), public.restore_agent_version(uuid, integer) to authenticated, service_role;

-- Integrations are no longer a fixed list: any tool (Meta Ads, Google Ads, LinkedIn, Teams,
-- Outlook, Gmail and so on) gets a row under its own short name. Secrets still live in Vault.
alter table public.integrations drop constraint if exists integrations_kind_check;
alter table public.integrations add constraint integrations_kind_format check (kind ~ '^[a-z][a-z0-9_]{1,40}$');
alter table public.integrations add column if not exists auth_type text not null default 'api_key' check (auth_type in ('api_key', 'oauth', 'webhook', 'none'));
