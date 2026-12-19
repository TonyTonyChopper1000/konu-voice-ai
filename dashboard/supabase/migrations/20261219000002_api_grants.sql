-- Table privileges for the API roles.
-- Newer Supabase projects no longer grant new tables to the API roles automatically, so without
-- this even the admin got "permission denied". Row-level security still decides which rows
-- anyone sees: these grants only let the request reach the rules.
--   anon           nothing at all (signed-out visitors)
--   authenticated  the working tables; RLS lets only the allowed admin through
--   service_role   everything (edge functions); it bypasses RLS

grant usage on schema public to authenticated, service_role;

-- The working tables
grant select, insert, update, delete on all tables in schema public to authenticated;
-- ...but these are read-only from the app, and webhook_nonces is not visible at all
revoke insert, update, delete on public.allowed_users, public.audit_log from authenticated;
revoke all on public.webhook_nonces from authenticated;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Functions the browser may call (the rest stay with the service role, from migration 1)
grant execute on function public.is_admin(), public.am_i_admin(), public.to_e164(text), public.set_integration_secret(text, text) to authenticated;
grant execute on function public.is_admin(), public.am_i_admin(), public.to_e164(text) to service_role;

-- Tables added by later migrations get the same treatment by default.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public grant execute on functions to service_role;

-- Signed-out visitors get nothing.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
