-- Phase 5: instant leads and campaigns. The queue lives here: who is called next, when a
-- retry is due, and when a campaign is done. The dialler (pick_dials) is run by the edge
-- functions whenever something changes (a new lead, a call ending, a tick from n8n), so the
-- 4-line limit, the calling windows and DNC are all decided in one place.

alter table public.instant_queue add column if not exists reason text not null default 'new_lead';
alter table public.instant_queue add column if not exists source text;
alter table public.lead_sources drop constraint if exists lead_sources_kind_check;
alter table public.lead_sources add constraint lead_sources_kind_check
  check (kind in ('meta', 'google', 'website', 'social', 'portal', 'portal_email', 'whatsapp', 'manual', 'csv'));
alter table public.dnc drop constraint if exists dnc_source_check;
alter table public.dnc add constraint dnc_source_check check (source in ('manual', 'upload', 'call_opt_out', 'whatsapp_opt_out', 'trai'));
create index if not exists instant_queue_due on public.instant_queue (next_attempt_at) where status = 'pending';
create index if not exists campaign_contacts_due on public.campaign_contacts (campaign_id, next_attempt_at) where status = 'queued';

/** The next time a calling window opens, in its time zone. */
create function public.next_window(p_start time, p_end time, p_tz text default 'Asia/Kolkata', p_no_sundays boolean default true)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_local timestamp := now() at time zone p_tz;
  v_day date := v_local::date;
begin
  if v_local::time >= p_start and v_local::time < p_end and not (p_no_sundays and extract(isodow from v_local) = 7) then return now(); end if;
  if v_local::time >= p_start then v_day := v_day + 1; end if;
  if p_no_sundays and extract(isodow from v_day) = 7 then v_day := v_day + 1; end if;
  return (v_day + p_start) at time zone p_tz;
end $$;

/**
 * Puts a lead in the instant-call queue. The agent is the one set for the lead's source
 * (Instant leads, Sources), else a live instant agent that takes that source, else (for a
 * callback) the agent who spoke to them last.
 */
create function public.enqueue_instant(p_lead uuid, p_source text, p_at timestamptz default now(), p_reason text default 'new_lead', p_agent uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
  v_agent uuid := p_agent;
  v_queue uuid;
begin
  select * into l from public.leads where id = p_lead;
  if not found then return jsonb_build_object('queued', false, 'reason', 'no_lead'); end if;
  if l.dnc then return jsonb_build_object('queued', false, 'reason', 'dnc'); end if;
  select id into v_queue from public.instant_queue where lead_id = p_lead and status in ('pending', 'dialling') limit 1;
  if v_queue is not null then
    -- A callback time replaces an earlier plan for the same lead.
    if p_reason = 'callback' then update public.instant_queue set next_attempt_at = p_at, reason = 'callback' where id = v_queue and status = 'pending'; end if;
    return jsonb_build_object('queued', false, 'reason', 'already_queued', 'queue_id', v_queue);
  end if;
  -- A source the admin switched off: its new leads are saved but not called.
  if p_reason = 'new_lead' and exists (select 1 from public.lead_sources where kind = p_source)
     and not exists (select 1 from public.lead_sources where kind = p_source and enabled) then
    return jsonb_build_object('queued', false, 'reason', 'source_off');
  end if;
  if v_agent is not null and not exists (select 1 from public.agents where id = v_agent and status = 'live' and taking_calls) then v_agent := null; end if;
  if v_agent is null then
    select s.agent_id into v_agent from public.lead_sources s join public.agents a on a.id = s.agent_id
    where s.enabled and s.kind = p_source and a.status = 'live' and a.taking_calls order by s.updated_at desc limit 1;
  end if;
  if v_agent is null then
    select id into v_agent from public.agents
    where job = 'instant' and status = 'live' and taking_calls
      and (coalesce(jsonb_array_length(job_config -> 'sources'), 0) = 0 or job_config -> 'sources' ? p_source or p_reason <> 'new_lead')
    order by updated_at desc limit 1;
  end if;
  if v_agent is null and p_reason <> 'new_lead' then
    select c.agent_id into v_agent from public.calls c join public.agents a on a.id = c.agent_id
    where c.lead_id = p_lead and a.status = 'live' and a.taking_calls order by coalesce(c.started_at, c.queued_at) desc limit 1;
  end if;
  if v_agent is null then return jsonb_build_object('queued', false, 'reason', 'no_instant_agent'); end if;
  insert into public.instant_queue (lead_id, agent_id, source_id, status, next_attempt_at, reason, source)
  values (p_lead, v_agent, (select id from public.lead_sources where kind = p_source and enabled order by updated_at desc limit 1), 'pending', p_at, p_reason, p_source)
  returning id into v_queue;
  return jsonb_build_object('queued', true, 'queue_id', v_queue, 'agent_id', v_agent, 'at', p_at);
end $$;

/** After a queued or campaign call ends: done, a retry at the agent's or campaign's next delay, or given up. */
create function public.after_dial(p_call uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.calls;
  q public.instant_queue;
  cc public.campaign_contacts;
  k public.campaigns;
  v_reached boolean;
  v_delays jsonb;
  v_max integer;
begin
  select * into c from public.calls where id = p_call;
  if not found then return; end if;
  v_reached := c.answered_at is not null and c.outcome is distinct from 'voicemail';

  if c.queue_id is not null then
    select * into q from public.instant_queue where id = c.queue_id for update;
    select (job_config -> 'retries_min'), coalesce((job_config ->> 'max_attempts')::integer, 3) into v_delays, v_max from public.agents where id = q.agent_id;
    v_delays := case when jsonb_typeof(v_delays) = 'array' and jsonb_array_length(v_delays) > 0 then v_delays else '[10, 60, 240]' end;
    if v_reached or c.dry_run then
      update public.instant_queue set status = 'done', last_call_id = c.id, error = null where id = q.id;
    elsif q.status = 'canceled' then
      null;
    elsif q.attempts >= v_max then
      update public.instant_queue set status = 'failed', last_call_id = c.id, error = 'Not reached after ' || q.attempts || ' tries' where id = q.id;
    else
      update public.instant_queue set status = 'pending', last_call_id = c.id,
        next_attempt_at = now() + make_interval(mins => coalesce((v_delays ->> least(q.attempts, jsonb_array_length(v_delays)) - 1)::integer, 60)),
        error = case when c.status = 'failed' then left(c.end_reason, 300) end
      where id = q.id;
    end if;
  end if;

  if c.campaign_id is not null then
    select * into k from public.campaigns where id = c.campaign_id;
    select * into cc from public.campaign_contacts where campaign_id = c.campaign_id and phone = c.to_e164 for update;
    if cc.id is not null then
      v_delays := case when jsonb_typeof(k.retry_policy -> 'delays_min') = 'array' and jsonb_array_length(k.retry_policy -> 'delays_min') > 0 then k.retry_policy -> 'delays_min' else '[30, 180, 1440]' end;
      update public.campaign_contacts set last_call_id = c.id, last_attempt_at = coalesce(c.ended_at, now()), last_outcome = coalesce(c.outcome, c.status::text),
        status = case
          when cc.status in ('skipped_dnc', 'canceled') then cc.status
          when v_reached then 'done'::public.contact_status
          when cc.attempts >= k.max_attempts then 'max_attempts'::public.contact_status
          else 'queued'::public.contact_status end,
        next_attempt_at = case when not v_reached and cc.attempts < k.max_attempts
          then now() + make_interval(mins => coalesce((v_delays ->> least(cc.attempts, jsonb_array_length(v_delays)) - 1)::integer, 60)) else next_attempt_at end
      where id = cc.id;
    end if;
    if k.status = 'running' and not exists (select 1 from public.campaign_contacts where campaign_id = k.id and status in ('queued', 'dialling')) then
      update public.campaigns set status = 'completed', finished_at = now() where id = k.id;
      insert into public.notifications (kind, title, body, link, data)
      values ('campaign_finished', 'Campaign finished', k.name, '/campaigns/' || k.id, jsonb_build_object('campaign_id', k.id));
    end if;
  end if;
end $$;

/** When n8n could not be reached or refused the call: the call fails, its line is freed, and its queue item gets its retry. */
create or replace function public.fail_call(p_call uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.calls set status = 'failed', outcome = 'failed', end_reason = left(p_reason, 500), ended_at = now()
  where id = p_call and status in ('queued', 'ringing', 'in_progress');
  perform public.release_line(p_call);
  perform public.after_dial(p_call);
end $$;

/**
 * Takes the next calls to make, while lines are free: instant leads first (callbacks at their
 * time first of all), then running campaigns within their own window and share of the lines.
 * Each pick goes through start_call (agent live, DNC, calling window, a line). Returns what to
 * send to n8n as call.start, one entry per call.
 */
create function public.pick_dials(p_limit integer default 4) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.settings;
  v_out jsonb := '[]';
  v_n integer := 0;
  v_guard integer := 0;
  r record;
  v_res jsonb;
  v_local timestamp;
begin
  select * into s from public.settings where id = 1;
  update public.campaigns set status = 'running', started_at = coalesce(started_at, now()) where status = 'scheduled' and starts_at <= now();

  loop
    v_guard := v_guard + 1;
    exit when v_n >= p_limit or v_guard > 200;
    exit when not exists (select 1 from public.call_lines where state = 'idle' and id <= s.max_concurrent_lines);

    -- 1. Instant leads and callbacks that are due.
    select q.id, q.agent_id, q.lead_id, q.attempts, q.source, q.reason, l.phone, l.name, p.name as project
      into r
    from public.instant_queue q join public.leads l on l.id = q.lead_id left join public.projects p on p.id = l.project_id
    where q.status = 'pending' and q.next_attempt_at <= now()
    order by (q.reason = 'callback') desc, q.next_attempt_at
    limit 1 for update of q skip locked;
    if found then
      v_res := public.start_call(jsonb_build_object('agent_id', r.agent_id, 'phone', r.phone, 'lead_id', r.lead_id, 'queue_id', r.id, 'attempt', r.attempts + 1, 'source', r.source));
      if (v_res ->> 'ok')::boolean then
        update public.instant_queue set status = 'dialling', attempts = attempts + 1, first_dial_at = coalesce(first_dial_at, now()), last_call_id = (v_res ->> 'call_id')::uuid, error = null where id = r.id;
        v_out := v_out || jsonb_build_array(v_res || jsonb_build_object('queue_id', r.id, 'reason', r.reason,
          'variables', jsonb_strip_nulls(jsonb_build_object('name', r.name, 'source', r.source, 'project', r.project, 'reason', r.reason))));
        v_n := v_n + 1;
      elsif v_res ->> 'reason' = 'no_free_line' then
        exit;
      elsif v_res ->> 'reason' = 'outside_window' then
        update public.instant_queue set next_attempt_at = public.next_window(s.calling_window_start, s.calling_window_end, s.timezone, s.no_sundays) where id = r.id;
      elsif v_res ->> 'reason' = 'dnc' then
        update public.instant_queue set status = 'canceled', error = 'On the DNC list' where id = r.id;
      else
        update public.instant_queue set status = 'failed', error = coalesce(v_res ->> 'reason', 'could not start') where id = r.id;
      end if;
      continue;
    end if;

    -- 2. Running campaigns, inside their own window and under their share of the lines.
    v_local := now() at time zone s.timezone;
    select cc.id, cc.phone, cc.lead_id, cc.attempts, cc.variables, k.id as campaign_id, k.agent_id, l.name
      into r
    from public.campaign_contacts cc
    join public.campaigns k on k.id = cc.campaign_id
    left join public.leads l on l.id = cc.lead_id
    where k.status = 'running' and cc.status = 'queued' and coalesce(cc.next_attempt_at, now()) <= now()
      and v_local::time >= k.window_start and v_local::time < k.window_end
      and not (k.no_sundays and extract(isodow from v_local) = 7)
      and (select count(*) from public.calls x where x.campaign_id = k.id and x.status in ('queued', 'ringing', 'in_progress')) < k.concurrency_share
    order by cc.next_attempt_at nulls first, cc.id
    limit 1 for update of cc skip locked;
    exit when not found;
    v_res := public.start_call(jsonb_build_object('agent_id', r.agent_id, 'phone', r.phone, 'lead_id', r.lead_id, 'campaign_id', r.campaign_id, 'attempt', r.attempts + 1, 'source', 'campaign'));
    if (v_res ->> 'ok')::boolean then
      update public.campaign_contacts set status = 'dialling', attempts = attempts + 1, last_call_id = (v_res ->> 'call_id')::uuid, last_attempt_at = now(),
        lead_id = coalesce(lead_id, (v_res ->> 'lead_id')::uuid) where id = r.id;
      v_out := v_out || jsonb_build_array(v_res || jsonb_build_object('campaign_id', r.campaign_id,
        'variables', coalesce(r.variables, '{}') || jsonb_strip_nulls(jsonb_build_object('name', coalesce(r.variables ->> 'name', r.name)))));
      v_n := v_n + 1;
    elsif v_res ->> 'reason' = 'no_free_line' then
      exit;
    elsif v_res ->> 'reason' = 'dnc' then
      update public.campaign_contacts set status = 'skipped_dnc' where id = r.id;
    elsif v_res ->> 'reason' = 'outside_window' then
      update public.campaign_contacts set next_attempt_at = public.next_window(s.calling_window_start, s.calling_window_end, s.timezone, s.no_sundays) where id = r.id;
    elsif v_res ->> 'reason' in ('agent_not_live', 'agent_archived', 'no_agent') then
      update public.campaigns set status = 'paused' where id = r.campaign_id;
      insert into public.notifications (kind, title, body, link, data)
      values ('system', 'Campaign paused', 'Its agent is not live and taking calls.', '/campaigns/' || r.campaign_id, jsonb_build_object('campaign_id', r.campaign_id));
    else
      update public.campaign_contacts set status = 'failed', last_outcome = v_res ->> 'reason' where id = r.id;
    end if;
  end loop;
  return v_out;
end $$;

-- ============================================================ campaign lists (the admin, from the console)

/**
 * Saves an uploaded list. rows: [{phone, name?, variables?}]. Numbers are cleaned to E.164;
 * bad numbers and repeats are counted and left out; numbers on the DNC list are kept but
 * counted (a campaign skips them).
 */
create function public.create_campaign_list(p_name text, p_rows jsonb, p_column_map jsonb default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_list uuid;
  v_total integer := jsonb_array_length(coalesce(p_rows, '[]'));
  v_invalid integer;
  v_inserted integer;
  v_dnc integer;
begin
  if v_total = 0 then raise exception 'The list is empty'; end if;
  if v_total > 20000 then raise exception 'At most 20,000 rows per list'; end if;
  insert into public.campaign_lists (name, source, column_map) values (coalesce(nullif(trim(p_name), ''), 'Uploaded list'), 'upload', p_column_map) returning id into v_list;
  with src as (
    select public.any_e164(x ->> 'phone') as phone, nullif(trim(x ->> 'name'), '') as name,
           case when jsonb_typeof(x -> 'variables') = 'object' then x -> 'variables' else '{}' end as variables
    from jsonb_array_elements(p_rows) x
  ), ins as (
    insert into public.campaign_list_rows (list_id, phone, name, lead_id, variables)
    select v_list, s.phone, s.name, (select l.id from public.leads l where l.phone = s.phone), s.variables
    from src s where s.phone is not null
    on conflict (list_id, phone) do nothing
    returning phone
  )
  select (select count(*) from src where phone is null), (select count(*) from ins), (select count(*) from ins where phone in (select phone from public.dnc))
    into v_invalid, v_inserted, v_dnc;
  update public.campaign_lists set row_count = v_inserted, invalid_count = v_invalid, duplicate_count = v_total - v_invalid - v_inserted, dnc_count = v_dnc where id = v_list;
  return jsonb_build_object('list_id', v_list, 'rows', v_inserted, 'invalid', v_invalid, 'duplicates', v_total - v_invalid - v_inserted, 'dnc', v_dnc);
end $$;

/** A list from leads already in the console. filter: {stages?: [...], project_id?, source?, hot?} */
create function public.create_list_from_leads(p_name text, p_filter jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare v_list uuid; v_n integer;
begin
  insert into public.campaign_lists (name, source, filter) values (coalesce(nullif(trim(p_name), ''), 'Leads'), 'filter', p_filter) returning id into v_list;
  insert into public.campaign_list_rows (list_id, phone, name, lead_id, variables)
  select v_list, l.phone, l.name, l.id, jsonb_strip_nulls(jsonb_build_object('name', l.name, 'project', p.name))
  from public.leads l left join public.projects p on p.id = l.project_id
  where not l.dnc
    and (p_filter -> 'stages' is null or jsonb_array_length(p_filter -> 'stages') = 0 or l.stage::text in (select jsonb_array_elements_text(p_filter -> 'stages')))
    and (nullif(p_filter ->> 'project_id', '') is null or l.project_id = (p_filter ->> 'project_id')::uuid)
    and (nullif(p_filter ->> 'source', '') is null or l.source = p_filter ->> 'source')
    and (not coalesce((p_filter ->> 'hot')::boolean, false) or l.is_hot)
  on conflict (list_id, phone) do nothing;
  get diagnostics v_n = row_count;
  update public.campaign_lists set row_count = v_n where id = v_list;
  return jsonb_build_object('list_id', v_list, 'rows', v_n, 'invalid', 0, 'duplicates', 0, 'dnc', 0);
end $$;

/** Fills a campaign from its list (numbers on the DNC list are marked skipped) and starts or schedules it. */
create function public.launch_campaign(p_campaign uuid) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare k public.campaigns; v_n integer;
begin
  select * into k from public.campaigns where id = p_campaign for update;
  if not found then raise exception 'No such campaign'; end if;
  if k.status not in ('draft', 'scheduled', 'paused') then raise exception 'The campaign is %', k.status; end if;
  if not exists (select 1 from public.agents where id = k.agent_id and status = 'live' and taking_calls) then
    raise exception 'Its agent is not live and taking calls. Publish the agent and turn on Taking calls first.';
  end if;
  insert into public.campaign_contacts (campaign_id, lead_id, phone, variables, status)
  select k.id, r.lead_id, r.phone, r.variables || jsonb_strip_nulls(jsonb_build_object('name', r.name)),
         case when exists (select 1 from public.dnc d where d.phone = r.phone) then 'skipped_dnc'::public.contact_status else 'queued'::public.contact_status end
  from public.campaign_list_rows r where r.list_id = k.list_id
  on conflict (campaign_id, phone) do nothing;
  get diagnostics v_n = row_count;
  update public.campaigns set status = case when starts_at > now() then 'scheduled'::public.campaign_status else 'running'::public.campaign_status end,
    started_at = case when starts_at > now() then started_at else coalesce(started_at, now()) end
  where id = k.id;
  return jsonb_build_object('added', v_n, 'status', (select status from public.campaigns where id = k.id));
end $$;

/** Stops a campaign for good: queued contacts are cancelled; calls already on the line finish. */
create function public.stop_campaign(p_campaign uuid) returns void
language sql security invoker set search_path = '' as $$
  update public.campaign_contacts set status = 'canceled' where campaign_id = p_campaign and status = 'queued';
  update public.campaigns set status = 'stopped', finished_at = now() where id = p_campaign and status in ('draft', 'scheduled', 'running', 'paused');
$$;

-- ============================================================ what the pages read

create view public.campaign_progress with (security_invoker = true) as
select k.id as campaign_id,
  count(cc.id)::integer as contacts,
  count(cc.id) filter (where cc.status = 'queued')::integer as queued,
  count(cc.id) filter (where cc.status = 'dialling')::integer as dialling,
  count(cc.id) filter (where cc.status = 'done')::integer as reached,
  count(cc.id) filter (where cc.status = 'max_attempts')::integer as not_reached,
  count(cc.id) filter (where cc.status = 'skipped_dnc')::integer as skipped_dnc,
  count(cc.id) filter (where cc.status in ('failed', 'canceled'))::integer as dropped,
  (select count(*) from public.calls c where c.campaign_id = k.id and not c.dry_run)::integer as calls,
  (select count(*) from public.calls c where c.campaign_id = k.id and c.outcome = 'qualified')::integer as qualified,
  (select count(*) from public.calls c where c.campaign_id = k.id and c.outcome in ('qualified', 'interested'))::integer as interested,
  (select coalesce(sum(c.duration_s), 0) from public.calls c where c.campaign_id = k.id)::integer as seconds
from public.campaigns k
left join public.campaign_contacts cc on cc.campaign_id = k.id
group by k.id;

create view public.instant_feed with (security_invoker = true) as
select q.id, q.status, q.reason, q.source, q.attempts, q.received_at, q.next_attempt_at, q.first_dial_at, q.error, q.last_call_id,
  q.lead_id, l.name as lead_name, l.phone, l.is_hot, l.stage as lead_stage,
  q.agent_id, a.name as agent_name,
  extract(epoch from (q.first_dial_at - q.received_at))::integer as speed_s,
  c.status as call_status, c.outcome as call_outcome, c.answered_at
from public.instant_queue q
join public.leads l on l.id = q.lead_id
left join public.agents a on a.id = q.agent_id
left join public.calls c on c.id = q.last_call_id;

grant select on public.campaign_progress, public.instant_feed to authenticated, service_role;
revoke execute on function public.enqueue_instant(uuid, text, timestamptz, text, uuid), public.after_dial(uuid), public.pick_dials(integer) from public, anon, authenticated;
grant execute on function public.enqueue_instant(uuid, text, timestamptz, text, uuid), public.after_dial(uuid), public.pick_dials(integer) to service_role;
grant execute on function public.next_window(time, time, text, boolean) to authenticated, service_role;
grant execute on function public.create_campaign_list(text, jsonb, jsonb), public.create_list_from_leads(text, jsonb),
  public.launch_campaign(uuid), public.stop_campaign(uuid) to authenticated, service_role;

-- ============================================================ events, with the queue

/**
 * Applies one event from n8n. Each event is applied once: the key is "<call>:<event>", and a
 * repeat of one that worked returns {duplicate: true} and changes nothing. A repeat of one that
 * failed is tried again.
 *   call.ringing   {call_id?|provider_call_id, direction?, from?, to?, at?}   inbound: creates the call
 *   call.answered  {call_id|provider_call_id, at?}
 *   call.ended     {call_id|provider_call_id, status?, duration_s?, end_reason?, recording_url?, cost_inr?, at?}
 *   call.analyzed  {call_id|provider_call_id, outcome?, summary?, transcript?, extracted?, insights?, recording_path?, opt_out?}
 *   lead.created   {phone, name?, email?, source?, source_ref?, project_id?, consent?, ref?}
 *   action.done    {call_id|provider_call_id, action, ok?, detail?}
 *   error          {call_id?|provider_call_id?, message, workflow?, ref?}
 *   call.fields    {call_id|provider_call_id, fields: {...}}            answers saved live during the call
 *   whatsapp.in    {phone, text, name?, intent?: stop|callback|call_now|other, callback_at?, ref?}
 * Since phase 5, lead.created also puts the lead in the instant-call queue (unless call: false).
 */
create or replace function public.apply_call_event(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_event text := p ->> 'event';
  v_pcid text := nullif(p ->> 'provider_call_id', '');
  v_call uuid := nullif(p ->> 'call_id', '')::uuid;
  v_at timestamptz := coalesce(nullif(p ->> 'at', '')::timestamptz, now());
  v_key text;
  v_eid uuid;
  v_out jsonb := '{}';
  c public.calls;
  v_lead uuid;
  v_agent public.agents;
  v_number uuid;
  v_line smallint;
  v_outcome text;
  v_status public.call_status;
  v_extracted jsonb;
  v_name text;
begin
  if v_event is null or v_event not in ('call.ringing', 'call.answered', 'call.ended', 'call.analyzed', 'lead.created', 'action.done', 'error', 'call.fields', 'whatsapp.in') then
    return jsonb_build_object('ok', false, 'error', 'unknown event ' || coalesce(v_event, '(none)'));
  end if;
  -- A lead or message without its own ref counts once per phone per hour, so a person who enquires again later is not ignored.
  v_key := case when v_event in ('lead.created', 'whatsapp.in') and nullif(p ->> 'ref', '') is null
    then coalesce(public.any_e164(p ->> 'phone'), gen_random_uuid()::text) || ':' || to_char(now(), 'YYYY-MM-DD"T"HH24')
    else coalesce(v_call::text, v_pcid, nullif(p ->> 'ref', ''), public.any_e164(p ->> 'phone'), gen_random_uuid()::text) end || ':' || v_event;

  insert into public.webhook_events (direction, event, provider_call_id, idempotency_key, payload)
  values ('in', v_event, v_pcid, v_key, p)
  on conflict (idempotency_key) do update set attempts = public.webhook_events.attempts + 1, payload = excluded.payload, status = 'received', error = null
    where public.webhook_events.status = 'failed'
  returning id into v_eid;
  if v_eid is null then return jsonb_build_object('ok', true, 'duplicate', true); end if;

  begin
    if v_call is null and v_pcid is not null then select id into v_call from public.calls where provider_call_id = v_pcid; end if;
    if v_call is not null then select * into c from public.calls where id = v_call; end if;

    if v_event = 'call.ringing' then
      if c.id is null and p ->> 'direction' = 'inbound' then
        -- A new incoming call: which number was called, which agent answers it, who is calling.
        select n.id into v_number from public.numbers n where n.e164 = public.any_e164(p ->> 'to');
        select * into v_agent from public.agents
          where number_id = v_number and status = 'live' and taking_calls and v_number is not null
          order by updated_at desc limit 1;
        if public.any_e164(p ->> 'from') is not null then
          insert into public.leads (phone, source, channel) values (public.any_e164(p ->> 'from'), 'inbound_call', 'phone')
          on conflict (phone) do update set updated_at = now()
          returning id into v_lead;
        end if;
        insert into public.calls (provider_call_id, direction, agent_id, agent_version, lead_id, number_id, from_e164, to_e164, status, started_at)
        values (v_pcid, 'inbound', v_agent.id, v_agent.published_version, v_lead, v_number, p ->> 'from', p ->> 'to', 'ringing', v_at)
        returning * into c;
        if v_agent.id is null then
          update public.calls set status = 'canceled', end_reason = 'no_agent_for_number', ended_at = now() where id = c.id;
          v_out := jsonb_build_object('call_id', c.id, 'accept', false, 'reason', 'no_agent_for_number');
        else
          v_line := public.claim_line(c.id, v_agent.id, v_lead);
          if v_line is null then
            update public.calls set status = 'busy', end_reason = 'no_free_line', ended_at = now() where id = c.id;
            v_out := jsonb_build_object('call_id', c.id, 'accept', false, 'reason', 'no_free_line');
          else
            perform public.set_line_state(c.id, 'ringing');
            v_out := jsonb_build_object('call_id', c.id, 'accept', true, 'line_id', v_line, 'agent_id', v_agent.id, 'agent_version', v_agent.published_version, 'lead_id', v_lead,
              'memory', (select jsonb_build_object('summary', m.summary, 'facts', m.facts) from public.caller_memory m, public.settings s
                         where m.phone = public.any_e164(p ->> 'from') and s.id = 1 and s.caller_memory_enabled));
          end if;
        end if;
      elsif c.id is null then
        raise exception 'no such call';
      else
        update public.calls set status = 'ringing', provider_call_id = coalesce(provider_call_id, v_pcid), started_at = coalesce(started_at, v_at)
        where id = c.id and status = 'queued';
        perform public.set_line_state(c.id, 'ringing');
        v_out := jsonb_build_object('call_id', c.id);
      end if;

    elsif v_event = 'call.answered' then
      if c.id is null then raise exception 'no such call'; end if;
      update public.calls set status = 'in_progress', answered_at = coalesce(answered_at, v_at), started_at = coalesce(started_at, v_at),
        provider_call_id = coalesce(provider_call_id, v_pcid)
      where id = c.id and status in ('queued', 'ringing');
      perform public.set_line_state(c.id, 'talking');
      v_out := jsonb_build_object('call_id', c.id);

    elsif v_event = 'call.ended' then
      if c.id is null then raise exception 'no such call'; end if;
      v_status := coalesce(nullif(p ->> 'status', '')::public.call_status, case when c.answered_at is not null then 'completed'::public.call_status else 'no_answer'::public.call_status end);
      update public.calls set
        status = v_status,
        ended_at = v_at,
        duration_s = coalesce((p ->> 'duration_s')::integer, case when answered_at is not null then greatest(0, extract(epoch from v_at - answered_at))::integer else 0 end),
        end_reason = coalesce(nullif(p ->> 'end_reason', ''), end_reason),
        recording_url = coalesce(nullif(p ->> 'recording_url', ''), recording_url),
        cost_inr = coalesce((p ->> 'cost_inr')::numeric, cost_inr),
        outcome = coalesce(outcome, case v_status when 'no_answer' then 'no_answer' when 'busy' then 'busy' when 'failed' then 'failed' else null end)
      where id = c.id
      returning * into c;
      perform public.release_line(c.id);
      if c.lead_id is not null and not c.dry_run then
        update public.leads set last_contacted_at = v_at where id = c.lead_id;
        if c.answered_at is not null then perform public.advance_stage(c.lead_id, 'contacted'); end if;
        insert into public.lead_events (lead_id, kind, title, data, call_id)
        values (c.lead_id, 'call', initcap(c.direction::text) || ' call · ' || replace(v_status::text, '_', ' '),
                jsonb_build_object('status', v_status, 'duration_s', c.duration_s, 'agent_id', c.agent_id), c.id);
      end if;
      perform public.after_dial(c.id);
      v_out := jsonb_build_object('call_id', c.id, 'status', v_status);

    elsif v_event = 'call.analyzed' then
      if c.id is null then raise exception 'no such call'; end if;
      v_outcome := (select key from public.outcome_definitions where key = p ->> 'outcome');
      v_extracted := case when jsonb_typeof(p -> 'extracted') = 'object' then p -> 'extracted' else '{}' end;
      if coalesce((p ->> 'opt_out')::boolean, false) then v_outcome := 'dnc_requested'; end if;
      update public.calls set
        outcome = coalesce(v_outcome, outcome),
        summary = coalesce(nullif(p ->> 'summary', ''), summary),
        transcript = coalesce(p -> 'transcript', transcript),
        extracted = extracted || v_extracted,
        insights = insights || case when jsonb_typeof(p -> 'insights') = 'object' then p -> 'insights' else '{}' end,
        recording_path = coalesce(nullif(p ->> 'recording_path', ''), recording_path)
      where id = c.id
      returning * into c;
      if not c.dry_run and c.lead_id is not null then
        v_name := nullif(trim(v_extracted ->> 'name'), '');
        update public.leads set captured = captured || (v_extracted - 'name'), name = coalesce(name, v_name),
          is_hot = is_hot or c.outcome = 'qualified',
          next_action = case when c.outcome = 'callback' then 'Call back' else next_action end,
          next_action_at = case when c.outcome = 'callback' then coalesce(nullif(v_extracted ->> 'callback_at', '')::timestamptz, now() + interval '1 day') else next_action_at end
        where id = c.lead_id;
        if c.outcome in ('qualified', 'interested') then perform public.advance_stage(c.lead_id, 'interested'); end if;
        if coalesce((v_extracted ->> 'visit_booked')::boolean, false) or nullif(v_extracted ->> 'visit_at', '') is not null then
          perform public.advance_stage(c.lead_id, 'visit_scheduled');
          insert into public.notifications (kind, title, body, link, data)
          values ('visit_booked', 'Site visit booked', coalesce(v_name, (select name from public.leads where id = c.lead_id), c.from_e164, c.to_e164) || coalesce(' · ' || (v_extracted ->> 'visit_at'), ''),
                  '/conversations/' || c.id, jsonb_build_object('call_id', c.id, 'lead_id', c.lead_id));
        elsif c.outcome = 'qualified' then
          insert into public.notifications (kind, title, body, link, data)
          values ('hot_lead', 'Hot lead', coalesce(v_name, (select name from public.leads where id = c.lead_id), 'A caller') || ' is qualified', '/conversations/' || c.id, jsonb_build_object('call_id', c.id, 'lead_id', c.lead_id));
        end if;
        if c.outcome = 'callback' then
          insert into public.notifications (kind, title, body, link, data)
          values ('callback_requested', 'Callback requested', coalesce(v_name, (select name from public.leads where id = c.lead_id), 'A caller') || ' asked to be called back', '/conversations/' || c.id, jsonb_build_object('call_id', c.id, 'lead_id', c.lead_id));
        end if;
        if c.outcome = 'not_interested' then perform public.advance_stage(c.lead_id, 'lost'); end if;
        if c.outcome = 'callback' then
          perform public.enqueue_instant(c.lead_id, 'callback',
            greatest(now() + interval '5 minutes', coalesce(nullif(v_extracted ->> 'callback_at', '')::timestamptz, now() + interval '1 day')), 'callback', c.agent_id);
        end if;
        if (select caller_memory_enabled from public.settings where id = 1) then
          insert into public.caller_memory (phone, lead_id, summary, facts, last_call_id)
          select l.phone, l.id, coalesce(c.summary, ''), v_extracted, c.id from public.leads l where l.id = c.lead_id
          on conflict (phone) do update set summary = coalesce(nullif(excluded.summary, ''), public.caller_memory.summary),
            facts = public.caller_memory.facts || excluded.facts, last_call_id = excluded.last_call_id, lead_id = excluded.lead_id, updated_at = now();
        end if;
      end if;
      if c.outcome = 'dnc_requested' then
        insert into public.dnc (phone, reason, source)
        values (case when c.direction = 'inbound' then public.any_e164(c.from_e164) else public.any_e164(c.to_e164) end, 'Asked on a call', 'call_opt_out')
        on conflict (phone) do nothing;
      end if;
      v_out := jsonb_build_object('call_id', c.id, 'outcome', c.outcome);

    elsif v_event = 'lead.created' then
      if public.to_e164(p ->> 'phone') is null then raise exception 'lead.created needs a valid phone'; end if;
      insert into public.leads (phone, name, email, source, source_ref, project_id, consent, consent_at, channel)
      values (public.to_e164(p ->> 'phone'), nullif(p ->> 'name', ''), nullif(p ->> 'email', ''), coalesce(nullif(p ->> 'source', ''), 'n8n'),
              nullif(p ->> 'source_ref', ''),
              coalesce(nullif(p ->> 'project_id', '')::uuid, (select id from public.projects where lower(name) = lower(trim(p ->> 'project_name')) limit 1)),
              coalesce((p ->> 'consent')::boolean, false),
              case when coalesce((p ->> 'consent')::boolean, false) then now() end, nullif(p ->> 'channel', ''))
      on conflict (phone) do update set
        name = coalesce(public.leads.name, excluded.name), email = coalesce(public.leads.email, excluded.email),
        project_id = coalesce(public.leads.project_id, excluded.project_id),
        consent = public.leads.consent or excluded.consent, consent_at = coalesce(public.leads.consent_at, excluded.consent_at), updated_at = now()
      returning id into v_lead;
      v_out := jsonb_build_object('lead_id', v_lead);
      update public.lead_sources set last_event_at = now() where kind = p ->> 'source';
      if coalesce((p ->> 'call')::boolean, true) then
        v_out := v_out || public.enqueue_instant(v_lead, coalesce(nullif(p ->> 'source', ''), 'n8n'));
      end if;

    elsif v_event = 'action.done' then
      if c.id is null then raise exception 'no such call'; end if;
      if c.lead_id is not null then
        insert into public.lead_events (lead_id, kind, title, data, call_id)
        values (c.lead_id, case when p ->> 'action' like 'whatsapp%' then 'whatsapp' when p ->> 'action' like '%visit%' then 'visit' else 'system' end,
                coalesce(p ->> 'action', 'action') || case when coalesce((p ->> 'ok')::boolean, true) then '' else ' (failed)' end,
                coalesce(p -> 'detail', '{}'), c.id);
      end if;
      v_out := jsonb_build_object('call_id', c.id);

    elsif v_event = 'call.fields' then
      if c.id is null then raise exception 'no such call'; end if;
      v_extracted := case when jsonb_typeof(p -> 'fields') = 'object' then p -> 'fields' else '{}' end;
      update public.calls set extracted = extracted || v_extracted where id = c.id;
      if not c.dry_run and c.lead_id is not null then
        update public.leads set captured = captured || (v_extracted - 'name'), name = coalesce(name, nullif(trim(v_extracted ->> 'name'), '')) where id = c.lead_id;
      end if;
      v_out := jsonb_build_object('call_id', c.id, 'saved', (select count(*) from jsonb_object_keys(v_extracted)));

    elsif v_event = 'whatsapp.in' then
      if public.any_e164(p ->> 'phone') is null then raise exception 'whatsapp.in needs a valid phone'; end if;
      insert into public.leads (phone, name, source, channel, consent, consent_at)
      values (public.any_e164(p ->> 'phone'), nullif(p ->> 'name', ''), 'whatsapp', 'whatsapp', true, now())
      on conflict (phone) do update set name = coalesce(public.leads.name, excluded.name), updated_at = now()
      returning id into v_lead;
      insert into public.lead_events (lead_id, kind, title, data)
      values (v_lead, 'whatsapp', 'WhatsApp: ' || left(coalesce(p ->> 'text', ''), 280), jsonb_build_object('intent', p ->> 'intent', 'ref', p ->> 'ref'));
      if p ->> 'intent' = 'stop' or lower(coalesce(p ->> 'text', '')) ~ '^\s*(stop|unsubscribe|don''?t (call|contact|message)|do not (call|contact)|no more)\y' then
        insert into public.dnc (phone, reason, source) values (public.any_e164(p ->> 'phone'), 'Asked on WhatsApp', 'whatsapp_opt_out')
        on conflict (phone) do nothing;
        v_out := jsonb_build_object('lead_id', v_lead, 'action', 'stopped');
      elsif p ->> 'intent' = 'callback' and nullif(p ->> 'callback_at', '') is not null then
        update public.leads set next_action = 'Call back (asked on WhatsApp)', next_action_at = (p ->> 'callback_at')::timestamptz where id = v_lead;
        v_out := jsonb_build_object('lead_id', v_lead, 'action', 'callback') || public.enqueue_instant(v_lead, 'whatsapp', greatest(now(), (p ->> 'callback_at')::timestamptz), 'callback');
      elsif p ->> 'intent' = 'call_now' then
        perform public.advance_stage(v_lead, 'interested');
        v_out := jsonb_build_object('lead_id', v_lead, 'action', 'call_now') || public.enqueue_instant(v_lead, 'whatsapp', now(), 'whatsapp_reply');
      else
        v_out := jsonb_build_object('lead_id', v_lead, 'action', 'logged');
      end if;

    elsif v_event = 'error' then
      insert into public.notifications (kind, title, body, data)
      values ('n8n_failure', 'n8n reported a problem', left(coalesce(p ->> 'message', 'No details'), 500), p);
      if c.id is not null then perform public.fail_call(c.id, coalesce(p ->> 'message', 'n8n error')); end if;
      v_out := jsonb_build_object('call_id', c.id);
    end if;

    update public.webhook_events set status = 'processed', processed_at = now() where id = v_eid;
    return jsonb_build_object('ok', true) || v_out;
  exception when others then
    update public.webhook_events set status = 'failed', error = left(sqlerrm, 500), processed_at = now() where id = v_eid;
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end $$;

