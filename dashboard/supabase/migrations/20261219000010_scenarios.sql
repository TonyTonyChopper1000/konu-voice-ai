-- Phase 14a: the scenario test suite. A run sends the 108 KONU test scenarios (or a chosen set) to an agent's
-- draft in Telugu, Hindi and English, and keeps each graded reply, so accuracy per language can be tracked
-- against the 95% target before real calls.

create table public.scenario_runs (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents (id) on delete cascade,
  agent_version integer,
  languages text[] not null check (languages <@ array['te', 'hi', 'en']::text[] and cardinality(languages) > 0),
  scenario_ids integer[] not null,
  status text not null default 'running' check (status in ('running', 'done', 'stopped')),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on public.scenario_runs (agent_id, started_at desc);

create table public.scenario_results (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.scenario_runs (id) on delete cascade,
  scenario_id integer not null check (scenario_id between 1 and 108),
  lang text not null check (lang in ('te', 'hi', 'en')),
  caller text not null,
  reply text,
  captured jsonb not null default '[]',
  verdict jsonb,
  pass boolean,
  error text,
  created_at timestamptz not null default now(),
  unique (run_id, scenario_id, lang)
);

/** Pass rate per language for one run: overall and for each check (intent, amount, unit, locality). */
create view public.scenario_scores with (security_invoker = true) as
select r.run_id, r.lang,
  count(*) filter (where r.pass is not null) as graded,
  count(*) filter (where r.pass) as passed,
  count(*) filter (where (r.verdict ->> 'intent_ok')::boolean) as intent_ok, count(*) filter (where r.verdict ->> 'intent_ok' is not null) as intent_n,
  count(*) filter (where (r.verdict ->> 'amount_ok')::boolean) as amount_ok, count(*) filter (where r.verdict ->> 'amount_ok' is not null) as amount_n,
  count(*) filter (where (r.verdict ->> 'unit_ok')::boolean) as unit_ok, count(*) filter (where r.verdict ->> 'unit_ok' is not null) as unit_n,
  count(*) filter (where (r.verdict ->> 'locality_ok')::boolean) as locality_ok, count(*) filter (where r.verdict ->> 'locality_ok' is not null) as locality_n
from public.scenario_results r
group by r.run_id, r.lang;

alter table public.scenario_runs enable row level security;
alter table public.scenario_results enable row level security;
create policy admin_all on public.scenario_runs for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_all on public.scenario_results for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.scenario_runs, public.scenario_results to authenticated;
grant usage on sequence public.scenario_results_id_seq to authenticated;
grant select on public.scenario_scores to authenticated;
grant all on public.scenario_runs, public.scenario_results to service_role;
