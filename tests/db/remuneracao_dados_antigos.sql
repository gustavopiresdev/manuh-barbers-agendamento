-- Semente com o esquema ANTERIOR à remuneração (percentual em barbers.commission_pct).
-- Uso: node tests/db/postgres/run.cjs --semente-antes 20261017 tests/db/remuneracao_dados_antigos.sql tests/db/remuneracao_atualizacao.sql
insert into public.barbers (id, name, active, commission_pct) values
  ('10000000-0000-0000-0000-0000000000b1', 'Leo', true, 40),
  ('10000000-0000-0000-0000-0000000000b2', 'Rafa', true, 0),
  ('10000000-0000-0000-0000-0000000000b3', 'Bia', true, 37.5);
insert into public.services (id, name, price_cents, duration_min, active) values ('20000000-0000-0000-0000-000000000001', 'Corte', 5000, 30, true);
insert into public.customers (id, name, phone) values ('30000000-0000-0000-0000-000000000001', 'Cliente', '5598999990001');
insert into public.appointments (id, customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source)
values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001',
        now() - interval '3 days', now() - interval '3 days' + interval '30 min', 'concluido', 5000, 30, 'equipe');
insert into public.payments (appointment_id, barber_id, amount_cents, method) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', 5000, 'pix');
create table public.zz_foto as
  select (select count(*) from public.payments) pagamentos, (select sum(amount_cents) from public.payments) soma,
         (select count(*) from public.appointments) agendamentos, (select string_agg(name || commission_pct, ',' order by name) from public.barbers) barbeiros;
select * from public.zz_foto;
