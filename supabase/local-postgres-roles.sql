-- ONLY for a plain local PostgreSQL (no Supabase CLI / Docker).
--
-- Supabase databases already have these roles; the migrations expect them.
-- Run this once before applying the migrations to a plain database:
--
--   psql "$DATABASE_URL" -f supabase/local-postgres-roles.sql
--   for f in supabase/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end;
$$;

grant usage on schema public to anon, authenticated;
