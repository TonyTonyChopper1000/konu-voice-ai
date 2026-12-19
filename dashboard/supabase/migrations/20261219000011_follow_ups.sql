-- Phase 13: follow-ups that never get missed. Every lead's next action is a row with a due time. Call follow-ups
-- go on the instant queue when due (it dials inside the calling window); WhatsApp ones wait for the WhatsApp
-- sender (phase 12); tasks are for a person. Booked, lost and do-not-call leads get no more reminders.

alter table public.settings add column if not exists nurture_after_days integer not null default 30 check (nurture_after_days between 7 and 365);

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'hot_lead', 'visit_booked', 'callback_requested', 'campaign_finished', 'agent_struggling', 'n8n_failure', 'morning_brief', 'system',
  'handover_failed', 'follow_up_overdue'));

create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  kind text not null check (kind in ('callback', 'handover', 'visit_confirm', 'visit_reminder', 'post_visit', 'nurture', 'price_change', 'manual')),
  channel text not null default 'call' check (channel in ('call', 'whatsapp', 'task')),
  due_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'queued', 'done', 'canceled')),
  owner text,
  note text,
  alerted_at timestamptz,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- one open follow-up of each kind per lead: a new plan moves the old one
create unique index follow_ups_one_open on public.follow_ups (lead_id, kind) where status in ('pending', 'queued');
create index follow_ups_due on public.follow_ups (status, due_at);
alter table public.follow_ups enable row level security;
create policy admin_all on public.follow_ups for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.follow_ups to authenticated;
grant all on public.follow_ups to service_role;

/** The next 11:00 IST that is at least `p_after` from now (visits and feedback calls go out mid-morning). */
create function public.next_ist_eleven(p_after interval default '0') returns timestamptz
language sql stable set search_path = '' as $$
  select case when d + interval '11 hours' >= now() + p_after then d + interval '11 hours' else d + interval '1 day 11 hours' end
  from (select (date_trunc('day', (now() + p_after) at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as d) x
$$;

/** Plans (or moves) one follow-up. Leads that are booked, lost or on do-not-call get none. */
create function public.plan_follow_up(p_lead uuid, p_kind text, p_channel text, p_due timestamptz, p_note text default null, p_owner text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare l public.leads; v uuid;
begin
  -- the admin from the console, or the service role and triggers; never anyone else
  if current_setting('role', true) = 'authenticated' and not public.is_admin() then raise exception 'Not authorised'; end if;
  select * into l from public.leads where id = p_lead;
  if not found or l.dnc or l.stage in ('booked', 'lost') then return null; end if;
  update public.follow_ups set due_at = p_due, channel = p_channel, note = coalesce(p_note, note), owner = coalesce(p_owner, owner), status = 'pending', alerted_at = null, updated_at = now()
  where lead_id = p_lead and kind = p_kind and status in ('pending', 'queued') returning id into v;
  if v is null then
    insert into public.follow_ups (lead_id, kind, channel, due_at, note, owner) values (p_lead, p_kind, p_channel, p_due, p_note, coalesce(p_owner, l.assigned_to)) returning id into v;
  end if;
  return v;
end $$;

/** Cancels a lead's open follow-ups, all of them or only some kinds. */
create function public.cancel_follow_ups(p_lead uuid, p_kinds text[] default null, p_why text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  -- the admin from the console, or the service role and triggers; never anyone else
  if current_setting('role', true) = 'authenticated' and not public.is_admin() then raise exception 'Not authorised'; end if;
  update public.follow_ups set status = 'canceled', note = coalesce(p_why, note), updated_at = now()
  where lead_id = p_lead and status in ('pending', 'queued') and (p_kinds is null or kind = any (p_kinds));
  get diagnostics n = row_count;
  -- a follow-up call already waiting on the queue is taken off it too
  update public.instant_queue set status = 'canceled', error = coalesce(p_why, 'follow-up cancelled')
  where lead_id = p_lead and status = 'pending' and reason like 'follow_up:%' and (p_kinds is null or substr(reason, 11) = any (p_kinds));
  return n;
end $$;

/** What a change to a lead means for its follow-ups. */
create function public.lead_follow_ups() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_visit timestamptz;
begin
  -- booked, lost or do-not-call: every reminder stops
  if new.dnc or new.stage in ('booked', 'lost') then
    perform public.cancel_follow_ups(new.id, null, case when new.dnc then 'do not call' else 'lead ' || new.stage end);
    return new;
  end if;
  -- a visit booked: confirmation now and a reminder the day before, both on WhatsApp
  if new.stage = 'visit_scheduled' and (old.stage is distinct from new.stage or old.captured ->> 'visit_at' is distinct from new.captured ->> 'visit_at') then
    begin v_visit := (new.captured ->> 'visit_at')::timestamptz; exception when others then v_visit := null; end;
    perform public.plan_follow_up(new.id, 'visit_confirm', 'whatsapp', now(), 'Confirm the site visit' || coalesce(' for ' || to_char(v_visit at time zone 'Asia/Kolkata', 'Dy DD Mon, HH12:MI AM'), ''));
    if v_visit is not null and v_visit - interval '1 day' > now() then
      perform public.plan_follow_up(new.id, 'visit_reminder', 'whatsapp', v_visit - interval '1 day', 'Reminder for tomorrow''s site visit');
    end if;
  end if;
  -- the visit is off (moved back without being visited): its reminders stop
  if old.stage = 'visit_scheduled' and new.stage not in ('visit_scheduled', 'visited') then
    perform public.cancel_follow_ups(new.id, array['visit_confirm', 'visit_reminder'], 'visit cancelled');
  end if;
  -- after a visit: a feedback call the next morning ("what would make the next property worth seeing?")
  if new.stage = 'visited' and old.stage is distinct from new.stage then
    perform public.cancel_follow_ups(new.id, array['visit_confirm', 'visit_reminder'], 'visited');
    perform public.plan_follow_up(new.id, 'post_visit', 'call', public.next_ist_eleven('12 hours'), 'Feedback after the site visit');
  end if;
  -- a next step with a time (a callback, a failed handover): somebody's task at that time
  if new.next_action_at is not null and new.next_action_at is distinct from old.next_action_at then
    perform public.plan_follow_up(new.id, case when new.next_action ilike '%handover%' then 'handover' else 'callback' end, 'task', new.next_action_at, new.next_action);
  elsif new.next_action_at is null and old.next_action_at is not null then
    update public.follow_ups set status = 'done', done_at = now(), updated_at = now() where lead_id = new.id and kind in ('callback', 'handover') and status in ('pending', 'queued');
  end if;
  return new;
end $$;
create trigger lead_follow_ups after update on public.leads for each row execute function public.lead_follow_ups();

/** A follow-up call that finished (reached, given up or cancelled) is done. */
create function public.follow_up_dialled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.reason like 'follow_up:%' and new.status in ('done', 'failed', 'canceled') and old.status is distinct from new.status then
    update public.follow_ups set status = case when new.status = 'canceled' then 'canceled' else 'done' end, done_at = now(), updated_at = now(),
      note = case when new.status = 'failed' then coalesce(note || ' · ', '') || 'not reached' else note end
    where lead_id = new.lead_id and kind = substr(new.reason, 11) and status = 'queued';
  end if;
  return new;
end $$;
create trigger follow_up_dialled after update of status on public.instant_queue for each row execute function public.follow_up_dialled();

/**
 * Every few minutes: due follow-up calls go on the queue, cold leads get a nurture call, and anything an hour
 * overdue reaches the bell once.
 */
create function public.run_follow_ups() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f record; v jsonb; n_queued integer := 0; n_nurture integer := 0; n_alerts integer := 0; v_days integer;
begin
  for f in select * from public.follow_ups where status = 'pending' and channel = 'call' and due_at <= now() order by due_at limit 50 for update skip locked loop
    v := public.enqueue_instant(f.lead_id, 'follow_up', now(), 'follow_up:' || f.kind, null);
    if (v ->> 'queued')::boolean or v ->> 'reason' = 'already_queued' then
      update public.follow_ups set status = 'queued', updated_at = now() where id = f.id; n_queued := n_queued + 1;
    elsif v ->> 'reason' = 'dnc' then
      update public.follow_ups set status = 'canceled', note = 'do not call', updated_at = now() where id = f.id;
    end if;
  end loop;

  select nurture_after_days into v_days from public.settings where id = 1;
  for f in
    select l.id from public.leads l
    where l.stage in ('contacted', 'interested', 'negotiation') and not l.dnc
      and coalesce(l.last_contacted_at, l.created_at) < now() - make_interval(days => coalesce(v_days, 30))
      and not exists (select 1 from public.follow_ups x where x.lead_id = l.id and x.status in ('pending', 'queued'))
      and not exists (select 1 from public.follow_ups x where x.lead_id = l.id and x.kind = 'nurture' and x.created_at > now() - make_interval(days => coalesce(v_days, 30)))
    limit 100
  loop
    perform public.plan_follow_up(f.id, 'nurture', 'call', public.next_ist_eleven(), 'No contact for ' || coalesce(v_days, 30) || ' days');
    n_nurture := n_nurture + 1;
  end loop;

  for f in
    select fu.id, fu.lead_id, fu.kind, l.name, l.phone from public.follow_ups fu join public.leads l on l.id = fu.lead_id
    where fu.status = 'pending' and fu.alerted_at is null and fu.due_at < now() - interval '1 hour' limit 50
  loop
    insert into public.notifications (kind, title, body, link, data)
    values ('follow_up_overdue', 'Follow-up overdue', coalesce(f.name, f.phone::text) || ' · ' || replace(f.kind, '_', ' '), '/follow-ups', jsonb_build_object('follow_up_id', f.id, 'lead_id', f.lead_id));
    update public.follow_ups set alerted_at = now() where id = f.id;
    n_alerts := n_alerts + 1;
  end loop;
  return jsonb_build_object('queued', n_queued, 'nurture', n_nurture, 'alerts', n_alerts);
end $$;

create or replace function public.konu_housekeeping() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.release_stale_lines('15 minutes');
  delete from public.webhook_nonces where seen_at < now() - interval '1 day';
  perform public.run_follow_ups();
end $$;

/**
 * The pilot numbers for one India day: connected calls, qualified needs, bookings, visits attended, opt-outs,
 * failed handovers, and callbacks overdue right now. Runs as the reader, so only the admin sees numbers.
 */
create function public.pilot_metrics(p_day date default (now() at time zone 'Asia/Kolkata')::date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with b as (select (p_day::timestamp at time zone 'Asia/Kolkata') as f, ((p_day + 1)::timestamp at time zone 'Asia/Kolkata') as t)
  select jsonb_build_object(
    'day', p_day,
    'connected', (select count(*) from public.calls c, b where not c.dry_run and c.answered_at >= b.f and c.answered_at < b.t),
    'qualified', (select count(*) from public.calls c, b where not c.dry_run and c.outcome = 'qualified' and c.ended_at >= b.f and c.ended_at < b.t),
    'bookings', (select count(*) from public.lead_events e, b where e.kind = 'stage_change' and e.data ->> 'to' = 'visit_scheduled' and e.occurred_at >= b.f and e.occurred_at < b.t),
    'visits_attended', (select count(*) from public.lead_events e, b where e.kind = 'stage_change' and e.data ->> 'to' = 'visited' and e.occurred_at >= b.f and e.occurred_at < b.t),
    'opt_outs', (select count(*) from public.dnc d, b where d.source in ('call_opt_out', 'whatsapp_opt_out') and d.added_at >= b.f and d.added_at < b.t),
    'failed_handovers', (select count(*) from public.lead_events e, b where e.title like 'handover\_failed%' and e.occurred_at >= b.f and e.occurred_at < b.t),
    'overdue_callbacks', (select count(*) from public.follow_ups x where x.status = 'pending' and x.kind in ('callback', 'handover') and x.due_at < now())
  )
$$;

revoke execute on function public.plan_follow_up(uuid, text, text, timestamptz, text, text), public.cancel_follow_ups(uuid, text[], text), public.run_follow_ups(),
  public.lead_follow_ups(), public.follow_up_dialled() from public, anon;
grant execute on function public.plan_follow_up(uuid, text, text, timestamptz, text, text), public.cancel_follow_ups(uuid, text[], text) to authenticated, service_role;
grant execute on function public.run_follow_ups() to service_role;
grant execute on function public.pilot_metrics(date), public.next_ist_eleven(interval) to authenticated, service_role;
