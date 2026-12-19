-- Phase 4: what the Conversations, Leads and Incoming calls pages read. Views run as the reader
-- (security_invoker), so the admin-only rules on the tables still decide who sees anything.

/** One row per call, with the names the pages show, so they can be searched and filtered on the server. */
create view public.call_feed with (security_invoker = true) as
select
  c.id, c.direction, c.status, c.outcome, c.dry_run, c.reviewed, c.flagged_for_training,
  c.agent_id, a.name as agent_name,
  c.lead_id, l.name as lead_name, l.stage as lead_stage, l.is_hot as lead_hot,
  coalesce(case when c.direction = 'inbound' then c.from_e164 else c.to_e164 end, l.phone) as phone,
  c.number_id, n.label as number_label, c.campaign_id,
  coalesce(c.started_at, c.queued_at) as at, c.answered_at, c.ended_at, c.duration_s,
  c.summary, c.end_reason, c.cost_inr, c.attempt,
  (c.recording_path is not null or c.recording_url is not null) as has_recording,
  (c.transcript is not null and jsonb_typeof(c.transcript) = 'array' and jsonb_array_length(c.transcript) > 0) as has_transcript
from public.calls c
left join public.agents a on a.id = c.agent_id
left join public.leads l on l.id = c.lead_id
left join public.numbers n on n.id = c.number_id;

/** Leads per stage, for the pipeline's column counts. */
create view public.lead_stage_counts with (security_invoker = true) as
select stage, count(*)::integer as leads, count(*) filter (where is_hot)::integer as hot
from public.leads
group by stage;

/** People who rang in the last 30 days and did not get through, and whether anyone has called them back. */
create view public.missed_callers with (security_invoker = true) as
with missed as (
  select public.any_e164(c.from_e164) as phone, count(*)::integer as tries, max(coalesce(c.started_at, c.queued_at)) as last_at,
         (array_agg(c.number_id order by coalesce(c.started_at, c.queued_at) desc))[1] as number_id
  from public.calls c
  where c.direction = 'inbound' and not c.dry_run and c.status in ('no_answer', 'busy', 'canceled', 'failed')
    and coalesce(c.started_at, c.queued_at) > now() - interval '30 days' and public.any_e164(c.from_e164) is not null
  group by public.any_e164(c.from_e164)
)
select m.phone, m.tries, m.last_at, m.number_id, l.id as lead_id, l.name as lead_name, l.dnc,
  exists (
    select 1 from public.calls o
    where o.to_e164 = m.phone and o.direction = 'outbound' and coalesce(o.started_at, o.queued_at) > m.last_at
  ) or exists (
    select 1 from public.calls i
    where public.any_e164(i.from_e164) = m.phone and i.direction = 'inbound' and i.status = 'completed' and coalesce(i.started_at, i.queued_at) > m.last_at
  ) as reached_since
from missed m
left join public.leads l on l.phone = m.phone;

grant select on public.call_feed, public.lead_stage_counts, public.missed_callers to authenticated, service_role;

-- Searching leads and calls by name.
create index if not exists leads_stage_updated on public.leads (stage, updated_at desc);
create index if not exists calls_started on public.calls (coalesce(started_at, queued_at) desc);
create index if not exists calls_inbound_from on public.calls (from_e164) where direction = 'inbound';
