-- Phase 9: the voice service.
-- An incoming call that was not taken (all lines busy, or the caller hung up while it rang) is called back
-- automatically, and a handover to a person that nobody picked up reaches the admin with an owner.

alter table public.settings add column if not exists missed_call_callback boolean not null default true;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'hot_lead', 'visit_booked', 'callback_requested', 'campaign_finished', 'agent_struggling', 'n8n_failure', 'morning_brief', 'system', 'handover_failed'));

/**
 * A missed incoming call: the number had an agent, but the call never got through (busy lines, or the caller
 * gave up while it rang). The caller goes on the instant queue as a call-back, which dials inside the
 * calling window like any other. DNC and an existing plan for the same lead are respected by enqueue_instant.
 */
create function public.queue_missed_call() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if new.direction = 'inbound' and new.answered_at is null and new.lead_id is not null and new.agent_id is not null
     and not new.dry_run and new.status in ('busy', 'no_answer', 'canceled') and old.status is distinct from new.status
     and coalesce((select missed_call_callback from public.settings where id = 1), true) then
    v := public.enqueue_instant(new.lead_id, 'inbound_call', now(), 'missed_call', null);
    if (v ->> 'queued')::boolean then
      insert into public.lead_events (lead_id, kind, title, data, call_id)
      values (new.lead_id, 'call', 'Missed call: calling back', jsonb_build_object('queue_id', v ->> 'queue_id', 'reason', coalesce(new.end_reason, new.status::text)), new.id);
    end if;
  end if;
  return new;
end $$;
create trigger queue_missed_call after update of status on public.calls for each row execute function public.queue_missed_call();

/**
 * The agent tried to hand a caller to a person and nobody took the call (action.done handover_failed).
 * The admin is told, and the lead gets the person who was tried as its owner and a next step, so the
 * call-back the agent agreed is somebody's job.
 */
create function public.flag_failed_handover() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l public.leads;
begin
  if new.title like 'handover\_failed%' then
    select * into l from public.leads where id = new.lead_id;
    update public.leads set
      assigned_to = coalesce(assigned_to, nullif(new.data ->> 'rep', '')),
      next_action = coalesce(next_action, 'Call back: the handover to a person did not connect'),
      next_action_at = coalesce(next_action_at, now() + interval '30 minutes')
    where id = new.lead_id;
    insert into public.notifications (kind, title, body, link, data)
    values ('handover_failed', 'Handover did not connect',
            coalesce(l.name, l.phone::text, 'A caller') || coalesce(' · tried ' || nullif(new.data ->> 'rep', ''), '') || '. Agree the call-back the agent promised.',
            coalesce('/conversations/' || new.call_id, '/leads'), jsonb_build_object('lead_id', new.lead_id, 'call_id', new.call_id, 'rep', new.data ->> 'rep'));
  end if;
  return new;
end $$;
create trigger flag_failed_handover after insert on public.lead_events for each row execute function public.flag_failed_handover();

revoke execute on function public.queue_missed_call(), public.flag_failed_handover() from public, anon, authenticated;
