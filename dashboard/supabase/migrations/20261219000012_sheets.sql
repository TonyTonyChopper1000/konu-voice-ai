-- Phase 11: Google Sheets, direct. A sheet can feed leads in (each new row is a lead, called like a form lead,
-- and its result is written back to the row) or be kept up to date with every lead and its latest call.
-- The sync itself runs in the edge functions (they hold the Google key); this file keeps the state.

alter table public.lead_sources drop constraint if exists lead_sources_kind_check;
alter table public.lead_sources add constraint lead_sources_kind_check
  check (kind in ('meta', 'google', 'website', 'social', 'portal', 'portal_email', 'whatsapp', 'manual', 'csv', 'sheet'));

create table public.sheet_syncs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  spreadsheet_id text not null check (spreadsheet_id ~ '^[A-Za-z0-9_-]{20,}$'),
  tab text not null check (length(tab) between 1 and 100),
  mode text not null check (mode in ('leads_in', 'export')),
  -- leads_in: 1-based columns, the header row, and the last row already read
  phone_col int check (phone_col > 0),
  name_col int check (name_col > 0),
  email_col int check (email_col > 0),
  project_col int check (project_col > 0),
  header_row int not null default 1 check (header_row > 0),
  last_row int not null default 1 check (last_row > 0),
  call_new boolean not null default true,
  write_back boolean not null default true,
  result_col int check (result_col > 0),
  project_id uuid references public.projects (id) on delete set null,
  enabled boolean not null default true,
  rows_in int not null default 0,
  last_run_at timestamptz,
  last_write_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (mode = 'export' or phone_col is not null),
  unique (spreadsheet_id, tab)
);

-- Which lead each sheet row became, so its result can go back to the same row.
create table public.sheet_rows (
  sync_id uuid not null references public.sheet_syncs (id) on delete cascade,
  row_no int not null check (row_no > 0),
  lead_id uuid references public.leads (id) on delete set null,
  phone text,
  problem text,
  written_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (sync_id, row_no)
);
create index on public.sheet_rows (lead_id);

alter table public.sheet_syncs enable row level security;
alter table public.sheet_rows enable row level security;
create policy admin_all on public.sheet_syncs for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_all on public.sheet_rows for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.sheet_syncs, public.sheet_rows to authenticated;
grant all on public.sheet_syncs, public.sheet_rows to service_role;

/** The latest state of a lead, as written to a sheet. Runs as the reader, so only the admin and the service role see rows. */
create view public.sheet_lead_results with (security_invoker = true) as
select l.id as lead_id, l.name, l.phone::text as phone, l.email, l.source, p.name as project, l.stage::text as stage,
       c.outcome, coalesce(c.summary, '') as summary, l.captured,
       coalesce(l.next_action, '') as next_action, l.next_action_at, l.last_contacted_at, l.dnc, l.created_at,
       greatest(l.updated_at, c.ended_at) as changed_at
from public.leads l
left join public.projects p on p.id = l.project_id
left join lateral (
  select x.outcome, x.summary, x.ended_at from public.calls x where x.lead_id = l.id and x.ended_at is not null order by x.ended_at desc limit 1
) c on true;
grant select on public.sheet_lead_results to authenticated, service_role;

/** Rows of a leads-in sheet still to write: new ones, ones not called (with the reason), and ones whose lead changed. */
create function public.sheet_rows_to_write(p_sync uuid, p_limit int default 200)
returns table (row_no int, lead_id uuid, stage text, outcome text, summary text, next_action text, next_action_at timestamptz, last_contacted_at timestamptz, problem text)
language sql stable set search_path = '' as $$
  select r.row_no, r.lead_id, v.stage, v.outcome, v.summary, v.next_action, v.next_action_at, v.last_contacted_at, r.problem
  from public.sheet_rows r left join public.sheet_lead_results v on v.lead_id = r.lead_id
  where r.sync_id = p_sync and (r.written_at is null or v.changed_at > r.written_at)
  order by r.row_no limit p_limit
$$;
grant execute on function public.sheet_rows_to_write(uuid, int) to authenticated, service_role;
create trigger set_updated_at before update on public.sheet_syncs for each row execute function public.set_updated_at();
