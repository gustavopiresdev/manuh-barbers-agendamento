-- =====================================================================
-- Combinar serviços, preço por profissional, cupom, sinal e limpeza.
-- Rodar: node tests/db/postgres/run.cjs tests/db/combinar_servicos.sql
-- =====================================================================
create temp table resultado (teste text, at timestamptz default clock_timestamp());
create function pg_temp.confere(p_cond boolean, p_teste text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHA [%]', p_teste; end if;
  insert into resultado (teste) values ('ok  ' || p_teste);
end $$;
-- horário local da barbearia daqui a N dias
create function pg_temp.h(p_dias int, p_hora text) returns timestamptz language sql as $$
  select ((current_date + p_dias)::timestamp + p_hora::time) at time zone 'America/Sao_Paulo'
$$;

update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
-- o sinal vem desligado (0%) desde 20261026; aqui ele é religado para testar a regra
update public.settings set deposit_pct = 50 where true;

insert into public.barbers (id, name, active) values
  ('70000000-0000-0000-0000-00000000000a', 'Emanuel', true),
  ('70000000-0000-0000-0000-00000000000b', 'Leo', true);
insert into public.services (id, name, price_cents, duration_min, active) values
  ('80000000-0000-0000-0000-000000000001', 'Corte', 3500, 30, true),
  ('80000000-0000-0000-0000-000000000002', 'Sobrancelha', 1000, 15, true),
  ('80000000-0000-0000-0000-000000000003', 'Botox', 6000, 40, true);
-- Emanuel faz tudo, com preço de dono (Corte mais caro); Leo não faz Botox
insert into public.barber_services (barber_id, service_id, price_cents) values
  ('70000000-0000-0000-0000-00000000000a', '80000000-0000-0000-0000-000000000001', 4000),
  ('70000000-0000-0000-0000-00000000000a', '80000000-0000-0000-0000-000000000002', null),
  ('70000000-0000-0000-0000-00000000000a', '80000000-0000-0000-0000-000000000003', null),
  ('70000000-0000-0000-0000-00000000000b', '80000000-0000-0000-0000-000000000001', null),
  ('70000000-0000-0000-0000-00000000000b', '80000000-0000-0000-0000-000000000002', null);
insert into public.coupons (code, kind, value, max_uses, uses) values
  ('INSTA10', 'percent', 10, null, 0),
  ('UMAVEZ', 'amount', 500, 1, 1),
  ('VENCIDO', 'amount', 500, null, 0);
update public.coupons set valid_until = now() - interval '1 day' where code = 'VENCIDO';

-- 1. Cotação: preço do profissional, soma e sinal padrão de 50%
select pg_temp.confere((select (public.quote_booking(array['80000000-0000-0000-0000-000000000001','80000000-0000-0000-0000-000000000002']::uuid[], '70000000-0000-0000-0000-00000000000a', null))->>'subtotal_cents')::int = 5000,
  'Emanuel: Corte (preço de dono R$ 40) + Sobrancelha = R$ 50');
select pg_temp.confere((select (public.quote_booking(array['80000000-0000-0000-0000-000000000001','80000000-0000-0000-0000-000000000002']::uuid[], '70000000-0000-0000-0000-00000000000b', null))->>'subtotal_cents')::int = 4500,
  'Leo: sem preço próprio usa o padrão do serviço (R$ 35 + R$ 10)');
select pg_temp.confere((select (public.quote_booking(array['80000000-0000-0000-0000-000000000001','80000000-0000-0000-0000-000000000002']::uuid[], '70000000-0000-0000-0000-00000000000a', 'insta10'))->>'total_cents')::int = 4500,
  'cupom INSTA10 (10%) é aceito sem diferença de maiúsculas');
select pg_temp.confere((select (public.quote_booking(array['80000000-0000-0000-0000-000000000001','80000000-0000-0000-0000-000000000002']::uuid[], '70000000-0000-0000-0000-00000000000a', 'INSTA10'))->>'deposit_cents')::int = 2250,
  'sinal de 50% sobre o total com desconto (R$ 22,50)');
select pg_temp.confere((public.quote_booking(array['80000000-0000-0000-0000-000000000001']::uuid[], null, 'NAOEXISTE'))->>'error' = 'CUPOM_INVALIDO',
  'cupom inexistente é recusado');
select pg_temp.confere((public.quote_booking(array['80000000-0000-0000-0000-000000000001']::uuid[], null, 'VENCIDO'))->>'error' = 'CUPOM_EXPIRADO',
  'cupom vencido é recusado');
select pg_temp.confere((public.quote_booking(array['80000000-0000-0000-0000-000000000001']::uuid[], null, 'UMAVEZ'))->>'error' = 'CUPOM_ESGOTADO',
  'cupom que já atingiu o limite é recusado');

-- 2. Regras de serviço e profissional
select pg_temp.confere(app_private.slot_problem_v2('70000000-0000-0000-0000-00000000000b', array['80000000-0000-0000-0000-000000000001','80000000-0000-0000-0000-000000000003']::uuid[], pg_temp.h(3,'10:00')) = 'BARBEIRO_NAO_FAZ_SERVICO',
  'Leo não faz Botox: combinação recusada');
select pg_temp.confere(app_private.slot_problem_v2('70000000-0000-0000-0000-00000000000a', array['80000000-0000-0000-0000-000000000001','80000000-0000-0000-0000-000000000001']::uuid[], pg_temp.h(3,'10:00')) = 'SERVICO_INDISPONIVEL',
  'o mesmo serviço repetido na lista é recusado');

-- 3. Reserva com dois serviços, preço de dono e cupom
create temp table reserva as
  select public.book_appointment_v2(array['80000000-0000-0000-0000-000000000001','80000000-0000-0000-0000-000000000002']::uuid[],
    pg_temp.h(3,'10:00'), 'Cliente Um', '11999990001', '70000000-0000-0000-0000-00000000000a', null, null, 'INSTA10') as r;
select pg_temp.confere((select r->>'error' from reserva) is null, 'reserva com dois serviços é aceita');
select pg_temp.confere((select (r->>'price_cents')::int from reserva) = 4500 and (select (r->>'discount_cents')::int from reserva) = 500,
  'reserva guarda total com desconto (R$ 45) e o desconto (R$ 5)');
select pg_temp.confere((select (r->>'deposit_cents')::int from reserva) = 2250, 'reserva pede sinal de R$ 22,50');
select pg_temp.confere((select a.duration_min from public.appointments a where a.id = (select (r->>'id')::uuid from reserva)) = 45,
  'duração da reserva é a soma dos serviços (45 min)');
select pg_temp.confere((select count(*) from public.appointment_items where appointment_id = (select (r->>'id')::uuid from reserva)) = 2,
  'cada serviço fica como item da reserva');
select pg_temp.confere((select r->>'service' from reserva) = 'Corte + Sobrancelha', 'nome da reserva lista os dois serviços');
select pg_temp.confere((select uses from public.coupons where code = 'INSTA10') = 1, 'cupom conta o uso');

-- 4. Limpeza de 15 min vale para a reserva combinada: termina às 10:45, livre às 11:00
select pg_temp.confere(app_private.slot_problem_v2('70000000-0000-0000-0000-00000000000a', array['80000000-0000-0000-0000-000000000002']::uuid[], pg_temp.h(3,'10:45')) = 'HORARIO_INDISPONIVEL',
  '10:45 bloqueado: ainda é a limpeza da reserva combinada');
select pg_temp.confere(app_private.slot_problem_v2('70000000-0000-0000-0000-00000000000a', array['80000000-0000-0000-0000-000000000002']::uuid[], pg_temp.h(3,'11:00')) is null,
  '11:00 livre: depois dos 15 min');

-- 5. Sinal não pago segura o horário só até o prazo
select pg_temp.confere((select (r->>'payment_due_at') is not null from reserva), 'reserva com sinal tem prazo de pagamento');
update public.appointments set payment_due_at = now() - interval '1 minute' where id = (select (r->>'id')::uuid from reserva);
select pg_temp.confere(app_private.slot_problem_v2('70000000-0000-0000-0000-00000000000a', array['80000000-0000-0000-0000-000000000002']::uuid[], pg_temp.h(3,'10:00')) is null,
  'sinal vencido libera o horário para a checagem');
create temp table reserva2 as
  select public.book_appointment_v2(array['80000000-0000-0000-0000-000000000002']::uuid[],
    pg_temp.h(3,'10:00'), 'Cliente Dois', '11999990002', '70000000-0000-0000-0000-00000000000a', null, null, null) as r;
select pg_temp.confere((select r->>'error' from reserva2) is null, 'nova reserva no horário liberado é aceita');
select pg_temp.confere((select status::text from public.appointments where id = (select (r->>'id')::uuid from reserva)) = 'cancelado',
  'a reserva vencida foi cancelada automaticamente');

-- 6. Sinal pago continua segurando o horário mesmo depois do prazo
update public.appointments set deposit_paid = true, payment_due_at = null where id = (select (r->>'id')::uuid from reserva2);
update public.appointments set payment_due_at = now() - interval '1 minute' where id = (select (r->>'id')::uuid from reserva2);
select pg_temp.confere(app_private.slot_problem_v2('70000000-0000-0000-0000-00000000000a', array['80000000-0000-0000-0000-000000000002']::uuid[], pg_temp.h(3,'10:00')) = 'HORARIO_INDISPONIVEL',
  'sinal pago continua bloqueando o horário');

-- 7. Consulta e remarcação mantêm os dois serviços
create temp table reserva3 as
  select public.book_appointment_v2(array['80000000-0000-0000-0000-000000000001','80000000-0000-0000-0000-000000000002']::uuid[],
    pg_temp.h(4,'13:00'), 'Cliente Tres', '11999990003', '70000000-0000-0000-0000-00000000000a', null, null, null) as r;
select pg_temp.confere((select json_array_length((public.get_booking((select r->>'token' from reserva3)))->'services')) = 2,
  'consulta da reserva lista os dois serviços');
select pg_temp.confere((select (public.reschedule_booking((select r->>'token' from reserva3), pg_temp.h(4,'15:00'), null)->>'ends_at')::timestamptz) = pg_temp.h(4,'15:45'),
  'remarcar mantém a duração combinada (45 min)');

-- 8. Função de um serviço continua funcionando e cria um item
create temp table reserva4 as
  select public.book_appointment('80000000-0000-0000-0000-000000000001', pg_temp.h(5,'10:00'), 'Cliente Quatro', '11999990004', '70000000-0000-0000-0000-00000000000b') as r;
select pg_temp.confere((select r->>'error' from reserva4) is null, 'função antiga de um serviço ainda reserva');
select pg_temp.confere((select count(*) from public.appointment_items where appointment_id = (select (r->>'id')::uuid from reserva4)) = 1,
  'reserva antiga grava um item');

-- 9. Sinal zerado: reserva não exige pagamento
update public.settings set deposit_pct = 0 where true;
select pg_temp.confere((public.book_appointment_v2(array['80000000-0000-0000-0000-000000000002']::uuid[],
  pg_temp.h(6,'10:00'), 'Cliente Cinco', '11999990005', '70000000-0000-0000-0000-00000000000a', null, null, null))->>'deposit_cents' = '0',
  'com sinal 0%, a reserva não pede pagamento');
update public.settings set deposit_pct = 50 where true;

insert into resultado (teste) values ('--- TODOS OS TESTES PASSARAM');
select teste from resultado order by at;
