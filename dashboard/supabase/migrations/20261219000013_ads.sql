-- Phase 10: ad-driven outbound. Where each lead came from (platform, campaign, ad set, ad, form, click id),
-- which project each ad campaign is for (set in the console, not in n8n), a retry policy per lead source,
-- conversions sent back to Meta and Google, spend per campaign, and consent checked again at dial time.

-- ------------------------------------------------------------ attribution
alter table public.leads add column if not exists attribution jsonb not null default '{}';
alter table public.leads add column if not exists ad_platform text check (ad_platform in ('meta', 'google', 'other'));
alter table public.leads add column if not exists ad_campaign_id text;
create index if not exists leads_ad_campaign on public.leads (ad_platform, ad_campaign_id) where ad_campaign_id is not null;

/** Every ad campaign a lead has come from; the admin maps each one to a project. */
create table public.ad_campaigns (
  platform text not null check (platform in ('meta', 'google', 'other')),
  campaign_id text not null check (length(campaign_id) between 1 and 200),
  name text,
  project_id uuid references public.projects (id) on delete set null,
  leads int not null default 0,
  first_lead_at timestamptz not null default now(),
  last_lead_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, campaign_id)
);

/** Spend per campaign per day, pulled from the ad platforms (rupees). */
create table public.ad_spend (
  platform text not null check (platform in ('meta', 'google')),
  campaign_id text not null,
  day date not null,
  campaign_name text,
  spend_inr numeric(14, 2) not null default 0 check (spend_inr >= 0),
  updated_at timestamptz not null default now(),
  primary key (platform, campaign_id, day)
);

/** One conversion per lead, platform and milestone, sent back so the platforms optimise for real buyers. */
create table public.ad_conversions (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.leads (id) on delete cascade,
  platform text not null check (platform in ('meta', 'google')),
  event text not null check (event in ('QualifiedLead', 'VisitBooked', 'VisitAttended', 'Booked')),
  occurred_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts smallint not null default 0,
  error text,
  sent_at timestamptz,
  unique (lead_id, platform, event)
);
create index on public.ad_conversions (status) where status = 'pending';

alter table public.ad_campaigns enable row level security;
alter table public.ad_spend enable row level security;
alter table public.ad_conversions enable row level security;
create policy admin_all on public.ad_campaigns for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_all on public.ad_spend for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_all on public.ad_conversions for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.ad_campaigns, public.ad_spend to authenticated;
grant select on public.ad_conversions to authenticated;
grant all on public.ad_campaigns, public.ad_spend, public.ad_conversions to service_role;
create trigger set_updated_at before update on public.ad_campaigns for each row execute function public.set_updated_at();

/**
 * Records where a new lead came from. attribution: {platform, campaign_id, campaign_name, adset_id, ad_id, form_id,
 * lead_id (the platform's own), gclid, fbclid}. A lead keeps its first ad; the campaign's project fills an empty project.
 */
create function public.attribute_lead(p_lead uuid, p_attr jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_platform text := case when p_attr ->> 'platform' in ('meta', 'google') then p_attr ->> 'platform' when nullif(p_attr ->> 'campaign_id', '') is not null then 'other' end;
  v_campaign text := left(nullif(trim(p_attr ->> 'campaign_id'), ''), 200);
  v_project uuid;
  v_attr jsonb;
begin
  if p_lead is null or p_attr is null or jsonb_typeof(p_attr) <> 'object' then return; end if;
  select jsonb_object_agg(key, left(value #>> '{}', 300)) into v_attr from jsonb_each(p_attr)
  where key in ('platform', 'campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'ad_id', 'form_id', 'lead_id', 'gclid', 'fbclid', 'utm_source', 'utm_medium', 'utm_campaign')
    and nullif(value #>> '{}', '') is not null;
  if v_attr is null then return; end if;
  if v_campaign is not null then
    insert into public.ad_campaigns as a (platform, campaign_id, name, leads)
    values (v_platform, v_campaign, nullif(left(p_attr ->> 'campaign_name', 200), ''), 1)
    on conflict (platform, campaign_id) do update set leads = a.leads + 1, last_lead_at = now(), name = coalesce(excluded.name, a.name)
    returning project_id into v_project;
  end if;
  update public.leads set
    attribution = case when attribution = '{}' then v_attr else attribution end,
    ad_platform = coalesce(ad_platform, v_platform),
    ad_campaign_id = coalesce(ad_campaign_id, v_campaign),
    project_id = coalesce(project_id, v_project)
  where id = p_lead;
end $$;

-- The event handler gains the attribution step: the old one runs first, then a new lead gets its ad recorded.
alter function public.apply_call_event(jsonb) rename to apply_call_event_core;
create function public.apply_call_event(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  v_out := public.apply_call_event_core(p);
  if p ->> 'event' = 'lead.created' and (v_out ->> 'ok')::boolean and v_out ? 'lead_id' and jsonb_typeof(p -> 'attribution') = 'object' then
    perform public.attribute_lead((v_out ->> 'lead_id')::uuid, p -> 'attribution');
  end if;
  return v_out;
end $$;
revoke execute on function public.apply_call_event_core(jsonb), public.apply_call_event(jsonb), public.attribute_lead(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_call_event_core(jsonb), public.apply_call_event(jsonb), public.attribute_lead(uuid, jsonb) to service_role;

-- ------------------------------------------------------------ retry policy per lead source
-- {"mode": "agent"} (the agent's own delays) or {"mode": "daily", "days": 4}: one try on each of the next eligible days.
alter table public.lead_sources add column if not exists retry_policy jsonb not null default '{"mode": "agent"}'
  check (retry_policy ->> 'mode' in ('agent', 'daily') and (retry_policy ->> 'mode' = 'agent' or (retry_policy ->> 'days')::int between 1 and 7));

/** The next eligible day's try: the same time of day as the first one, inside the calling window. */
create function public.next_daily_try(p_first timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  s public.settings;
  v_local timestamp;
  v_day date;
  v_time time;
begin
  select * into s from public.settings where id = 1;
  v_local := coalesce(p_first, now()) at time zone s.timezone;
  v_time := greatest(s.calling_window_start, least(v_local::time, s.calling_window_end - interval '30 minutes'));
  v_day := (now() at time zone s.timezone)::date + 1;
  if s.no_sundays and extract(isodow from v_day) = 7 then v_day := v_day + 1; end if;
  return (v_day + v_time) at time zone s.timezone;
end $$;

/** After a queued or campaign call ends: done, a retry (the source's daily policy, else the agent's delays) or given up. */
create or replace function public.after_dial(p_call uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.calls;
  q public.instant_queue;
  cc public.campaign_contacts;
  k public.campaigns;
  v_reached boolean;
  v_delays jsonb;
  v_max integer;
  v_policy jsonb;
begin
  select * into c from public.calls where id = p_call;
  if not found then return; end if;
  v_reached := c.answered_at is not null and c.outcome is distinct from 'voicemail';

  if c.queue_id is not null then
    select * into q from public.instant_queue where id = c.queue_id for update;
    select retry_policy into v_policy from public.lead_sources where id = q.source_id;
    select (job_config -> 'retries_min'), coalesce((job_config ->> 'max_attempts')::integer, 3) into v_delays, v_max from public.agents where id = q.agent_id;
    v_delays := case when jsonb_typeof(v_delays) = 'array' and jsonb_array_length(v_delays) > 0 then v_delays else '[10, 60, 240]' end;
    -- a daily policy covers new leads; a callback or follow-up keeps the agent's own schedule
    if v_policy ->> 'mode' = 'daily' and q.reason = 'new_lead' then v_max := (v_policy ->> 'days')::integer; end if;
    if v_reached or c.dry_run then
      update public.instant_queue set status = 'done', last_call_id = c.id, error = null where id = q.id;
    elsif q.status = 'canceled' then
      null;
    elsif q.attempts >= v_max then
      update public.instant_queue set status = 'failed', last_call_id = c.id, error = 'Not reached after ' || q.attempts || ' tries' where id = q.id;
    else
      update public.instant_queue set status = 'pending', last_call_id = c.id,
        next_attempt_at = case when v_policy ->> 'mode' = 'daily' and q.reason = 'new_lead' then public.next_daily_try(q.first_dial_at)
          else now() + make_interval(mins => coalesce((v_delays ->> least(q.attempts, jsonb_array_length(v_delays)) - 1)::integer, 60)) end,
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

-- ------------------------------------------------------------ consent at dial time
-- "Permission to call" (leads.consent, a campaign's basis) is separate from "able to dial" (a number, not on DNC).
-- A promotional campaign (people who never enquired) needs a registered 140-series number and DLT first.
alter table public.settings add column if not exists promo_calling_ready boolean not null default false;
alter table public.campaigns add column if not exists consent_basis text not null default 'enquired' check (consent_basis in ('enquired', 'promotional'));

create or replace function public.start_call(p jsonb) returns jsonb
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
    -- permission, checked again now: a promotional campaign without the registered number, or an ad lead that said no to calls
    if nullif(p ->> 'campaign_id', '') is not null and not s.promo_calling_ready
       and exists (select 1 from public.campaigns where id = (p ->> 'campaign_id')::uuid and consent_basis = 'promotional') then
      return jsonb_build_object('ok', false, 'reason', 'no_consent');
    end if;
    if nullif(p ->> 'queue_id', '') is not null and exists (
      select 1 from public.instant_queue q join public.leads l on l.id = q.lead_id
      where q.id = (p ->> 'queue_id')::uuid and q.reason = 'new_lead' and q.source in ('meta', 'google') and not l.consent) then
      return jsonb_build_object('ok', false, 'reason', 'no_consent');
    end if;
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

-- ------------------------------------------------------------ campaigns from ad leads
/** A calling list from leads: by stage, project, source, hot, and now ad platform, ad campaign and the date they arrived. */
create or replace function public.create_list_from_leads(p_name text, p_filter jsonb) returns jsonb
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
    and (nullif(p_filter ->> 'ad_platform', '') is null or l.ad_platform = p_filter ->> 'ad_platform')
    and (nullif(p_filter ->> 'ad_campaign_id', '') is null or l.ad_campaign_id = p_filter ->> 'ad_campaign_id')
    and (nullif(p_filter ->> 'from', '') is null or l.created_at >= ((p_filter ->> 'from')::date::timestamp at time zone 'Asia/Kolkata'))
    and (nullif(p_filter ->> 'to', '') is null or l.created_at < (((p_filter ->> 'to')::date + 1)::timestamp at time zone 'Asia/Kolkata'))
  on conflict (list_id, phone) do nothing;
  get diagnostics v_n = row_count;
  update public.campaign_lists set row_count = v_n where id = v_list;
  return jsonb_build_object('list_id', v_list, 'rows', v_n, 'invalid', 0, 'duplicates', 0, 'dnc', 0);
end $$;

-- ------------------------------------------------------------ conversions back to the ad platforms
/** Milestones in order; reaching one records it and any earlier one not yet recorded. */
create function public.lead_ad_conversions() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_level int;
begin
  if coalesce(new.ad_platform, '') not in ('meta', 'google') or new.stage is not distinct from old.stage then return new; end if;
  v_level := case new.stage when 'interested' then 1 when 'visit_scheduled' then 2 when 'visited' then 3 when 'negotiation' then 3 when 'booked' then 4 else 0 end;
  if v_level = 0 then return new; end if;
  insert into public.ad_conversions (lead_id, platform, event)
  select new.id, new.ad_platform, e from unnest(array['QualifiedLead', 'VisitBooked', 'VisitAttended', 'Booked']) with ordinality as x(e, n)
  where n <= v_level
  on conflict (lead_id, platform, event) do nothing;
  return new;
end $$;
create trigger lead_ad_conversions after update of stage on public.leads for each row execute function public.lead_ad_conversions();

/** Conversions to send now, with what each platform matches on. Service role only. */
create function public.conversions_to_send(p_limit int default 100)
returns table (id bigint, platform text, event text, occurred_at timestamptz, phone text, email text, attribution jsonb, attempts smallint)
language sql stable security definer set search_path = '' as $$
  select c.id, c.platform, c.event, c.occurred_at, l.phone::text, l.email, l.attribution, c.attempts
  from public.ad_conversions c join public.leads l on l.id = c.lead_id
  where c.status = 'pending' and c.attempts < 5
  order by c.id limit p_limit
$$;
revoke execute on function public.conversions_to_send(int) from public, anon, authenticated;
grant execute on function public.conversions_to_send(int) to service_role;

-- ------------------------------------------------------------ cost per campaign
/**
 * Per ad campaign for India dates [p_from, p_to]: spend, leads, qualified, visits booked and attended, bookings.
 * Runs as the reader, so only the admin sees numbers.
 */
create function public.ad_campaign_report(p_from date, p_to date)
returns table (platform text, campaign_id text, name text, project text, spend_inr numeric, leads bigint, qualified bigint, visits_booked bigint, visits bigint, bookings bigint, conversions_sent bigint)
language sql stable security invoker set search_path = '' as $$
  with l as (
    select x.* from public.leads x
    where x.ad_campaign_id is not null
      and x.created_at >= (p_from::timestamp at time zone 'Asia/Kolkata') and x.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
  ), reached as (
    select l.ad_platform, l.ad_campaign_id, l.id,
      l.stage in ('interested', 'visit_scheduled', 'visited', 'negotiation', 'booked') or exists (select 1 from public.ad_conversions c where c.lead_id = l.id and c.event = 'QualifiedLead') as q,
      l.stage in ('visit_scheduled', 'visited', 'negotiation', 'booked') or exists (select 1 from public.ad_conversions c where c.lead_id = l.id and c.event = 'VisitBooked') as vb,
      l.stage in ('visited', 'negotiation', 'booked') or exists (select 1 from public.ad_conversions c where c.lead_id = l.id and c.event = 'VisitAttended') as v,
      l.stage = 'booked' as b
    from l
  ), sp as (
    select s.platform, s.campaign_id, sum(s.spend_inr) as spend, max(s.campaign_name) as name from public.ad_spend s
    where s.day between p_from and p_to group by 1, 2
  ), keys as (
    select ad_platform as platform, ad_campaign_id as campaign_id from reached union select platform, campaign_id from sp
  )
  select k.platform, k.campaign_id, coalesce(a.name, sp.name, k.campaign_id), p.name, coalesce(sp.spend, 0),
    count(r.id), count(r.id) filter (where r.q), count(r.id) filter (where r.vb), count(r.id) filter (where r.v), count(r.id) filter (where r.b),
    (select count(*) from public.ad_conversions c join public.leads x on x.id = c.lead_id
      where x.ad_platform = k.platform and x.ad_campaign_id = k.campaign_id and c.status = 'sent')
  from keys k
  left join reached r on r.ad_platform = k.platform and r.ad_campaign_id = k.campaign_id
  left join sp on sp.platform = k.platform and sp.campaign_id = k.campaign_id
  left join public.ad_campaigns a on a.platform = k.platform and a.campaign_id = k.campaign_id
  left join public.projects p on p.id = a.project_id
  group by k.platform, k.campaign_id, a.name, sp.name, sp.spend, p.name
  order by coalesce(sp.spend, 0) desc, count(r.id) desc
$$;
grant execute on function public.ad_campaign_report(date, date) to authenticated, service_role;
grant execute on function public.next_daily_try(timestamptz) to service_role;

/** Mapping a campaign to a project fills the project on its leads that have none. */
create function public.ad_campaign_mapped() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.project_id is not null and new.project_id is distinct from old.project_id then
    update public.leads set project_id = new.project_id where ad_platform = new.platform and ad_campaign_id = new.campaign_id and project_id is null;
  end if;
  return new;
end $$;
create trigger ad_campaign_mapped after update of project_id on public.ad_campaigns for each row execute function public.ad_campaign_mapped();

/** A promotional campaign cannot start until the registered 140-series number and DLT are confirmed in Settings. */
create function public.campaign_needs_promo_setup() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.consent_basis = 'promotional' and new.status in ('scheduled', 'running') and old.status is distinct from new.status
     and not (select promo_calling_ready from public.settings where id = 1) then
    raise exception 'Promotional calls need a registered 140-series number and DLT registration. Confirm both in Settings → Calling first.';
  end if;
  return new;
end $$;
create trigger campaign_needs_promo_setup before update of status on public.campaigns for each row execute function public.campaign_needs_promo_setup();
