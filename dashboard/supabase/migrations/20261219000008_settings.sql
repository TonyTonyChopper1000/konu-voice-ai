-- Phase 7: integrations with keys kept in Vault, notification choices, recording retention,
-- and forgetting a caller.

/**
 * Adds or updates an integration. Settings that are not secret go in config; the keys go in
 * Vault as one JSON text. The console can write keys but never read them back; only the edge
 * functions (service role) can, to test the connection and to use it.
 * p_secret null keeps the stored keys; an empty object keeps them too.
 */
create function public.save_integration(p_kind text, p_label text, p_auth_type text, p_config jsonb, p_secret jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if not public.is_admin() and coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not authorised'; end if;
  insert into public.integrations (kind, label, auth_type, config)
  values (p_kind, coalesce(nullif(trim(p_label), ''), p_kind), coalesce(p_auth_type, 'api_key'), coalesce(p_config, '{}'))
  on conflict (kind) do update set label = excluded.label, auth_type = excluded.auth_type, config = public.integrations.config || excluded.config;
  if p_secret is not null and jsonb_typeof(p_secret) = 'object' and p_secret <> '{}'::jsonb then
    select secret_id into sid from public.integrations where kind = p_kind;
    if sid is null then
      sid := vault.create_secret(p_secret::text, 'konu_integration_' || p_kind);
      update public.integrations set secret_id = sid, last_ok_at = null, last_error = null where kind = p_kind;
    else
      -- Keys not sent again are kept: merge with what is stored.
      perform vault.update_secret(sid, (coalesce((select decrypted_secret::jsonb from vault.decrypted_secrets where id = sid), '{}') || p_secret)::text);
      update public.integrations set last_ok_at = null, last_error = null where kind = p_kind;
    end if;
  end if;
end $$;

/** Forgets an integration's keys and switches it off. */
create function public.disconnect_integration(p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if not public.is_admin() then raise exception 'Not authorised'; end if;
  select secret_id into sid from public.integrations where kind = p_kind;
  update public.integrations set secret_id = null, enabled = false, last_ok_at = null, last_error = null where kind = p_kind;
  if sid is not null then delete from vault.secrets where id = sid; end if;
end $$;

/** Notifications the admin switched off in Settings are not created at all. */
create function public.notification_wanted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select notification_matrix ->> new.kind from public.settings where id = 1), 'true') = 'false' then return null; end if;
  return new;
end $$;
create trigger notification_wanted before insert on public.notifications for each row execute function public.notification_wanted();

/** Drops recording links older than the retention period in Settings. Runs daily where pg_cron is on. */
create function public.apply_retention() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.calls set recording_path = null, recording_url = null
  where (recording_path is not null or recording_url is not null)
    and coalesce(ended_at, started_at, queued_at) < now() - make_interval(days => (select recording_retention_days from public.settings where id = 1));
  get diagnostics n = row_count;
  return n;
end $$;

/** Forgets what a caller said before, so the agents greet them as new. */
create function public.forget_caller(p_phone text) returns void
language sql security invoker set search_path = '' as $$
  delete from public.caller_memory where phone = public.any_e164(p_phone);
$$;

revoke execute on function public.apply_retention() from public, anon, authenticated;
grant execute on function public.apply_retention() to service_role;
grant execute on function public.save_integration(text, text, text, jsonb, jsonb), public.disconnect_integration(text), public.forget_caller(text) to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('konu-retention', '15 21 * * *', 'select public.apply_retention()');  -- 02:45 IST
  end if;
exception when others then
  raise notice 'Retention not scheduled (%).', sqlerrm;
end $$;
