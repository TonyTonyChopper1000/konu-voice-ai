-- Phase 3: the n8n contract, inside the database. The edge functions only check signatures and
-- pass things on; every decision (may this call go out, which line, what an event changes) is
-- made here in one transaction, so it can be tested and can never be half done.
-- All three functions are for the service role (the edge functions) only.

/** Any phone number as E.164: Indian mobiles through to_e164, landlines and toll-free numbers as "+" and digits. */
create function public.any_e164(p text) returns text
language sql immutable set search_path = '' as $$
  with d as (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as n, coalesce(p, '') ~ '^\s*(\+|00)' as intl)
  select case when not intl and n ~ '^1800[0-9]{6,7}$' then '+91' || n      -- toll free
  else coalesce(public.to_e164(p), case
    when not intl and n ~ '^0[1-9][0-9]{9}$' then '+91' || substr(n, 2)        -- 040 1234 5678
    when not intl and n ~ '^[1-9][0-9]{9}$' then '+91' || n                   -- 40 1234 5678
    when n ~ '^00[1-9][0-9]{7,14}$' then '+' || substr(n, 3)
    when n ~ '^[1-9][0-9]{10,14}$' then '+' || n                              -- already has a country code
  end) end from d
$$;

/**
 * Starts an outbound call, or a test call to the admin's own phone.
 *   p: {agent_id, phone, lead_id?, campaign_id?, queue_id?, attempt?, source?, test?}
 * Checks the agent, the DNC list and the calling window, makes the lead if needed, then takes
 * a free line. Returns {ok: true, call_id, line_id, ...} or {ok: false, reason}.
 * A test call skips the window and the "must be live" check, uses the working copy, and is
 * marked dry_run so it never counts in the numbers.
 */
create function public.start_call(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.agents;
  s public.settings;
  v_phone text := public.to_e164(p ->> 'phone');
  v_test boolean := coalesce((p ->> 'test')::boolean, false);
  v_lead uuid := nullif(p ->> 'lead_id', '')::uuid;
  v_call uuid;
  v_line smallint;
  v_local timestamp;
begin
  if v_phone is null then return jsonb_build_object('ok', false, 'reason', 'bad_phone'); end if;
  select * into a from public.agents where id = nullif(p ->> 'agent_id', '')::uuid;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_agent'); end if;
  if a.status = 'archived' then return jsonb_build_object('ok', false, 'reason', 'agent_archived'); end if;
  if not v_test and not (a.status = 'live' and a.taking_calls) then return jsonb_build_object('ok', false, 'reason', 'agent_not_live'); end if;
  if exists (select 1 from public.dnc where phone = v_phone) then return jsonb_build_object('ok', false, 'reason', 'dnc'); end if;

  if not v_test then
    select * into s from public.settings where id = 1;
    v_local := now() at time zone s.timezone;
    if v_local::time < s.calling_window_start or v_local::time >= s.calling_window_end or (s.no_sundays and extract(isodow from v_local) = 7) then
      return jsonb_build_object('ok', false, 'reason', 'outside_window');
    end if;
    if v_lead is null then
      insert into public.leads (phone, source) values (v_phone, coalesce(nullif(p ->> 'source', ''), 'manual'))
      on conflict (phone) do update set updated_at = now()
      returning id into v_lead;
    end if;
  end if;

  insert into public.calls (direction, agent_id, agent_version, lead_id, campaign_id, queue_id, to_e164, status, dry_run, attempt)
  values ('outbound', a.id, case when v_test then a.current_version else a.published_version end, v_lead,
          nullif(p ->> 'campaign_id', '')::uuid, nullif(p ->> 'queue_id', '')::uuid, v_phone, 'queued', v_test,
          coalesce((p ->> 'attempt')::smallint, 1))
  returning id into v_call;

  v_line := public.claim_line(v_call, a.id, v_lead);
  if v_line is null then
    delete from public.calls where id = v_call;   -- nothing was dialled; the caller queues it again
    return jsonb_build_object('ok', false, 'reason', 'no_free_line');
  end if;

  return jsonb_build_object('ok', true, 'call_id', v_call, 'line_id', v_line, 'lead_id', v_lead, 'phone', v_phone,
    'agent_id', a.id, 'agent_version', case when v_test then a.current_version else a.published_version end, 'test', v_test);
end $$;

/** When n8n could not be reached or refused the call: the call fails and its line is freed. */
create function public.fail_call(p_call uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.calls set status = 'failed', outcome = 'failed', end_reason = left(p_reason, 500), ended_at = now()
  where id = p_call and status in ('queued', 'ringing', 'in_progress');
  perform public.release_line(p_call);
end $$;

/** Moves a lead forward, never back. */
create function public.advance_stage(p_lead uuid, p_to public.lead_stage) returns void
language sql security definer set search_path = '' as $$
  update public.leads set stage = p_to
  where id = p_lead and stage <> 'lost' and array_position(enum_range(null::public.lead_stage), stage) < array_position(enum_range(null::public.lead_stage), p_to)
$$;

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
 */
create function public.apply_call_event(p jsonb) returns jsonb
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
  if v_event is null or v_event not in ('call.ringing', 'call.answered', 'call.ended', 'call.analyzed', 'lead.created', 'action.done', 'error') then
    return jsonb_build_object('ok', false, 'error', 'unknown event ' || coalesce(v_event, '(none)'));
  end if;
  v_key := coalesce(v_call::text, v_pcid, nullif(p ->> 'ref', ''), public.to_e164(p ->> 'phone'), gen_random_uuid()::text) || ':' || v_event;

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
      if c.queue_id is not null then
        update public.instant_queue set status = case when v_status = 'completed' then 'done'::public.queue_status else 'failed'::public.queue_status end,
          last_call_id = c.id, first_dial_at = coalesce(first_dial_at, c.started_at) where id = c.queue_id;
      end if;
      if c.campaign_id is not null then
        update public.campaign_contacts set last_call_id = c.id, last_attempt_at = v_at, last_outcome = coalesce(c.outcome, v_status::text),
          status = case when v_status = 'completed' then 'done'::public.contact_status else status end
        where campaign_id = c.campaign_id and phone = c.to_e164;
      end if;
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
              nullif(p ->> 'source_ref', ''), nullif(p ->> 'project_id', '')::uuid, coalesce((p ->> 'consent')::boolean, false),
              case when coalesce((p ->> 'consent')::boolean, false) then now() end, nullif(p ->> 'channel', ''))
      on conflict (phone) do update set
        name = coalesce(public.leads.name, excluded.name), email = coalesce(public.leads.email, excluded.email),
        project_id = coalesce(public.leads.project_id, excluded.project_id),
        consent = public.leads.consent or excluded.consent, consent_at = coalesce(public.leads.consent_at, excluded.consent_at), updated_at = now()
      returning id into v_lead;
      v_out := jsonb_build_object('lead_id', v_lead);

    elsif v_event = 'action.done' then
      if c.id is null then raise exception 'no such call'; end if;
      if c.lead_id is not null then
        insert into public.lead_events (lead_id, kind, title, data, call_id)
        values (c.lead_id, case when p ->> 'action' like 'whatsapp%' then 'whatsapp' when p ->> 'action' like '%visit%' then 'visit' else 'system' end,
                coalesce(p ->> 'action', 'action') || case when coalesce((p ->> 'ok')::boolean, true) then '' else ' (failed)' end,
                coalesce(p -> 'detail', '{}'), c.id);
      end if;
      v_out := jsonb_build_object('call_id', c.id);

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

/** What dispatch sends to n8n is logged too, so the console can show both directions. */
create function public.log_outbound(p_event text, p_call uuid, p_payload jsonb, p_ok boolean, p_error text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.webhook_events (direction, event, idempotency_key, payload, status, error, processed_at)
  values ('out', p_event, coalesce(p_call::text, 'none') || ':' || p_event || ':' || gen_random_uuid(), p_payload,
          case when p_ok then 'sent' else 'failed' end, left(p_error, 500), now())
$$;

/** Housekeeping: frees stuck lines and forgets old nonces. Runs every 5 minutes where pg_cron is on. */
create function public.konu_housekeeping() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.release_stale_lines('15 minutes');
  delete from public.webhook_nonces where seen_at < now() - interval '1 day';
end $$;

revoke execute on function public.start_call(jsonb), public.fail_call(uuid, text), public.advance_stage(uuid, public.lead_stage),
  public.apply_call_event(jsonb), public.log_outbound(text, uuid, jsonb, boolean, text), public.konu_housekeeping() from public, anon, authenticated;
grant execute on function public.any_e164(text) to authenticated, service_role;
grant execute on function public.start_call(jsonb), public.fail_call(uuid, text), public.advance_stage(uuid, public.lead_stage),
  public.apply_call_event(jsonb), public.log_outbound(text, uuid, jsonb, boolean, text), public.konu_housekeeping() to service_role;

-- Numbers: the agent answering each one is shown on the Numbers page; let the admin find it fast.
create index if not exists agents_number_id on public.agents (number_id) where number_id is not null;
create index if not exists webhook_events_recent on public.webhook_events (created_at desc);

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('konu-housekeeping', '*/5 * * * *', 'select public.konu_housekeeping()');
  end if;
exception when others then
  raise notice 'pg_cron not set up (%). Turn it on in Database, Extensions, then run: select cron.schedule(''konu-housekeeping'', ''*/5 * * * *'', ''select public.konu_housekeeping()'');', sqlerrm;
end $$;
