-- Simulação mínima do Supabase para testar as migrações
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
-- colunas usadas pelo app que existem no auth.users real do Supabase
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique,
  created_at timestamptz default now(), invited_at timestamptz, email_confirmed_at timestamptz, last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
-- Como no Supabase: tudo o que for criado em public nasce liberado para anon, authenticated e service_role.
-- (As migrações precisam revogar explicitamente; estes testes pegam qualquer revoke esquecido.)
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
grant usage on schema auth to service_role;
grant select on auth.users to service_role;
-- Como no Supabase: a publicação do Realtime já existe (as migrações só adicionam tabelas nela).
create publication supabase_realtime;
