-- =====================================================================
-- Sem sinal: reserva nasce confirmada pelo site sem prazo de pagamento.
-- Rodar: node tests/db/postgres/run.cjs tests/db/sem_sinal.sql
-- =====================================================================
create temp table resultado (teste text, at timestamptz default clock_timestamp());
create function pg_temp.confere(p_cond boolean, p_teste text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHA [%]', p_teste; end if;
  insert into resultado (teste) values ('ok  ' || p_teste);
end $$;
create function pg_temp.h(p_dias int, p_hora text) returns timestamptz language sql as $$
  select ((current_date + p_dias)::timestamp + p_hora::time) at time zone 'America/Sao_Paulo'
$$;
update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
insert into public.barbers (id, name, active) values ('71000000-0000-0000-0000-00000000000a', 'Emanuel', true);
insert into public.services (id, name, price_cents, duration_min, active) values
  ('81000000-0000-0000-0000-000000000001', 'Corte', 4000, 30, true);
insert into public.barber_services (barber_id, service_id) values
  ('71000000-0000-0000-0000-00000000000a', '81000000-0000-0000-0000-000000000001');

select pg_temp.confere((select deposit_pct from public.settings limit 1) = 0, 'sinal vem desligado (0%)');
select pg_temp.confere(((public.quote_booking(array['81000000-0000-0000-0000-000000000001']::uuid[], '71000000-0000-0000-0000-00000000000a', null))->>'deposit_cents')::int = 0,
  'cotação não pede sinal');
create temp table r as select public.book_appointment_v2(array['81000000-0000-0000-0000-000000000001']::uuid[],
  pg_temp.h(3,'10:00'), 'Cliente', '11999990009', '71000000-0000-0000-0000-00000000000a', null, null, null) as j;
select pg_temp.confere((select j->>'error' from r) is null, 'reserva é aceita');
select pg_temp.confere((select (j->>'deposit_cents')::int from r) = 0 and (select j->>'payment_due_at' from r) is null,
  'reserva sem sinal e sem prazo de pagamento');
select pg_temp.confere((select deposit_paid from public.appointments where id = (select (j->>'id')::uuid from r)),
  'reserva não fica esperando pagamento');

insert into resultado (teste) values ('--- TODOS OS TESTES PASSARAM');
select teste from resultado order by at;
