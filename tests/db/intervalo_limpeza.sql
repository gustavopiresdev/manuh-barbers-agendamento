-- =====================================================================
-- Intervalo de limpeza entre atendimentos (settings.buffer_min, padrão 15 min).
-- Rodar: node tests/db/postgres/run.cjs tests/db/intervalo_limpeza.sql
-- =====================================================================
create temp table resultado (teste text, at timestamptz default clock_timestamp());
create function pg_temp.confere(p_cond boolean, p_teste text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHA [%]', p_teste; end if;
  insert into resultado (teste) values ('ok  ' || p_teste);
end $$;

-- Cenário: Emanuel, corte de 30 min e atendimento de 45 min (08:00–08:45).
-- p_public=false e p_force=true isolam a regra de sobreposição (sem expediente / antecedência).
insert into public.barbers (id, name, active) values ('40000000-0000-0000-0000-000000000001', 'Emanuel', true);
insert into public.services (id, name, price_cents, duration_min, active) values
  ('50000000-0000-0000-0000-000000000001', 'Corte', 3500, 30, true),
  ('50000000-0000-0000-0000-000000000002', 'Barba longa', 4000, 45, true);
insert into public.barber_services values
  ('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001'),
  ('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002');
insert into public.customers (id, name, phone) values ('60000000-0000-0000-0000-000000000001', 'Cliente teste', '11999990001');

insert into public.appointments (customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source) values
  ('60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002',
   '2026-11-02 08:00:00-03', '2026-11-02 08:45:00-03', 'confirmado', 4000, 45, 'site'),
  ('60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
   '2026-11-02 10:00:00-03', '2026-11-02 10:30:00-03', 'confirmado', 3500, 30, 'site');

-- Padrão: buffer_min = 15
select pg_temp.confere((select buffer_min from public.settings limit 1) = 15, 'padrão de limpeza é 15 min');

-- 1. Começar exatamente quando o atendimento termina (08:45) é barrado: falta a limpeza
select pg_temp.confere(app_private.slot_problem('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
  '2026-11-02 08:45:00-03', null, false, true) = 'HORARIO_INDISPONIVEL', '08:45 é barrado pela limpeza de 15 min (fim às 08:45)');

-- 2. Começar às 08:55 (dentro da limpeza) também é barrado
select pg_temp.confere(app_private.slot_problem('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
  '2026-11-02 08:55:00-03', null, false, true) = 'HORARIO_INDISPONIVEL', '08:55 cai dentro da limpeza e é barrado');

-- 3. Começar às 09:00 (fim da limpeza) é permitido
select pg_temp.confere(app_private.slot_problem('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
  '2026-11-02 09:00:00-03', null, false, true) is null, '09:00 é permitido (fim da limpeza)');

-- 4. O atendimento novo também precisa de limpeza antes do próximo marcado (10:00):
--    corte às 09:20 termina 09:50, a limpeza vai até 10:05 e colide com o das 10:00
select pg_temp.confere(app_private.slot_problem('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
  '2026-11-02 09:20:00-03', null, false, true) = 'HORARIO_INDISPONIVEL', 'atendimento novo também respeita a limpeza do próximo (09:20 barrado)');

-- 5. Corte às 09:00 termina 09:30; limpeza até 09:45; o das 10:00 está livre
select pg_temp.confere(app_private.slot_problem('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
  '2026-11-02 09:00:00-03', null, false, true) is null, 'corte das 09:00 cabe antes do das 10:00 com limpeza');

-- 6. Ignorar o próprio agendamento (reagendamento): o das 08:00 não bloqueia a si mesmo
select pg_temp.confere(app_private.slot_problem('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002',
  '2026-11-02 08:00:00-03',
  (select id from public.appointments where starts_at = '2026-11-02 08:00:00-03' limit 1), false, true) is null,
  'reagendar sem bloquear o próprio horário');

-- 7. Configuração: limpeza 0 volta ao comportamento antigo (08:45 liberado)
update public.settings set buffer_min = 0 where true;
select pg_temp.confere(app_private.slot_problem('40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001',
  '2026-11-02 08:45:00-03', null, false, true) is null, 'com limpeza 0, 08:45 é permitido');
update public.settings set buffer_min = 15 where true;

-- 8. Limite da configuração: 61 é recusado pelo banco
do $$
begin
  begin
    update public.settings set buffer_min = 61 where true;
  exception when check_violation then
    insert into resultado (teste) values ('ok  limpeza acima de 60 min é recusada');
    return;
  end;
  raise exception 'FALHA: limpeza de 61 min foi aceita';
end $$;

insert into resultado (teste) values ('--- TODOS OS TESTES PASSARAM');
select teste from resultado order by at;
