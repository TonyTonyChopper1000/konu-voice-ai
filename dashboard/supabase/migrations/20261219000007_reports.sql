-- Phase 6: the numbers behind Home, Performance and Usage & cost, and the morning brief.
-- Everything runs as the reader (security invoker), so only the admin gets anything back.
-- Test calls (dry_run) never count. Days are India days.

/** What one call cost: the provider's figure when n8n sent one, else the rates in Settings. */
create function public.call_cost(c public.calls, rates jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select coalesce(c.cost_inr,
    round((coalesce(c.duration_s, 0) / 60.0) * (coalesce((rates ->> 'telephony_per_min_inr')::numeric, 0) + coalesce((rates ->> 'tts_per_min_inr')::numeric, 0))
      + case when c.answered_at is not null then coalesce((rates ->> 'llm_per_call_inr')::numeric, 0) else 0 end, 2))
$$;

/** A booked site visit, as the call recorded it. */
create function public.call_booked_visit(c public.calls) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((c.extracted ->> 'visit_booked')::boolean, false) or nullif(c.extracted ->> 'visit_at', '') is not null
$$;

/**
 * Everything the Performance and Usage pages show for one period [p_from, p_to), plus the
 * same totals for the period just before it, for the comparison.
 */
create function public.report(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_rates jsonb := coalesce((select cost_rates from public.settings where id = 1), '{}');
  v_len interval := p_to - p_from;
  v_out jsonb;
begin
  if p_to <= p_from or v_len > interval '400 days' then raise exception 'Choose a period of up to 400 days'; end if;

  with c as (
    select x.*, coalesce(x.started_at, x.queued_at) as at, public.call_cost(x, v_rates) as cost, public.call_booked_visit(x) as visit
    from public.calls x
    where not x.dry_run and coalesce(x.started_at, x.queued_at) >= p_from - v_len and coalesce(x.started_at, x.queued_at) < p_to
  ),
  cur as (select * from c where at >= p_from),
  prev as (select * from c where at < p_from),
  totals as (
    select (select jsonb_build_object(
      'calls', count(*), 'answered', count(*) filter (where answered_at is not null),
      'seconds', coalesce(sum(duration_s), 0), 'qualified', count(*) filter (where outcome = 'qualified'),
      'interested', count(*) filter (where outcome in ('qualified', 'interested')), 'visits', count(*) filter (where visit),
      'callbacks', count(*) filter (where outcome = 'callback'), 'cost', coalesce(sum(cost), 0),
      'priced', count(*) filter (where cost_inr is not null), 'inbound', count(*) filter (where direction = 'inbound'),
      'leads', (select count(*) from public.leads l where l.created_at >= p_from and l.created_at < p_to),
      'dnc', (select count(*) from public.dnc d where d.added_at >= p_from and d.added_at < p_to)
    ) from cur) as t,
    (select jsonb_build_object(
      'calls', count(*), 'answered', count(*) filter (where answered_at is not null),
      'seconds', coalesce(sum(duration_s), 0), 'qualified', count(*) filter (where outcome = 'qualified'),
      'interested', count(*) filter (where outcome in ('qualified', 'interested')), 'visits', count(*) filter (where visit),
      'callbacks', count(*) filter (where outcome = 'callback'), 'cost', coalesce(sum(cost), 0),
      'leads', (select count(*) from public.leads l where l.created_at >= p_from - v_len and l.created_at < p_from)
    ) from prev) as p
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'rates', v_rates,
    'totals', (select t from totals), 'previous', (select p from totals),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'calls', coalesce(x.calls, 0), 'answered', coalesce(x.answered, 0), 'qualified', coalesce(x.qualified, 0),
        'visits', coalesce(x.visits, 0), 'seconds', coalesce(x.seconds, 0), 'cost', coalesce(x.cost, 0)) order by d.day)
      from generate_series((p_from at time zone 'Asia/Kolkata')::date, ((p_to - interval '1 second') at time zone 'Asia/Kolkata')::date, interval '1 day') as d(day)
      left join (
        select (at at time zone 'Asia/Kolkata')::date as day, count(*) as calls, count(*) filter (where answered_at is not null) as answered,
          count(*) filter (where outcome = 'qualified') as qualified, count(*) filter (where visit) as visits, sum(duration_s) as seconds, sum(cost) as cost
        from cur group by 1
      ) x on x.day = d.day::date), '[]'),
    'hourly', coalesce((
      select jsonb_agg(jsonb_build_object('hour', h, 'calls', coalesce(x.calls, 0), 'answered', coalesce(x.answered, 0)) order by h)
      from generate_series(8, 21) h
      left join (select extract(hour from at at time zone 'Asia/Kolkata')::integer as hour, count(*) as calls, count(*) filter (where answered_at is not null) as answered
                 from cur where direction = 'outbound' group by 1) x on x.hour = h), '[]'),
    'outcomes', coalesce((
      select jsonb_agg(jsonb_build_object('key', o.key, 'label', o.label, 'kind', o.kind, 'calls', n) order by o.sort)
      from (select outcome, count(*) as n from cur where outcome is not null group by 1) x join public.outcome_definitions o on o.key = x.outcome), '[]'),
    'agents', coalesce((
      select jsonb_agg(jsonb_build_object('agent_id', a.id, 'name', a.name, 'job', a.job, 'status', a.status, 'calls', x.calls, 'answered', x.answered,
        'qualified', x.qualified, 'interested', x.interested, 'visits', x.visits, 'seconds', x.seconds, 'avg_s', x.avg_s, 'cost', x.cost) order by x.calls desc)
      from (select agent_id, count(*) as calls, count(*) filter (where answered_at is not null) as answered, count(*) filter (where outcome = 'qualified') as qualified,
              count(*) filter (where outcome in ('qualified', 'interested')) as interested, count(*) filter (where visit) as visits,
              coalesce(sum(duration_s), 0) as seconds, round(avg(duration_s) filter (where answered_at is not null)) as avg_s, coalesce(sum(cost), 0) as cost
            from cur where agent_id is not null group by 1) x join public.agents a on a.id = x.agent_id), '[]'),
    'campaigns', coalesce((
      select jsonb_agg(jsonb_build_object('campaign_id', k.id, 'name', k.name, 'status', k.status, 'calls', x.calls, 'answered', x.answered,
        'qualified', x.qualified, 'seconds', x.seconds, 'cost', x.cost) order by x.calls desc)
      from (select campaign_id, count(*) as calls, count(*) filter (where answered_at is not null) as answered, count(*) filter (where outcome = 'qualified') as qualified,
              coalesce(sum(duration_s), 0) as seconds, coalesce(sum(cost), 0) as cost from cur where campaign_id is not null group by 1) x
      join public.campaigns k on k.id = x.campaign_id), '[]'),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'leads', leads, 'contacted', contacted, 'interested', interested, 'visits', visits, 'booked', booked) order by leads desc)
      from (select coalesce(source, 'unknown') as source, count(*) as leads,
              count(*) filter (where stage <> 'new') as contacted,
              count(*) filter (where stage in ('interested', 'visit_scheduled', 'visited', 'negotiation', 'booked')) as interested,
              count(*) filter (where stage in ('visit_scheduled', 'visited', 'negotiation', 'booked')) as visits,
              count(*) filter (where stage = 'booked') as booked
            from public.leads where created_at >= p_from and created_at < p_to group by 1) s), '[]')
  ) into v_out;
  return v_out;
end $$;

/** Home: today so far against yesterday at the same time, and what needs someone now. */
create function public.home_now() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  v_rates jsonb := coalesce((select cost_rates from public.settings where id = 1), '{}');
begin
  return jsonb_build_object(
    'today', (select jsonb_build_object('calls', count(*), 'answered', count(*) filter (where answered_at is not null), 'qualified', count(*) filter (where outcome = 'qualified'),
        'visits', count(*) filter (where public.call_booked_visit(c)), 'seconds', coalesce(sum(duration_s), 0), 'cost', coalesce(sum(public.call_cost(c, v_rates)), 0))
      from public.calls c where not dry_run and coalesce(started_at, queued_at) >= v_day),
    'yesterday', (select jsonb_build_object('calls', count(*), 'answered', count(*) filter (where answered_at is not null), 'qualified', count(*) filter (where outcome = 'qualified'),
        'visits', count(*) filter (where public.call_booked_visit(c)), 'seconds', coalesce(sum(duration_s), 0))
      from public.calls c where not dry_run and coalesce(started_at, queued_at) >= v_day - interval '1 day' and coalesce(started_at, queued_at) < now() - interval '1 day'),
    'leads_today', (select count(*) from public.leads where created_at >= v_day),
    'leads_yesterday', (select count(*) from public.leads where created_at >= v_day - interval '1 day' and created_at < now() - interval '1 day'),
    'callbacks_due', (select count(*) from public.leads where next_action_at is not null and next_action_at <= now() + interval '1 hour' and not dnc and stage <> 'lost'),
    'callbacks_late', (select count(*) from public.leads where next_action_at is not null and next_action_at < now() and not dnc and stage <> 'lost'),
    'hot_waiting', (select count(*) from public.leads where is_hot and not dnc and stage not in ('booked', 'lost') and (last_contacted_at is null or last_contacted_at < now() - interval '2 days')),
    'missed_waiting', (select count(*) from public.missed_callers where not reached_since and not coalesce(dnc, false)),
    'to_review', (select count(*) from public.calls where not dry_run and not reviewed and answered_at is not null and coalesce(started_at, queued_at) >= now() - interval '7 days'),
    'queue', (select count(*) from public.instant_queue where status in ('pending', 'dialling')),
    'queue_late', (select count(*) from public.instant_queue where status = 'pending' and next_attempt_at < now() - interval '10 minutes'),
    'failures', (select count(*) from public.webhook_events where status = 'failed' and created_at >= now() - interval '24 hours'),
    'live_agents', (select count(*) from public.agents where status = 'live' and taking_calls),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'status', k.status, 'contacts', p.contacts, 'reached', p.reached,
        'not_reached', p.not_reached, 'queued', p.queued, 'dialling', p.dialling, 'skipped_dnc', p.skipped_dnc, 'qualified', p.qualified) order by k.started_at desc nulls last)
      from public.campaigns k join public.campaign_progress p on p.campaign_id = k.id where k.status in ('running', 'scheduled', 'paused')), '[]')
  );
end $$;

/**
 * The 9:00 IST brief in the bell: yesterday's numbers, and any agent whose answered calls
 * mostly went badly. Runs from pg_cron where it is on; does nothing on a day with no calls.
 */
create function public.morning_brief() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_to timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  v_from timestamptz := v_to - interval '1 day';
  t record;
  a record;
begin
  select count(*) as calls, count(*) filter (where answered_at is not null) as answered, count(*) filter (where outcome = 'qualified') as qualified,
         count(*) filter (where public.call_booked_visit(c)) as visits, coalesce(sum(duration_s), 0) as seconds
    into t from public.calls c where not dry_run and coalesce(started_at, queued_at) >= v_from and coalesce(started_at, queued_at) < v_to;
  if t.calls > 0 then
    insert into public.notifications (kind, title, body, link, data)
    values ('morning_brief', 'Yesterday: ' || t.calls || ' calls, ' || t.qualified || ' qualified',
      t.answered || ' answered (' || round(100.0 * t.answered / t.calls) || '%), ' || t.visits || ' site visit' || case when t.visits = 1 then '' else 's' end || ' booked, '
        || round(t.seconds / 60.0) || ' minutes on calls. '
        || (select count(*) from public.leads where created_at >= v_from and created_at < v_to) || ' new leads.',
      '/performance', jsonb_build_object('calls', t.calls, 'answered', t.answered, 'qualified', t.qualified, 'visits', t.visits, 'day', (v_from at time zone 'Asia/Kolkata')::date));
  end if;
  for a in
    select g.id, g.name, count(*) as answered, count(*) filter (where c.outcome in ('not_interested', 'wrong_number', 'dnc_requested', 'failed')) as bad
    from public.calls c join public.agents g on g.id = c.agent_id
    where not c.dry_run and c.answered_at is not null and coalesce(c.started_at, c.queued_at) >= v_from and coalesce(c.started_at, c.queued_at) < v_to
    group by g.id, g.name
    having count(*) >= 5 and count(*) filter (where c.outcome in ('not_interested', 'wrong_number', 'dnc_requested', 'failed')) * 2 >= count(*)
  loop
    insert into public.notifications (kind, title, body, link, data)
    values ('agent_struggling', a.name || ' struggled yesterday', a.bad || ' of ' || a.answered || ' answered calls ended badly. Listen to a few and check its script and training.',
      '/agents/' || a.id || '/training', jsonb_build_object('agent_id', a.id, 'answered', a.answered, 'bad', a.bad));
  end loop;
end $$;

revoke execute on function public.morning_brief() from public, anon, authenticated;
grant execute on function public.morning_brief() to service_role;
grant execute on function public.report(timestamptz, timestamptz), public.home_now(),
  public.call_cost(public.calls, jsonb), public.call_booked_visit(public.calls) to authenticated, service_role;

create index if not exists leads_created on public.leads (created_at desc);
create index if not exists leads_next_action on public.leads (next_action_at) where next_action_at is not null;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('konu-morning-brief', '31 3 * * *', 'select public.morning_brief()');  -- 09:01 IST
  end if;
exception when others then
  raise notice 'Morning brief not scheduled (%). With pg_cron on, run: select cron.schedule(''konu-morning-brief'', ''31 3 * * *'', ''select public.morning_brief()'');', sqlerrm;
end $$;
