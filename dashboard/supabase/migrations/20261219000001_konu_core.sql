-- KONU Voice Agent Console: core schema.
-- One workspace, one admin. Every table is readable and writable only by an email in
-- public.allowed_users whose address Supabase has confirmed. Edge functions use the
-- service role and bypass these rules; the browser never holds that key.
-- Times are stored in UTC (timestamptz) and shown in Asia/Kolkata by the app.

create extension if not exists citext with schema extensions;

-- ============================================================ types

create type public.agent_status as enum ('draft', 'testing', 'live', 'paused', 'archived');
create type public.agent_job as enum ('inbound', 'instant', 'campaign');
create type public.call_direction as enum ('inbound', 'outbound');
create type public.call_status as enum ('queued', 'ringing', 'in_progress', 'completed', 'no_answer', 'busy', 'failed', 'canceled');
create type public.lead_stage as enum ('new', 'contacted', 'interested', 'visit_scheduled', 'visited', 'negotiation', 'booked', 'lost');
create type public.line_state as enum ('idle', 'reserved', 'ringing', 'talking', 'wrap_up');
create type public.campaign_status as enum ('draft', 'scheduled', 'running', 'paused', 'stopped', 'completed');
create type public.contact_status as enum ('queued', 'dialling', 'done', 'failed', 'skipped_dnc', 'max_attempts', 'canceled');
create type public.queue_status as enum ('pending', 'dialling', 'done', 'failed', 'canceled');
create type public.knowledge_type as enum ('fact', 'rule');
create type public.field_type as enum ('text', 'number', 'select', 'boolean', 'date');
create type public.project_status as enum ('active', 'pre_launch', 'sold_out', 'inactive');

-- A phone number in E.164 form, e.g. +919876543210.
create domain public.e164 as text check (value ~ '^\+[1-9][0-9]{7,14}$');

-- ============================================================ helpers

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

/** Turns what people type (098765 43210, 91-98765-43210, +91 98765 43210) into +919876543210, or null. */
create function public.to_e164(raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare d text;
begin
  if raw is null then return null; end if;
  d := regexp_replace(raw, '[^0-9+]', '', 'g');
  if d like '+%' then d := '+' || replace(substr(d, 2), '+', '');
  elsif d like '00%' then d := '+' || substr(d, 3);
  else
    d := ltrim(d, '0');
    if length(d) = 10 then d := '+91' || d;
    elsif length(d) = 12 and d like '91%' then d := '+' || d;
    else d := '+' || d;
    end if;
  end if;
  if d ~ '^\+[1-9][0-9]{7,14}$' and (d not like '+91%' or d ~ '^\+91[6-9][0-9]{9}$') then return d; end if;
  return null;
end $$;

-- ============================================================ who may sign in

create table public.allowed_users (
  email extensions.citext primary key,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

/** True only for a signed-in user whose confirmed email is on the allowed list. */
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from auth.users u
    join public.allowed_users a on a.email = u.email::extensions.citext and a.active
    where u.id = auth.uid() and u.email_confirmed_at is not null
  )
$$;

/** The app asks this after sign-in. */
create function public.am_i_admin() returns boolean
language sql stable set search_path = '' as $$ select public.is_admin() $$;

/**
 * Supabase Auth "Before User Created" hook: refuses every sign-up (email or Google) whose
 * address is not on the allowed list. Turn it on in Authentication, Hooks.
 */
create function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare addr text := lower(coalesce(event #>> '{user,email}', ''));
begin
  if exists (select 1 from public.allowed_users where email = addr::extensions.citext and active) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'Not authorised'));
end $$;

-- ============================================================ workspace

create table public.settings (
  id smallint primary key default 1 check (id = 1),
  business_name text not null default 'KONU',
  default_language text not null default 'te',
  timezone text not null default 'Asia/Kolkata',
  calling_window_start time not null default '10:00',
  calling_window_end time not null default '19:00',
  no_sundays boolean not null default true,
  quiet_hours jsonb not null default '{"start": "21:00", "end": "09:00"}',
  max_concurrent_lines smallint not null default 4 check (max_concurrent_lines between 1 and 4),
  recording_retention_days integer not null default 180 check (recording_retention_days > 0),
  consent_text text not null default 'This call is recorded for quality and training.',
  ai_disclosure_text text not null default 'I am an AI assistant calling on behalf of KONU.',
  cost_rates jsonb not null default '{"telephony_per_min_inr": 0, "tts_per_min_inr": 0, "llm_per_call_inr": 0}',
  notification_matrix jsonb not null default '{}',
  caller_memory_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  developer text,
  location text,
  configurations jsonb not null default '[]',   -- [{bhk: '3', size_sqft_min, size_sqft_max}]
  price_band text,
  price_min_inr numeric(14, 2),
  price_max_inr numeric(14, 2),
  possession_date date,
  amenities text[] not null default '{}',
  rera_no text,
  brochure_path text,                            -- object in the private "brochures" bucket
  location_pin jsonb,                            -- {lat, lng, maps_url}
  visit_slots jsonb not null default '[]',
  status public.project_status not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.numbers (
  id uuid primary key default gen_random_uuid(),
  e164 public.e164 not null unique,
  label text not null,
  kind text not null default 'virtual' check (kind in ('mobile', 'landline', 'toll_free', 'virtual')),
  provider text,
  provider_ref text,
  inbound_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================ agents

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  role text,
  job public.agent_job not null,
  status public.agent_status not null default 'draft',
  taking_calls boolean not null default false,
  description text,
  template text,
  primary_language text not null default 'te',
  languages text[] not null default '{te,en,hi}',
  voice jsonb not null default '{"provider": "piper", "voice_id": "", "language": "te", "speed": 1, "pitch": 0, "ambient": "quiet", "ambient_volume": 0.2}',
  behaviour jsonb not null default '{"interruption": 0.5, "silence_timeout_s": 8}',
  job_config jsonb not null default '{}',
  actions jsonb not null default '{"enabled": false}',
  config jsonb not null default '{"recording_notice": true, "ai_disclosure": true, "max_call_s": 600}',
  number_id uuid references public.numbers (id) on delete set null,
  current_version integer not null default 0,
  published_version integer,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A draft never takes real calls.
  constraint taking_calls_only_when_live check (not taking_calls or status = 'live')
);
create index on public.agents (status);

create table public.agent_projects (
  agent_id uuid not null references public.agents (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  primary key (agent_id, project_id)
);

create table public.scripts (
  agent_id uuid primary key references public.agents (id) on delete cascade,
  opening_line text not null default '',
  steps jsonb not null default '[]',             -- [{id, name, instruction, example}]
  end_rule text not null default '',
  variables text[] not null default '{name,project,source,budget}',
  strictness smallint not null default 50 check (strictness between 0 and 100),
  raw_prompt text,
  updated_at timestamptz not null default now()
);

create table public.agent_versions (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents (id) on delete cascade,
  version integer not null,
  snapshot jsonb not null,                       -- the compiled runtime payload
  note text,
  created_by text default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now(),
  unique (agent_id, version)
);

create table public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid references public.agents (id) on delete cascade,      -- null: applies to every agent
  project_id uuid references public.projects (id) on delete cascade,
  type public.knowledge_type not null,
  tag text,
  body text not null check (length(body) between 1 and 4000),
  source text not null default 'text' check (source in ('text', 'photo', 'voice', 'transcript', 'default')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.knowledge_items (agent_id);
create index on public.knowledge_items (project_id);

create table public.capture_fields (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid references public.agents (id) on delete cascade,      -- null: the default set
  key text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  label text not null,
  type public.field_type not null default 'text',
  options text[] not null default '{}',
  required boolean not null default false,
  sort smallint not null default 0,
  unique nulls not distinct (agent_id, key)
);

create table public.outcome_definitions (
  key text primary key check (key ~ '^[a-z][a-z_]*$'),
  label text not null,
  description text not null default '',
  kind text not null default 'neutral' check (kind in ('positive', 'neutral', 'negative')),
  sort smallint not null default 0
);

-- ============================================================ leads

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  phone public.e164 not null unique,
  name text,
  email text,
  project_id uuid references public.projects (id) on delete set null,
  source text,
  source_ref text,
  channel text,
  stage public.lead_stage not null default 'new',
  score smallint check (score between 0 and 100),
  is_hot boolean not null default false,
  assigned_to text,
  captured jsonb not null default '{}',
  tags text[] not null default '{}',
  notes text,
  consent boolean not null default false,
  consent_at timestamptz,
  dnc boolean not null default false,
  last_contacted_at timestamptz,
  next_action text,
  next_action_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector generated always as (
    to_tsvector('simple', coalesce(name, '') || ' ' || phone::text || ' ' || coalesce(email, '') || ' ' || coalesce(notes, '') || ' ' || captured::text)
  ) stored
);
create index on public.leads (stage);
create index on public.leads (project_id);
create index on public.leads (created_at desc);
create index on public.leads using gin (search);

create table public.lead_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  kind text not null check (kind in ('call', 'whatsapp', 'stage_change', 'note', 'field_change', 'campaign', 'visit', 'system')),
  title text not null,
  data jsonb not null default '{}',
  call_id uuid,
  occurred_at timestamptz not null default now()
);
create index on public.lead_events (lead_id, occurred_at desc);

create table public.dnc (
  phone public.e164 primary key,
  reason text,
  source text not null default 'manual' check (source in ('manual', 'upload', 'call_opt_out', 'trai')),
  added_at timestamptz not null default now()
);

create table public.caller_memory (
  phone public.e164 primary key,
  lead_id uuid references public.leads (id) on delete set null,
  summary text not null default '',
  facts jsonb not null default '{}',
  last_call_id uuid,
  updated_at timestamptz not null default now()
);

-- ============================================================ calling

create table public.campaign_lists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  source text not null check (source in ('upload', 'filter')),
  filter jsonb,
  column_map jsonb,
  row_count integer not null default 0,
  invalid_count integer not null default 0,
  duplicate_count integer not null default 0,
  dnc_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.campaign_list_rows (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.campaign_lists (id) on delete cascade,
  phone public.e164 not null,
  name text,
  lead_id uuid references public.leads (id) on delete set null,
  variables jsonb not null default '{}',
  unique (list_id, phone)
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  agent_id uuid not null references public.agents (id) on delete restrict,
  list_id uuid references public.campaign_lists (id) on delete set null,
  status public.campaign_status not null default 'draft',
  window_start time not null default '10:00',
  window_end time not null default '19:00',
  no_sundays boolean not null default true,
  retry_policy jsonb not null default '{"delays_min": [30, 180, 1440]}',
  max_attempts smallint not null default 3 check (max_attempts between 1 and 10),
  concurrency_share smallint not null default 2 check (concurrency_share between 1 and 4),
  starts_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.campaign_contacts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete set null,
  phone public.e164 not null,
  variables jsonb not null default '{}',
  status public.contact_status not null default 'queued',
  attempts smallint not null default 0,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz default now(),
  last_call_id uuid,
  last_outcome text,
  updated_at timestamptz not null default now(),
  unique (campaign_id, phone)
);
create index on public.campaign_contacts (campaign_id, status, next_attempt_at);

create table public.lead_sources (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('meta', 'website', 'portal_email', 'whatsapp', 'manual', 'csv')),
  name text not null,
  agent_id uuid references public.agents (id) on delete set null,
  config jsonb not null default '{}',
  enabled boolean not null default true,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.instant_queue (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  agent_id uuid references public.agents (id) on delete set null,
  source_id uuid references public.lead_sources (id) on delete set null,
  status public.queue_status not null default 'pending',
  attempts smallint not null default 0,
  received_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  first_dial_at timestamptz,
  last_call_id uuid,
  error text,
  updated_at timestamptz not null default now()
);
create index on public.instant_queue (status, next_attempt_at);

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  provider_call_id text unique,
  direction public.call_direction not null,
  agent_id uuid references public.agents (id) on delete set null,
  agent_version integer,
  lead_id uuid references public.leads (id) on delete set null,
  campaign_id uuid references public.campaigns (id) on delete set null,
  queue_id uuid references public.instant_queue (id) on delete set null,
  number_id uuid references public.numbers (id) on delete set null,
  from_e164 text,
  to_e164 text,
  line_id smallint,
  attempt smallint not null default 1,
  status public.call_status not null default 'queued',
  outcome text references public.outcome_definitions (key) on update cascade,
  end_reason text,
  dry_run boolean not null default false,
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  answered_at timestamptz,
  ended_at timestamptz,
  duration_s integer check (duration_s >= 0),
  recording_path text,                           -- object in the private "recordings" bucket
  recording_url text,                            -- provider URL, if it hosts the file
  transcript jsonb,                              -- [{speaker, text, lang, start_s, end_s}]
  summary text,
  extracted jsonb not null default '{}',
  insights jsonb not null default '{}',          -- talk ratio, sentiment, objections, next step
  cost_inr numeric(10, 2),
  reviewed boolean not null default false,
  flagged_for_training boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.calls (started_at desc);
create index on public.calls (lead_id, started_at desc);
create index on public.calls (agent_id, started_at desc);
create index on public.calls (campaign_id);
create index on public.calls (outcome);

alter table public.lead_events add constraint lead_events_call_fk foreign key (call_id) references public.calls (id) on delete set null;

create table public.call_lines (
  id smallint primary key check (id between 1 and 4),
  state public.line_state not null default 'idle',
  call_id uuid references public.calls (id) on delete set null,
  agent_id uuid references public.agents (id) on delete set null,
  lead_id uuid references public.leads (id) on delete set null,
  since timestamptz,
  updated_at timestamptz not null default now()
);

-- ============================================================ system

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('hot_lead', 'visit_booked', 'callback_requested', 'campaign_finished', 'agent_struggling', 'n8n_failure', 'morning_brief', 'system')),
  title text not null,
  body text,
  link text,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (created_at desc) where read_at is null;

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  direction text not null check (direction in ('in', 'out')),
  event text not null,
  provider_call_id text,
  idempotency_key text not null unique,          -- in: provider_call_id:event; out: a fresh uuid
  payload jsonb not null,
  status text not null default 'received' check (status in ('received', 'processed', 'failed', 'sent', 'ignored')),
  error text,
  attempts smallint not null default 1,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index on public.webhook_events (created_at desc);

-- Replay protection for signed webhooks: a nonce is accepted once.
create table public.webhook_nonces (
  nonce text primary key,
  seen_at timestamptz not null default now()
);

create table public.integrations (
  kind text primary key check (kind in ('n8n', 'telephony', 'tts', 'whatsapp', 'google_calendar', 'google_sheets', 'crm')),
  label text not null,
  config jsonb not null default '{}',            -- non-secret settings only
  secret_id uuid,                                -- vault.secrets id; the value never leaves the database to the browser
  enabled boolean not null default false,
  last_ok_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor text default (auth.jwt() ->> 'email'),
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);
create index on public.audit_log (at desc);

-- ============================================================ triggers

do $$
declare t text;
begin
  foreach t in array array['settings', 'projects', 'numbers', 'agents', 'scripts', 'knowledge_items', 'leads', 'caller_memory',
                           'campaign_lists', 'campaigns', 'campaign_contacts', 'lead_sources', 'instant_queue', 'calls',
                           'call_lines', 'integrations'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- Admin actions that matter later: publishing, pausing, script edits, DNC changes.
create function public.audit_agent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (action, entity, entity_id, after) values ('agent.create', 'agent', new.id, to_jsonb(new));
  elsif new.status is distinct from old.status or new.published_version is distinct from old.published_version
        or new.taking_calls is distinct from old.taking_calls or new.job is distinct from old.job then
    insert into public.audit_log (action, entity, entity_id, before, after)
    values ('agent.' || case when new.status is distinct from old.status then new.status::text else 'update' end, 'agent', new.id,
            jsonb_build_object('status', old.status, 'published_version', old.published_version, 'taking_calls', old.taking_calls, 'job', old.job),
            jsonb_build_object('status', new.status, 'published_version', new.published_version, 'taking_calls', new.taking_calls, 'job', new.job));
  end if;
  return new;
end $$;
create trigger audit after insert or update on public.agents for each row execute function public.audit_agent();

create function public.audit_script() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if to_jsonb(new) - 'updated_at' is distinct from to_jsonb(old) - 'updated_at' then
    insert into public.audit_log (action, entity, entity_id, before, after)
    values ('script.update', 'agent', new.agent_id, to_jsonb(old), to_jsonb(new));
  end if;
  return new;
end $$;
create trigger audit after update on public.scripts for each row execute function public.audit_script();

-- A number on the DNC list is marked on its lead and taken out of every queue at once.
create function public.dnc_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.leads set dnc = true where phone = new.phone;
    update public.campaign_contacts set status = 'skipped_dnc' where phone = new.phone and status = 'queued';
    update public.instant_queue q set status = 'canceled', error = 'On the DNC list'
      from public.leads l where l.id = q.lead_id and l.phone = new.phone and q.status = 'pending';
    insert into public.audit_log (action, entity, entity_id, after) values ('dnc.add', 'dnc', new.phone, to_jsonb(new));
    return new;
  end if;
  update public.leads set dnc = false where phone = old.phone;
  insert into public.audit_log (action, entity, entity_id, before) values ('dnc.remove', 'dnc', old.phone, to_jsonb(old));
  return old;
end $$;
create trigger dnc_changed after insert or delete on public.dnc for each row execute function public.dnc_changed();

create function public.lead_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.dnc := exists (select 1 from public.dnc where phone = new.phone);
  return new;
end $$;
create trigger lead_defaults before insert or update of phone on public.leads for each row execute function public.lead_defaults();

create function public.lead_stage_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.stage is distinct from old.stage then
    insert into public.lead_events (lead_id, kind, title, data)
    values (new.id, 'stage_change', 'Stage: ' || old.stage || ' → ' || new.stage, jsonb_build_object('from', old.stage, 'to', new.stage));
  end if;
  return new;
end $$;
create trigger lead_stage_event after update of stage on public.leads for each row execute function public.lead_stage_event();

-- Never dial a number on the DNC list, whichever path the dial comes from.
create function public.block_dnc_dial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.direction = 'outbound' and exists (select 1 from public.dnc where phone = new.to_e164) then
    raise exception 'DNC: % is on the do-not-call list', new.to_e164 using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger block_dnc_dial before insert on public.calls for each row execute function public.block_dnc_dial();

-- ============================================================ concurrency guard (4 lines)

/**
 * Takes a free line for a call, or returns null when every allowed line is busy: the
 * caller then puts the dial back in its queue. SKIP LOCKED means two dials at the same
 * moment can never take the same line, and a 5th dial gets nothing.
 */
create function public.claim_line(p_call_id uuid, p_agent_id uuid default null, p_lead_id uuid default null)
returns smallint
language plpgsql security definer set search_path = '' as $$
declare
  max_lines smallint := coalesce((select max_concurrent_lines from public.settings where id = 1), 4);
  line smallint;
begin
  select id into line from public.call_lines where call_id = p_call_id;   -- asked twice for the same call
  if line is not null then return line; end if;
  select id into line from public.call_lines
    where state = 'idle' and id <= max_lines order by id limit 1 for update skip locked;
  if line is null then return null; end if;
  update public.call_lines set state = 'reserved', call_id = p_call_id, agent_id = p_agent_id, lead_id = p_lead_id, since = now()
    where id = line;
  update public.calls set line_id = line where id = p_call_id;
  return line;
end $$;

create function public.set_line_state(p_call_id uuid, p_state public.line_state) returns void
language sql security definer set search_path = '' as $$
  update public.call_lines set state = p_state where call_id = p_call_id and p_state <> 'idle'
$$;

create function public.release_line(p_call_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.call_lines set state = 'idle', call_id = null, agent_id = null, lead_id = null, since = null where call_id = p_call_id
$$;

/** Frees lines whose call never reported an end. Run every few minutes (pg_cron, Phase 3). */
create function public.release_stale_lines(p_older_than interval default '15 minutes') returns integer
language sql security definer set search_path = '' as $$
  with freed as (
    update public.call_lines set state = 'idle', call_id = null, agent_id = null, lead_id = null, since = null
    where state <> 'idle' and since < now() - p_older_than returning 1
  ) select count(*)::integer from freed
$$;

-- ============================================================ credentials (Supabase Vault)

/** Stores or replaces an integration's secret. The admin can write it but never read it back. */
create function public.set_integration_secret(p_kind text, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if not public.is_admin() and coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not authorised'; end if;
  select secret_id into sid from public.integrations where kind = p_kind;
  if not found then raise exception 'Unknown integration %', p_kind; end if;
  if sid is null then
    sid := vault.create_secret(p_secret, 'konu_integration_' || p_kind);
    update public.integrations set secret_id = sid where kind = p_kind;
  else
    perform vault.update_secret(sid, p_secret);
  end if;
end $$;

/** For edge functions only (service role). */
create function public.get_integration_secret(p_kind text) returns text
language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret from public.integrations i join vault.decrypted_secrets s on s.id = i.secret_id where i.kind = p_kind
$$;

-- ============================================================ access

revoke all on all tables in schema public from anon;
-- Supabase grants new functions to anon and authenticated by default: take that back, then grant per function.
revoke all on all functions in schema public from anon, authenticated, public;
revoke all on all sequences in schema public from anon;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  -- Full access for the admin on the working tables.
  foreach t in array array['settings', 'projects', 'numbers', 'agents', 'agent_projects', 'scripts', 'agent_versions',
                           'knowledge_items', 'capture_fields', 'outcome_definitions', 'leads', 'lead_events', 'dnc',
                           'caller_memory', 'campaign_lists', 'campaign_list_rows', 'campaigns', 'campaign_contacts',
                           'lead_sources', 'instant_queue', 'calls', 'call_lines', 'notifications', 'webhook_events', 'integrations'] loop
    execute format('create policy admin_all on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
  -- Read only: the allowed list and the audit log are changed by SQL and triggers, not the app.
  foreach t in array array['allowed_users', 'audit_log'] loop
    execute format('create policy admin_read on public.%I for select to authenticated using (public.is_admin())', t);
  end loop;
  -- webhook_nonces: no policy at all, so only the service role sees it.
end $$;

-- RLS is enabled but not forced: the security definer helpers run as the table owner
-- (postgres on Supabase) and must read allowed_users without re-entering is_admin().

grant usage on schema public to authenticated;
grant execute on function public.is_admin(), public.am_i_admin(), public.to_e164(text), public.set_integration_secret(text, text) to authenticated;
grant execute on function public.claim_line(uuid, uuid, uuid), public.set_line_state(uuid, public.line_state), public.release_line(uuid),
  public.release_stale_lines(interval), public.get_integration_secret(text) to service_role;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
grant usage on schema public to supabase_auth_admin;

-- ============================================================ realtime

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.calls, public.call_lines, public.instant_queue, public.campaign_contacts, public.notifications;
  end if;
end $$;

-- ============================================================ storage (private)

insert into storage.buckets (id, name, public) values ('recordings', 'recordings', false), ('brochures', 'brochures', false)
  on conflict (id) do nothing;

create policy konu_admin_read on storage.objects for select to authenticated
  using (bucket_id in ('recordings', 'brochures') and public.is_admin());
create policy konu_admin_write on storage.objects for insert to authenticated
  with check (bucket_id = 'brochures' and public.is_admin());
create policy konu_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'brochures' and public.is_admin());
create policy konu_admin_delete on storage.objects for delete to authenticated
  using (bucket_id in ('recordings', 'brochures') and public.is_admin());

-- ============================================================ starting data

insert into public.allowed_users (email) values ('aiforkokku@gmail.com');
insert into public.settings (id) values (1);
insert into public.call_lines (id) values (1), (2), (3), (4);

insert into public.outcome_definitions (key, label, description, kind, sort) values
  ('qualified',      'Qualified',      'Site visit booked, or firm intent to buy.',           'positive', 1),
  ('interested',     'Interested',     'Wants to know more, no visit yet.',                   'positive', 2),
  ('callback',       'Callback',       'Asked to be called back at another time.',            'neutral',  3),
  ('not_interested', 'Not interested', 'Said no to the project or to buying now.',            'negative', 4),
  ('no_answer',      'No answer',      'Rang out with nobody picking up.',                    'neutral',  5),
  ('busy',           'Busy',           'The line was busy or the call was cut.',              'neutral',  6),
  ('voicemail',      'Voicemail',      'Reached voicemail.',                                  'neutral',  7),
  ('failed',         'Failed',         'The call could not be placed.',                       'negative', 8),
  ('wrong_number',   'Wrong number',   'The person is not the lead.',                         'negative', 9),
  ('dnc_requested',  'DNC requested',  'Asked never to be called again. Added to the DNC list.', 'negative', 10);

insert into public.capture_fields (agent_id, key, label, type, options, sort) values
  (null, 'project',             'Project',             'text',    '{}', 1),
  (null, 'purpose',             'Purpose',             'select',  '{Self-use,Investment}', 2),
  (null, 'budget_range',        'Budget range',        'select',  '{"Under ₹75L","₹75L–1Cr","₹1–1.5Cr","₹1.5–2Cr","₹2–3Cr","Above ₹3Cr"}', 3),
  (null, 'configuration',       'BHK / config',        'select',  '{2 BHK,3 BHK,4 BHK,Villa,Plot}', 4),
  (null, 'preferred_location',  'Preferred location',  'text',    '{}', 5),
  (null, 'possession_timeline', 'Possession timeline', 'select',  '{Ready to move,Within 1 year,1–2 years,2+ years}', 6),
  (null, 'visit_at',            'Visit date and time', 'date',    '{}', 7),
  (null, 'visit_booked',        'Visit booked',        'boolean', '{}', 8),
  (null, 'decision_maker',      'Decision maker',      'boolean', '{}', 9),
  (null, 'loan_needed',         'Loan needed',         'boolean', '{}', 10),
  (null, 'caller_question',     'Caller question',     'text',    '{}', 11);

insert into public.knowledge_items (agent_id, type, tag, body, source) values
  (null, 'rule', 'pricing',    'Never quote a final price. Share the published price band only, and offer a site visit for exact pricing.', 'default'),
  (null, 'rule', 'compliance', 'Never guarantee returns, rental yield or price appreciation.', 'default'),
  (null, 'rule', 'pricing',    'Never promise a discount or offer that the KONU team has not approved.', 'default'),
  (null, 'rule', 'privacy',    'Never share another buyer''s name, number or details.', 'default'),
  (null, 'rule', 'goal',       'Always offer a site visit before the call ends.', 'default'),
  (null, 'rule', 'compliance', 'If the person asks not to be called again, apologise, confirm, and end the call. They go on the DNC list.', 'default');

insert into public.projects (name, slug, developer, location, status) values
  ('IRA Moonglade', 'ira-moonglade', 'IRA Realty', 'Kokapet, Hyderabad', 'active');

insert into public.integrations (kind, label, config, enabled) values
  ('n8n',             'n8n',             '{"base_url": "https://konuproptech.app.n8n.cloud"}', true),
  ('telephony',       'Telephony',       '{}', false),
  ('tts',             'Text to speech',  '{"provider": "piper"}', false),
  ('whatsapp',        'WhatsApp',        '{}', false),
  ('google_calendar', 'Google Calendar', '{}', false),
  ('google_sheets',   'Google Sheets',   '{}', false),
  ('crm',             'CRM',             '{}', false);
