-- Semente com o ESQUEMA ANTERIOR ao P0 (sem customers.created_by_barber).
-- Usada por: node tests/db/postgres/run.cjs --semente-antes 20261016 tests/db/p0_dados_antigos.sql tests/db/p0_atualizacao.sql
-- Inclui o defeito que a auditoria encontrou: um sinal que ficou no barbeiro antigo após um reagendamento.
update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono@teste'),
  ('00000000-0000-0000-0000-0000000000b1', 'leo@teste'),
  ('00000000-0000-0000-0000-0000000000b2', 'rafa@teste');
insert into public.barbers (id, name, active) values
  ('10000000-0000-0000-0000-0000000000b1', 'Leo', true), ('10000000-0000-0000-0000-0000000000b2', 'Rafa', true);
insert into public.services (id, name, price_cents, duration_min, active) values ('20000000-0000-0000-0000-000000000001', 'Corte', 4000, 30, true);
insert into public.barber_services values
  ('10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001');
insert into public.staff (user_id, role, barber_id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono', null, 'Dono'),
  ('00000000-0000-0000-0000-0000000000b1', 'barbeiro', '10000000-0000-0000-0000-0000000000b1', 'Leo'),
  ('00000000-0000-0000-0000-0000000000b2', 'barbeiro', '10000000-0000-0000-0000-0000000000b2', 'Rafa');
insert into public.customers (id, name, phone, notes) values
  ('30000000-0000-0000-0000-0000000000c1', 'Antigo do Leo', '5598999990001', 'nota antiga 1'),
  ('30000000-0000-0000-0000-0000000000c2', 'Antigo do Rafa', '5598999990002', 'nota antiga 2'),
  ('30000000-0000-0000-0000-0000000000c3', 'Antigo sem atendimento', '5598999990003', '');
insert into public.appointments (id, customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source) values
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001',
   ((current_date - 2)::timestamp + time '10:00') at time zone 'America/Sao_Paulo', ((current_date - 2)::timestamp + time '10:30') at time zone 'America/Sao_Paulo', 'concluido', 4000, 30, 'equipe'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001',
   ((current_date + 3)::timestamp + time '10:00') at time zone 'America/Sao_Paulo', ((current_date + 3)::timestamp + time '10:30') at time zone 'America/Sao_Paulo', 'confirmado', 4000, 30, 'equipe');
insert into public.payments (appointment_id, barber_id, amount_cents, method, note) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', 4000, 'pix', 'pago'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000b2', 1000, 'pix', 'sinal');

-- o defeito: com a regra antiga, o dono move o horário com sinal do Rafa para o Leo
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
select public.staff_reschedule('40000000-0000-0000-0000-000000000002',
  ((current_date + 3)::timestamp + time '10:00') at time zone 'America/Sao_Paulo', '10000000-0000-0000-0000-0000000000b1');
commit;

-- fotografia dos dados para comparar depois da migração
create table public.zz_teste_foto as
  select 'customers' t, count(*) n, md5(string_agg(id::text || name || coalesce(phone, '') || notes, ',' order by id)) h from public.customers
  union all select 'appointments', count(*), md5(string_agg(id::text || barber_id::text || starts_at::text || status::text, ',' order by id)) from public.appointments
  union all select 'payments', count(*), md5(string_agg(id::text || coalesce(barber_id::text, '') || amount_cents::text || coalesce(voided_at::text, ''), ',' order by id)) from public.payments;
select t, n from public.zz_teste_foto order by t;
