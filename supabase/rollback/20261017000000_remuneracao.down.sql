-- =====================================================================
-- REVERSÃO de 20261017000000_remuneracao.sql
--
-- NÃO é migração automática: fica fora de supabase/migrations de propósito.
-- Rode manualmente, numa transação, só se for preciso desfazer a remuneração:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f supabase/rollback/20261017000000_remuneracao.down.sql
--
-- O que é desfeito: funções, extrato, gatilho de proteção de atendimentos e o acesso às tabelas novas.
--
-- O que é PRESERVADO, para não perder histórico financeiro:
--   commission_rules, commission_entries e commission_payouts continuam no banco, sem acesso pela API
--   e com a proteção contra alteração e exclusão; settings.comissao_base também fica.
--   Para apagar de vez (IRREVERSÍVEL), faça antes um backup com pg_dump e rode o bloco final comentado.
--
-- ATENÇÃO: o passo 3 reabre a brecha de barbers.commission_pct (qualquer visitante volta a ler o percentual).
-- Só reverta o passo 3 se o app antigo (que lê barbers com "*") voltar ao ar.
-- =====================================================================

-- 1. funções da API
drop function if exists public.commission_statement(date, date, uuid);
drop function if exists public.owner_commission_rule_save(uuid, uuid, text, int, int, date, text);
drop function if exists public.owner_commission_rule_revoke(uuid, text);
drop function if exists public.owner_commission_approve(uuid[]);
drop function if exists public.owner_commission_reverse(uuid, text);
drop function if exists public.owner_commission_adjust(uuid, int, text, uuid);
drop function if exists public.owner_payout_create(uuid, int, date, date, date, text, public.pay_method, text, uuid);
drop function if exists public.owner_payout_void(uuid, text);
drop function if exists app_private.commission_ledger(uuid);
drop function if exists app_private.commission_lines(date, date, uuid);
drop function if exists app_private.commission_rule_for(uuid, uuid, date);
drop function if exists app_private.commission_base(text, int, int);
drop function if exists app_private.commission_amount(text, int, int, int);

-- 2. gatilho em appointments (as tabelas novas guardam a proteção própria)
drop trigger if exists t_appointments_guard_commission on public.appointments;
drop function if exists app_private.appt_guard_commission_delete();

-- tabelas preservadas, mas fora do alcance da API
drop policy if exists own_or_self_rules on public.commission_rules;
drop policy if exists own_or_self_entries on public.commission_entries;
drop policy if exists own_or_self_payouts on public.commission_payouts;
revoke all on public.commission_rules, public.commission_entries, public.commission_payouts from anon, authenticated;

-- 3. leitura de barbers como era antes (reabre a brecha; veja o aviso no topo)
revoke select (id, name, bio, photo_url, active, sort, created_at) on public.barbers from anon, authenticated;
grant select on public.barbers to anon, authenticated;
comment on column public.barbers.commission_pct is null;

-- ---------------------------------------------------------------------
-- (OPCIONAL e IRREVERSÍVEL) apagar o histórico de remuneração. Faça backup antes.
-- drop trigger t_commission_rules_guard on public.commission_rules;
-- drop trigger t_commission_entries_guard on public.commission_entries;
-- drop trigger t_commission_payouts_guard on public.commission_payouts;
-- drop table public.commission_payouts, public.commission_entries, public.commission_rules;
-- drop function app_private.guard_rules(), app_private.guard_entries(), app_private.guard_payouts();
-- alter table public.settings drop column comissao_base;
-- ---------------------------------------------------------------------
