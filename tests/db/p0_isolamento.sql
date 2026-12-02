-- =====================================================================
-- P0: testes de segurança do banco (RLS e funções reais, sem mocks).
-- Rodar num Postgres DESCARTÁVEL: node tests/db/postgres/run.cjs tests/db/p0_isolamento.sql
-- Perfis: dono, barbeiro A (Leo), barbeiro B (Rafa), usuário logado sem staff, visitante (anon).
-- Qualquer falha interrompe com "FALHA [...]".
-- =====================================================================

-- ---------- utilitários de teste (só nesta sessão) ----------
create temp table resultado (teste text, at timestamptz default clock_timestamp());
grant all on resultado to anon, authenticated;
create function pg_temp.confere(p_cond boolean, p_teste text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHA [%]', p_teste; end if;
  insert into resultado (teste) values ('ok  ' || p_teste);
end $$;
create function pg_temp.espera_erro(p_sql text, p_codigo text, p_teste text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm = p_codigo or sqlstate = p_codigo then
      insert into resultado (teste) values ('ok  ' || p_teste || '  [bloqueado: ' || sqlerrm || ']');
      return;
    end if;
    raise exception 'FALHA [%]: esperava %, veio "%" (%)', p_teste, p_codigo, sqlerrm, sqlstate;
  end;
  raise exception 'FALHA [%]: esperava o erro %, mas a operação passou', p_teste, p_codigo;
end $$;
-- horário local da barbearia daqui a N dias
create function pg_temp.h(p_dias int, p_hora text) returns timestamptz language sql as $$
  select ((current_date + p_dias)::timestamp + p_hora::time) at time zone 'America/Sao_Paulo'
$$;
grant execute on function pg_temp.confere(boolean, text), pg_temp.espera_erro(text, text, text), pg_temp.h(int, text) to anon, authenticated;

-- ---------- dados sintéticos (como administrador do banco descartável) ----------
update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono@teste'),
  ('00000000-0000-0000-0000-0000000000b1', 'leo@teste'),
  ('00000000-0000-0000-0000-0000000000b2', 'rafa@teste'),
  ('00000000-0000-0000-0000-0000000000c1', 'intruso@teste');
insert into public.barbers (id, name, active) values
  ('10000000-0000-0000-0000-0000000000b1', 'Leo', true),
  ('10000000-0000-0000-0000-0000000000b2', 'Rafa', true);
insert into public.services (id, name, price_cents, duration_min, active) values
  ('20000000-0000-0000-0000-000000000001', 'Corte', 4000, 30, true);
insert into public.barber_services values
  ('10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001');
insert into public.staff (user_id, role, barber_id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono', null, 'Dono'),
  ('00000000-0000-0000-0000-0000000000b1', 'barbeiro', '10000000-0000-0000-0000-0000000000b1', 'Leo'),
  ('00000000-0000-0000-0000-0000000000b2', 'barbeiro', '10000000-0000-0000-0000-0000000000b2', 'Rafa');
-- clientes: só do Leo, só do Rafa, dos dois, e um sem atendimento cadastrado pelo Rafa
insert into public.customers (id, name, phone, created_by_barber, created_at) values
  ('30000000-0000-0000-0000-0000000000c1', 'Cliente do Leo', '5598999990001', null, now() - interval '60 days'),
  ('30000000-0000-0000-0000-0000000000c2', 'Cliente só do Rafa', '5598999990002', null, now() - interval '60 days'),
  ('30000000-0000-0000-0000-0000000000c3', 'Cliente dos dois', '5598999990003', null, now() - interval '60 days'),
  ('30000000-0000-0000-0000-0000000000c4', 'Novo do Rafa', '5598999990004', '10000000-0000-0000-0000-0000000000b2', now() - interval '60 days');
insert into public.appointments (id, customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source) values
  -- passados
  ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001', pg_temp.h(-2, '10:00'), pg_temp.h(-2, '10:30'), 'concluido', 4000, 30, 'equipe'),
  ('40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001', pg_temp.h(-2, '10:00'), pg_temp.h(-2, '10:30'), 'concluido', 4000, 30, 'equipe'),
  ('40000000-0000-0000-0000-000000000003', '30000000-0000-0000-0000-0000000000c3', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001', pg_temp.h(-3, '10:00'), pg_temp.h(-3, '10:30'), 'concluido', 4000, 30, 'equipe'),
  ('40000000-0000-0000-0000-000000000004', '30000000-0000-0000-0000-0000000000c3', '10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001', pg_temp.h(-4, '10:00'), pg_temp.h(-4, '10:30'), 'concluido', 4000, 30, 'equipe'),
  -- futuros (daqui a 3 dias)
  ('40000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001', pg_temp.h(3, '10:00'), pg_temp.h(3, '10:30'), 'confirmado', 4000, 30, 'equipe'),
  ('40000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001', pg_temp.h(3, '10:00'), pg_temp.h(3, '10:30'), 'confirmado', 4000, 30, 'equipe'),
  ('40000000-0000-0000-0000-000000000012', '30000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001', pg_temp.h(3, '15:00'), pg_temp.h(3, '15:30'), 'confirmado', 4000, 30, 'equipe');
insert into public.plans (id, name, price_cents) values ('60000000-0000-0000-0000-000000000001', 'Clube teste', 9900);

-- ======================================================================
-- DONO
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.confere((select count(*) from public.customers) = 4, 'dono vê todos os 4 clientes');
  update public.customers set notes = 'nota do dono' where id = '30000000-0000-0000-0000-0000000000c2';
  perform pg_temp.confere(found, 'dono edita cliente de qualquer barbeiro');
  perform public.owner_subscribe('30000000-0000-0000-0000-0000000000c2', '60000000-0000-0000-0000-000000000001', '');
  perform pg_temp.confere((select count(*) from public.subscriptions) = 1, 'dono vê a assinatura do cliente do Rafa');
  -- sinal de R$ 10 no horário futuro do Rafa (...011)
  perform public.owner_record_payment('40000000-0000-0000-0000-000000000011', 1000, 'pix', 'sinal');
  perform pg_temp.confere((public.dashboard_stats(current_date - 7, current_date + 7, null)->>'clientes_total')::int = 4,
    'painel do dono: total global de clientes (4)');
  perform pg_temp.confere((public.dashboard_stats(current_date - 7, current_date + 7, '10000000-0000-0000-0000-0000000000b1')->>'clientes_total')::int = 4,
    'painel do dono filtrado por barbeiro continua com o total global (semântica anterior)');
end $$;
commit;

-- ======================================================================
-- BARBEIRO A (Leo)
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ declare v_id uuid; n int; j json; begin
  -- leitura
  perform pg_temp.confere((select array_agg(name order by name) from public.customers) = array['Cliente do Leo', 'Cliente dos dois'],
    'Leo vê só os próprios clientes (do Leo + compartilhado)');
  perform pg_temp.confere(not exists (select 1 from public.customers where id = '30000000-0000-0000-0000-0000000000c2'),
    'Leo não lê cliente exclusivo do Rafa pelo ID');
  perform pg_temp.confere(not exists (select 1 from public.customers where phone = '5598999990004'),
    'Leo não acha pelo telefone o cliente cadastrado pelo Rafa');
  perform pg_temp.confere(not exists (select 1 from public.appointments a join public.customers c on c.id = a.customer_id where c.id = '30000000-0000-0000-0000-0000000000c2'),
    'Leo não chega ao cliente do Rafa por junção com agendamentos');
  -- edição
  update public.customers set notes = 'invadido' where id = '30000000-0000-0000-0000-0000000000c2';
  get diagnostics n = row_count;
  perform pg_temp.confere(n = 0, 'Leo não edita cliente exclusivo do Rafa (0 linhas)');
  update public.customers set notes = 'nota do Leo' where id = '30000000-0000-0000-0000-0000000000c3';
  get diagnostics n = row_count;
  perform pg_temp.confere(n = 1, 'Leo edita cliente compartilhado');
  -- campos de vínculo e de controle não são editáveis
  perform pg_temp.espera_erro($q$update public.customers set created_by_barber = '10000000-0000-0000-0000-0000000000b2' where id = '30000000-0000-0000-0000-0000000000c1'$q$, '42501', 'Leo não troca o vínculo created_by_barber');
  perform pg_temp.espera_erro($q$update public.customers set anonymized_at = now() where id = '30000000-0000-0000-0000-0000000000c1'$q$, '42501', 'Leo não anonimiza por fora da função do dono');
  perform pg_temp.espera_erro($q$update public.customers set id = gen_random_uuid() where id = '30000000-0000-0000-0000-0000000000c1'$q$, '42501', 'Leo não altera o ID do cliente');
  perform pg_temp.espera_erro($q$insert into public.customers (name, created_by_barber) values ('Forjado', '10000000-0000-0000-0000-0000000000b2')$q$, '42501', 'Leo não cadastra cliente em nome do Rafa');
  -- cadastro próprio continua visível
  insert into public.customers (name, phone, notes) values ('Novo do Leo', '5598999990005', '') returning id into v_id;
  perform pg_temp.confere(v_id is not null, 'Leo cadastra cliente novo (insert ... returning)');
  perform pg_temp.confere(exists (select 1 from public.customers where id = v_id and created_by_barber = '10000000-0000-0000-0000-0000000000b1'),
    'cliente novo do Leo continua visível e fica vinculado a ele pelo banco');
  -- funções do banco (SECURITY DEFINER) respeitam o mesmo escopo
  perform pg_temp.espera_erro($q$select public.staff_create_appointment('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', pg_temp.h(3, '16:00'), '30000000-0000-0000-0000-0000000000c2')$q$,
    'CLIENTE_INVALIDO', 'Leo não se associa ao cliente do Rafa passando o ID no agendamento');
  perform pg_temp.espera_erro($q$select public.staff_create_appointment('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', pg_temp.h(3, '16:00'), '30000000-0000-0000-0000-0000000000c4')$q$,
    'CLIENTE_INVALIDO', 'Leo não se associa ao cliente sem atendimento cadastrado pelo Rafa');
  perform pg_temp.espera_erro($q$select public.staff_create_appointment('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', pg_temp.h(3, '16:00'), gen_random_uuid())$q$,
    'CLIENTE_INVALIDO', 'ID inexistente dá a mesma resposta (não revela se o cliente existe)');
  perform pg_temp.espera_erro($q$select public.staff_loyalty('30000000-0000-0000-0000-0000000000c2')$q$, 'CLIENTE_INVALIDO', 'Leo não consulta fidelidade do cliente do Rafa');
  perform pg_temp.espera_erro($q$select public.staff_loyalty_redeem('30000000-0000-0000-0000-0000000000c2', 'x')$q$, 'CLIENTE_INVALIDO', 'Leo não resgata fidelidade do cliente do Rafa');
  j := public.staff_loyalty('30000000-0000-0000-0000-0000000000c1');
  perform pg_temp.confere((j->>'selos')::int = 1, 'Leo consulta fidelidade do próprio cliente');
  perform pg_temp.confere((select count(*) from public.subscriptions) = 0, 'Leo não vê a assinatura do cliente do Rafa');
  -- agendamento com cliente novo (nome + telefone) cria e mantém visível
  v_id := public.staff_create_appointment('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', pg_temp.h(3, '16:00'), null, 'Walk-in do Leo', '98999990006');
  perform pg_temp.confere(exists (select 1 from public.customers where phone = '5598999990006'), 'cliente criado no agendamento continua visível para o Leo');
  -- painel: total de clientes no escopo, igual ao que a RLS mostra
  n := (select count(*) from public.customers where anonymized_at is null);
  j := public.dashboard_stats(current_date - 7, current_date + 7, '10000000-0000-0000-0000-0000000000b2');
  perform pg_temp.confere((j->>'clientes_total')::int = 4 and n = 4,
    'painel do Leo: 4 clientes no escopo (Leo, compartilhado, 2 novos), igual à RLS');
  perform pg_temp.confere((j->>'clientes_novos')::int = 2, 'painel do Leo: clientes novos só do escopo (2)');
  perform pg_temp.confere((select string_agg(x->>'nome', ',') from json_array_elements(j->'por_barbeiro') x) = 'Leo',
    'painel do Leo ignora o barbeiro pedido pelo navegador');
  perform pg_temp.confere(j->'financeiro' is null or json_typeof(j->'financeiro') = 'null', 'painel do Leo continua sem financeiro');
  -- agendamentos do Rafa continuam fora de alcance
  perform pg_temp.espera_erro($q$select public.staff_reschedule('40000000-0000-0000-0000-000000000012', pg_temp.h(3, '17:00'))$q$, 'NAO_ENCONTRADO', 'Leo não reagenda horário do Rafa');
  perform pg_temp.espera_erro($q$select public.staff_reschedule('40000000-0000-0000-0000-000000000010', pg_temp.h(3, '11:00'), '10000000-0000-0000-0000-0000000000b2')$q$, 'SEM_PERMISSAO', 'Leo não empurra horário próprio para o Rafa');
  perform pg_temp.espera_erro($q$update public.appointments set barber_id = '10000000-0000-0000-0000-0000000000b1' where id = '40000000-0000-0000-0000-000000000011'$q$, '42501', 'Leo não altera agendamento direto na tabela');
  -- reagendamento normal dentro do próprio escopo
  perform public.staff_reschedule('40000000-0000-0000-0000-000000000010', pg_temp.h(3, '11:00'));
  perform pg_temp.confere((select starts_at from public.appointments where id = '40000000-0000-0000-0000-000000000010') = pg_temp.h(3, '11:00'),
    'Leo reagenda o próprio horário sem pagamento');
  -- regras de conflito continuam valendo
  perform pg_temp.espera_erro($q$select public.staff_reschedule('40000000-0000-0000-0000-000000000010', pg_temp.h(3, '16:15'))$q$, 'HORARIO_INDISPONIVEL', 'conflito de horário continua bloqueado');
end $$;
commit;

-- ======================================================================
-- BARBEIRO B (Rafa) — o espelho
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
set local role authenticated;
do $$ declare n int; begin
  perform pg_temp.confere((select array_agg(name order by name) from public.customers) = array['Cliente dos dois', 'Cliente só do Rafa', 'Novo do Rafa'],
    'Rafa vê só os próprios clientes (só dele + compartilhado + cadastrado por ele)');
  perform pg_temp.confere(not exists (select 1 from public.customers where id in ('30000000-0000-0000-0000-0000000000c1')),
    'Rafa não lê cliente exclusivo do Leo');
  perform pg_temp.confere(not exists (select 1 from public.customers where name in ('Novo do Leo', 'Walk-in do Leo')),
    'Rafa não vê os clientes novos do Leo');
  update public.customers set notes = 'invadido' where id = '30000000-0000-0000-0000-0000000000c1';
  get diagnostics n = row_count;
  perform pg_temp.confere(n = 0, 'Rafa não edita cliente exclusivo do Leo');
  perform pg_temp.confere((select count(*) from public.subscriptions) = 1, 'Rafa vê a assinatura do próprio cliente');
  perform pg_temp.confere((public.dashboard_stats(current_date - 7, current_date + 7, null)->>'clientes_total')::int = 3, 'painel do Rafa: 3 clientes');
end $$;
commit;

-- ======================================================================
-- USUÁRIO LOGADO SEM STAFF e VISITANTE
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
set local role authenticated;
do $$ declare n int; begin
  perform pg_temp.confere((select count(*) from public.customers) = 0, 'usuário sem staff não lê clientes');
  update public.customers set notes = 'x';
  get diagnostics n = row_count;
  perform pg_temp.confere(n = 0, 'usuário sem staff não edita clientes');
  perform pg_temp.espera_erro($q$insert into public.customers (name) values ('Intruso')$q$, '42501', 'usuário sem staff não cadastra cliente');
  perform pg_temp.espera_erro($q$select public.dashboard_stats(current_date, current_date)$q$, 'SEM_PERMISSAO', 'usuário sem staff não abre o painel');
  perform pg_temp.espera_erro($q$select public.staff_loyalty('30000000-0000-0000-0000-0000000000c1')$q$, 'SEM_PERMISSAO', 'usuário sem staff não usa a fidelidade');
  perform pg_temp.espera_erro($q$select public.staff_reschedule('40000000-0000-0000-0000-000000000011', pg_temp.h(3, '12:00'), '10000000-0000-0000-0000-0000000000b1')$q$, 'SEM_PERMISSAO', 'usuário sem staff não reagenda');
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ begin
  perform pg_temp.espera_erro($q$select count(*) from public.customers$q$, '42501', 'visitante não lê a tabela de clientes');
  perform pg_temp.espera_erro($q$select public.staff_loyalty('30000000-0000-0000-0000-0000000000c1')$q$, '42501', 'visitante não executa função da equipe');
end $$;
commit;

-- ======================================================================
-- TROCA DE BARBEIRO COM PAGAMENTO (dono, que pode mexer em qualquer agenda)
-- ======================================================================
create temp table antes as
  select a.id, a.barber_id, a.starts_at, a.status, p.id as pay_id, p.barber_id as pay_barber, p.amount_cents, p.voided_at
  from public.appointments a join public.payments p on p.appointment_id = a.id
  where a.id = '40000000-0000-0000-0000-000000000011';
grant select on antes to authenticated;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.espera_erro($q$select public.staff_reschedule('40000000-0000-0000-0000-000000000011', pg_temp.h(3, '12:00'), '10000000-0000-0000-0000-0000000000b1')$q$,
    'TEM_PAGAMENTO_TROCA_BARBEIRO', 'dono não troca de barbeiro horário com sinal pago');
  perform pg_temp.confere((select row(a.barber_id, a.starts_at, a.status) from public.appointments a where a.id = '40000000-0000-0000-0000-000000000011')
                          = (select row(barber_id, starts_at, status) from antes),
    'bloqueio não alterou o agendamento');
  perform pg_temp.confere((select row(p.barber_id, p.amount_cents, p.voided_at) from public.payments p where p.appointment_id = '40000000-0000-0000-0000-000000000011')
                          = (select row(pay_barber, amount_cents, voided_at) from antes),
    'bloqueio não alterou o pagamento');
  -- mesmo barbeiro, outro horário: permitido
  perform public.staff_reschedule('40000000-0000-0000-0000-000000000011', pg_temp.h(3, '12:00'));
  perform pg_temp.confere((select starts_at from public.appointments where id = '40000000-0000-0000-0000-000000000011') = pg_temp.h(3, '12:00'),
    'horário com pagamento pode mudar de hora mantendo o barbeiro');
  -- sem pagamento: troca de barbeiro permitida ao dono
  perform public.staff_reschedule('40000000-0000-0000-0000-000000000012', pg_temp.h(3, '15:00'), '10000000-0000-0000-0000-0000000000b1');
  perform pg_temp.confere((select barber_id from public.appointments where id = '40000000-0000-0000-0000-000000000012') = '10000000-0000-0000-0000-0000000000b1',
    'dono troca de barbeiro horário sem pagamento');
  -- estornado: o histórico fica no barbeiro antigo e a troca volta a ser permitida
  perform public.owner_void_payment((select pay_id from antes), 'cliente trocou de profissional');
  perform public.staff_reschedule('40000000-0000-0000-0000-000000000011', pg_temp.h(3, '12:00'), '10000000-0000-0000-0000-0000000000b1');
  perform pg_temp.confere((select barber_id from public.appointments where id = '40000000-0000-0000-0000-000000000011') = '10000000-0000-0000-0000-0000000000b1',
    'depois do estorno a troca de barbeiro é permitida');
  perform pg_temp.confere((select p.barber_id = '10000000-0000-0000-0000-0000000000b2' and p.voided_at is not null and p.amount_cents = 1000
                           from public.payments p where p.id = (select pay_id from antes)),
    'pagamento estornado continua intacto no barbeiro antigo (histórico preservado)');
  -- um pagamento novo nasce no barbeiro atual
  perform public.owner_record_payment('40000000-0000-0000-0000-000000000011', 4000, 'pix', 'pagamento');
  perform pg_temp.confere(not exists (select 1 from public.payments p join public.appointments a on a.id = p.appointment_id
                                      where p.voided_at is null and p.barber_id is distinct from a.barber_id),
    'nenhum pagamento ativo diverge do barbeiro do agendamento');
  perform pg_temp.espera_erro($q$insert into public.payments (appointment_id, barber_id, amount_cents, method) values ('40000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-0000000000b1', 1, 'pix')$q$,
    '42501', 'nem o dono grava pagamento direto na tabela (só pela função)');
end $$;
commit;

-- a trava de pagamento vale até para quem tem acesso total ao banco
do $$ begin
  perform pg_temp.espera_erro($q$insert into public.payments (appointment_id, barber_id, amount_cents, method) values ('40000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-0000000000b2', 1, 'pix')$q$,
    'PAGAMENTO_BARBEIRO_DIVERGENTE', 'pagamento com barbeiro diferente do agendamento é recusado no banco');
end $$;

-- ======================================================================
-- SITE PÚBLICO: reserva e reagendamento pelo link continuam; troca com pagamento é barrada
-- ======================================================================
create temp table reserva (token text);
grant all on reserva to anon, authenticated;
begin;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ declare j json; begin
  j := public.book_appointment('20000000-0000-0000-0000-000000000001', pg_temp.h(4, '10:00'), 'Cliente do Site', '98999990007', '10000000-0000-0000-0000-0000000000b2');
  perform pg_temp.confere(j->>'token' is not null, 'reserva pelo site continua funcionando (' || coalesce(j->>'error', 'ok') || ')');
  insert into reserva values (j->>'token');
  j := public.reschedule_booking((select token from reserva), pg_temp.h(4, '11:00'), null);
  perform pg_temp.confere(j->>'error' is null, 'cliente reagenda pelo link sem pagamento');
end $$;
commit;
do $$ begin
  perform pg_temp.confere((select created_by_barber is null from public.customers where phone = '5598999990007'),
    'cliente do site nasce sem vínculo de cadastro (o vínculo vem do agendamento)');
end $$;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ begin
  perform public.owner_record_payment((select a.id from public.appointments a join public.customers c on c.id = a.customer_id where c.phone = '5598999990007'), 1500, 'pix', 'sinal');
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ begin
  perform pg_temp.espera_erro($q$select public.reschedule_booking((select token from reserva), pg_temp.h(4, '11:00'), '10000000-0000-0000-0000-0000000000b1')$q$,
    'TEM_PAGAMENTO_TROCA_BARBEIRO', 'cliente não troca de barbeiro pelo link depois do sinal');
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
set local role authenticated;
do $$ begin
  perform pg_temp.confere(exists (select 1 from public.customers where phone = '5598999990007'), 'Rafa vê o cliente que reservou com ele pelo site');
end $$;
commit;
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.confere(not exists (select 1 from public.customers where phone = '5598999990007'), 'Leo não vê o cliente do site que é do Rafa');
end $$;
commit;

-- ======================================================================
-- Cliente compartilhado legítimo: telefone já existente é reaproveitado, sem duplicar
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ declare antes_n int; begin
  select count(*) into antes_n from resultado; -- só para usar a variável
  perform public.staff_create_appointment('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', pg_temp.h(3, '17:00'), null, 'Nome digitado', '98999990002');
  perform pg_temp.confere((select name from public.customers where phone = '5598999990002') = 'Cliente só do Rafa',
    'atendimento do Leo a um cliente que já existe reaproveita o cadastro (sem duplicar nem sobrescrever)');
end $$;
commit;
do $$ begin
  perform pg_temp.confere((select count(*) from public.customers where phone = '5598999990002') = 1, 'não há cliente duplicado');
  perform pg_temp.confere((select notes from public.customers where id = '30000000-0000-0000-0000-0000000000c2') = 'nota do dono',
    'cliente do Rafa nunca foi alterado por outro barbeiro');
end $$;

select teste from resultado order by at;
