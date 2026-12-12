-- The server reaches the database with the secret key, which acts as the
-- `service_role`. That role bypasses row-level security but, like any role,
-- still needs ordinary table privileges. The initial migration assumed
-- Supabase grants these automatically to new tables; it does not on this
-- project, so every server read and write was refused. Grant them explicitly.
--
-- The browser roles (anon, authenticated) remain without any access.

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
-- admin_audit's identity column draws from a sequence.
grant usage, select on all sequences in schema public to service_role;

-- Tables and sequences created later by this role get the same access.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
