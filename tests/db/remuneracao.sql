-- =====================================================================
-- Remuneração: cálculo, histórico imutável, repasses e segurança (RLS e funções reais).
-- Rodar num Postgres DESCARTÁVEL: node tests/db/postgres/run.cjs tests/db/remuneracao.sql
-- Perfis: dono, barbeiro Leo, barbeiro Rafa, usuário logado sem staff, visitante.
-- =====================================================================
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
create function pg_temp.h(p_dias int, p_hora text) returns timestamptz language sql as $$
  select ((current_date + p_dias)::timestamp + p_hora::time) at time zone 'America/Sao_Paulo'
$$;
-- extrato do período de teste
create function pg_temp.ext(p_barber uuid default null) returns json language sql as $$
  select public.commission_statement(current_date - 30, current_date + 30, p_barber)
$$;
create function pg_temp.linha(j json, p_appt uuid) returns json language sql as $$
  select x from json_array_elements(j->'linhas') x where (x->>'appointment_id')::uuid = p_appt
$$;
create function pg_temp.prof(j json, p_barber uuid) returns json language sql as $$
  select x from json_array_elements(j->'profissionais') x where (x->>'id')::uuid = p_barber
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ---------- dados sintéticos ----------
update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono@teste'), ('00000000-0000-0000-0000-0000000000b1', 'leo@teste'),
  ('00000000-0000-0000-0000-0000000000b2', 'rafa@teste'), ('00000000-0000-0000-0000-0000000000c1', 'intruso@teste');
insert into public.barbers (id, name, active) values
  ('10000000-0000-0000-0000-0000000000b1', 'Leo', true), ('10000000-0000-0000-0000-0000000000b2', 'Rafa', true);
insert into public.services (id, name, price_cents, duration_min, active) values
  ('20000000-0000-0000-0000-000000000001', 'Corte', 5000, 30, true),
  ('20000000-0000-0000-0000-000000000002', 'Barba', 3000, 20, true);
insert into public.barber_services values
  ('10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001'), ('10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001');
insert into public.staff (user_id, role, barber_id, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'dono', null, 'Dono'),
  ('00000000-0000-0000-0000-0000000000b1', 'barbeiro', '10000000-0000-0000-0000-0000000000b1', 'Leo'),
  ('00000000-0000-0000-0000-0000000000b2', 'barbeiro', '10000000-0000-0000-0000-0000000000b2', 'Rafa');
insert into public.customers (id, name, phone) values
  ('30000000-0000-0000-0000-000000000001', 'Cliente A', '5598999990001'), ('30000000-0000-0000-0000-000000000002', 'Cliente B', '5598999990002');
-- Leo: L1 corte pago (sinal + restante), L2 barba paga pela metade, L3 corte sem pagamento, L4 futuro, L5 cancelado
-- Rafa: R1 corte pago
insert into public.appointments (id, customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source) values
  ('40000000-0000-0000-0000-0000000000d1', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001', pg_temp.h(-10, '10:00'), pg_temp.h(-10, '10:30'), 'concluido', 5000, 30, 'equipe'),
  ('40000000-0000-0000-0000-0000000000d2', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000002', pg_temp.h(-9, '10:00'), pg_temp.h(-9, '10:20'), 'concluido', 3000, 20, 'equipe'),
  ('40000000-0000-0000-0000-0000000000d3', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001', pg_temp.h(-8, '10:00'), pg_temp.h(-8, '10:30'), 'concluido', 5000, 30, 'equipe'),
  ('40000000-0000-0000-0000-0000000000d4', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001', pg_temp.h(5, '10:00'), pg_temp.h(5, '10:30'), 'confirmado', 5000, 30, 'equipe'),
  ('40000000-0000-0000-0000-0000000000d5', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000001', pg_temp.h(-7, '10:00'), pg_temp.h(-7, '10:30'), 'cancelado', 5000, 30, 'equipe'),
  ('40000000-0000-0000-0000-0000000000e1', '30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-0000000000b2', '20000000-0000-0000-0000-000000000001', pg_temp.h(-10, '11:00'), pg_temp.h(-10, '11:30'), 'concluido', 5000, 30, 'equipe');
insert into public.payments (id, appointment_id, barber_id, amount_cents, method, note) values
  ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000b1', 2500, 'pix', 'sinal 50%'),
  ('50000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000b1', 2500, 'dinheiro', 'restante 50%'),
  ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-0000000000d2', '10000000-0000-0000-0000-0000000000b1', 1500, 'pix', 'metade'),
  ('50000000-0000-0000-0000-000000000004', '40000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-0000000000b2', 5000, 'pix', '');
create temp table caixa_antes as select count(*) n, sum(amount_cents) s from public.payments;
grant select on caixa_antes to authenticated;

-- ======================================================================
-- 1. DONO: sem regra e sem base, nada é aprovado
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ declare j json; begin
  j := pg_temp.ext();
  perform pg_temp.confere(j->>'base_mode' is null, 'base de cálculo começa indefinida (decisão do proprietário)');
  perform pg_temp.confere(pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'state' = 'sem_regra', 'sem regra: atendimento fica "sem regra", sem valor');
  perform pg_temp.confere(pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'amount_cents' is null, 'sem regra não inventa valor');
  -- regras: Leo 60% geral; Leo barba fixo R$ 10; Rafa 40% geral
  perform public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b1', null, 'percentual', 6000, null, current_date - 365, 'acordo inicial');
  perform public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b1', '20000000-0000-0000-0000-000000000002', 'fixo', null, 1000, current_date - 365, 'barba');
  perform public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b2', null, 'percentual', 4000, null, current_date - 365, '');
  j := pg_temp.ext();
  perform pg_temp.confere(pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'state' = 'indefinido', 'com regra mas sem base: "base indefinida", sem valor definitivo');
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d4')->>'amount_cents')::int = 3000
                          and pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d4')->>'state' = 'estimado', 'agendado futuro: estimado 60% de R$ 50,00 = R$ 30,00');
  perform pg_temp.confere(pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d5')->>'state' = 'nao_elegivel'
                          and (pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d5')->>'amount_cents')::int = 0, 'cancelado não gera remuneração');
  perform pg_temp.confere(exists (select 1 from json_array_elements(j->'alertas') a where a->>'tipo' = 'base_indefinida'), 'alerta de base indefinida');
  perform pg_temp.espera_erro($q$select public.owner_commission_approve(array['40000000-0000-0000-0000-0000000000d1'::uuid])$q$, 'BASE_INDEFINIDA', 'aprovar sem base definida é bloqueado');
  perform pg_temp.espera_erro($q$select public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b1', null, 'percentual', 10001, null, current_date, '')$q$, 'PERCENTUAL_INVALIDO', 'percentual acima de 100% recusado');
  perform pg_temp.espera_erro($q$select public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b1', null, 'fixo', null, -1, current_date, '')$q$, 'VALOR_INVALIDO', 'valor fixo negativo recusado');
  perform pg_temp.espera_erro($q$select public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b1', null, 'bonus', null, 1, current_date, '')$q$, 'DADOS', 'modalidade inexistente recusada');
end $$;
commit;

-- ======================================================================
-- 2. Base "valor recebido": pagamento parcial reduz a base; aprova L1 e L2
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
update public.settings set comissao_base = 'valor_recebido';
do $$ declare j json; r json; begin
  j := pg_temp.ext();
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'amount_cents')::int = 3000, 'L1: sinal 50% + restante 50% = base R$ 50,00 → R$ 30,00');
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d2')->>'amount_cents')::int = 1000, 'L2: regra de serviço (barba fixo R$ 10) vence a geral');
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d3')->>'amount_cents')::int = 0, 'L3: sem pagamento, base recebida 0 → R$ 0,00 calculado');
  perform pg_temp.confere(exists (select 1 from json_array_elements(j->'alertas') a where a->>'tipo' = 'pagamento_incompleto' and (a->>'n')::int = 2), 'alerta de 2 atendimentos com pagamento incompleto');
  r := public.owner_commission_approve(array['40000000-0000-0000-0000-0000000000d1', '40000000-0000-0000-0000-0000000000d2', '40000000-0000-0000-0000-0000000000d4', '40000000-0000-0000-0000-0000000000d5']::uuid[]);
  perform pg_temp.confere((r->>'aprovados')::int = 2, 'aprova L1 e L2');
  perform pg_temp.confere((select count(*) from json_array_elements(r->'ignorados') x where x->>'motivo' = 'NAO_CONCLUIDO') = 2, 'futuro e cancelado são ignorados (não concluídos)');
  r := public.owner_commission_approve(array['40000000-0000-0000-0000-0000000000d1']::uuid[]);
  perform pg_temp.confere((r->>'aprovados')::int = 0 and r->'ignorados'->0->>'motivo' = 'JA_APROVADO', 'aprovar de novo não duplica (JA_APROVADO)');
  perform pg_temp.confere((select count(*) from public.commission_entries where appointment_id = '40000000-0000-0000-0000-0000000000d1') = 1, 'uma única apuração para L1');
  perform pg_temp.confere((select base_mode = 'valor_recebido' and base_cents = 5000 and paid_cents = 5000 and percent_bp = 6000 and amount_cents = 3000
                           from public.commission_entries where appointment_id = '40000000-0000-0000-0000-0000000000d1'), 'apuração guarda base, modo, regra, percentual e resultado');
end $$;
commit;

-- ======================================================================
-- 3. Troca de base e de regra NÃO muda o que já foi aprovado
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
update public.settings set comissao_base = 'preco_servico';
do $$ declare j json; r json; begin
  j := pg_temp.ext();
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d3')->>'amount_cents')::int = 3000, 'base "valor do serviço": L3 sem pagamento → R$ 30,00');
  r := public.owner_commission_approve(array['40000000-0000-0000-0000-0000000000d3', '40000000-0000-0000-0000-0000000000e1']::uuid[]);
  perform pg_temp.confere((r->>'aprovados')::int = 2, 'aprova L3 (Leo) e R1 (Rafa)');
  -- nova versão da regra geral do Leo, mesma vigência: 50%
  perform public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b1', null, 'percentual', 5000, null, current_date - 365, 'renegociado');
  perform pg_temp.confere((select count(*) from public.commission_rules where barber_id = '10000000-0000-0000-0000-0000000000b1' and service_id is null) = 2
                          and (select count(*) from public.commission_rules where barber_id = '10000000-0000-0000-0000-0000000000b1' and service_id is null and revoked_at is null) = 1,
    'nova versão substitui a anterior; a antiga fica no histórico (revogada)');
  j := pg_temp.ext();
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'amount_cents')::int = 3000
                          and pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'state' = 'aprovado', 'L1 aprovado continua R$ 30,00 depois da mudança de regra');
  perform pg_temp.confere((select amount_cents from public.commission_entries where appointment_id = '40000000-0000-0000-0000-0000000000d3') = 3000, 'L3 aprovado continua R$ 30,00');
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d4')->>'amount_cents')::int = 2500, 'estimativa futura já usa a regra nova (50%)');
  -- regra nova com vigência a partir de hoje não alcança atendimentos passados
  perform public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b2', null, 'percentual', 7000, null, current_date, 'a partir de hoje');
  j := pg_temp.ext();
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000e1')->>'amount_cents')::int = 2000, 'regra com vigência futura não muda atendimento anterior (Rafa 40%)');
end $$;
commit;

-- ======================================================================
-- 4. Fato mudou depois da aprovação: divergência, estorno explícito e nova apuração
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
update public.settings set comissao_base = 'valor_recebido';
do $$ declare j json; v_e uuid; begin
  perform public.owner_void_payment('50000000-0000-0000-0000-000000000002', 'cliente contestou');
  j := pg_temp.ext();
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'divergente')::boolean, 'estorno do pagamento do cliente marca a apuração como divergente');
  perform pg_temp.confere((pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'amount_cents')::int = 3000, 'nada é recalculado em silêncio: continua R$ 30,00 até o estorno explícito');
  select id into v_e from public.commission_entries where appointment_id = '40000000-0000-0000-0000-0000000000d1' and kind = 'apuracao';
  perform pg_temp.espera_erro(format('select public.owner_commission_reverse(%L, %L)', v_e, ''), 'MOTIVO_OBRIGATORIO', 'estorno exige motivo');
  perform public.owner_commission_reverse(v_e, 'cliente estornou metade');
  perform pg_temp.espera_erro(format('select public.owner_commission_reverse(%L, %L)', v_e, 'de novo'), 'JA_ESTORNADO', 'mesma apuração não é estornada duas vezes');
  j := pg_temp.ext();
  perform pg_temp.confere(pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'state' = 'calculado'
                          and (pg_temp.linha(j, '40000000-0000-0000-0000-0000000000d1')->>'amount_cents')::int = 1250, 'depois do estorno: recalcula com a regra vigente (50% de R$ 25,00 = R$ 12,50)');
  perform public.owner_commission_approve(array['40000000-0000-0000-0000-0000000000d1']::uuid[]);
  perform pg_temp.confere((select count(*) from public.commission_entries where appointment_id = '40000000-0000-0000-0000-0000000000d1') = 3,
    'histórico de L1: apuração original, estorno e nova apuração');
  perform pg_temp.confere((pg_temp.prof(pg_temp.ext(), '10000000-0000-0000-0000-0000000000b1')->>'aprovado_total_cents')::int = 3000 + 1000 + 3000 - 3000 + 1250,
    'aprovado total do Leo = 30 + 10 + 30 − 30 + 12,50 = R$ 52,50');
end $$;
commit;

-- ======================================================================
-- 5. Repasses: parcial, repetição, saldo, concorrência lógica, cancelamento
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ declare j json; p1 uuid; p2 uuid; l json; begin
  p1 := public.owner_payout_create('10000000-0000-0000-0000-0000000000b1', 4000, current_date, current_date - 30, current_date, 'semana 1', 'pix', '', 'aaaaaaaa-0000-0000-0000-000000000001');
  p2 := public.owner_payout_create('10000000-0000-0000-0000-0000000000b1', 4000, current_date, current_date - 30, current_date, 'semana 1', 'pix', '', 'aaaaaaaa-0000-0000-0000-000000000001');
  perform pg_temp.confere(p1 = p2 and (select count(*) from public.commission_payouts) = 1, 'mesmo repasse enviado duas vezes (clique duplo) não duplica');
  perform pg_temp.espera_erro($q$select public.owner_payout_create('10000000-0000-0000-0000-0000000000b1', 100, current_date, null, null, '', 'pix', '', 'aaaaaaaa-0000-0000-0000-000000000001')$q$, 'CHAVE_REPETIDA', 'mesma chave com outro valor é recusada');
  j := pg_temp.ext();
  perform pg_temp.confere((pg_temp.prof(j, '10000000-0000-0000-0000-0000000000b1')->>'saldo_cents')::int = 1250, 'saldo do Leo depois de repasse parcial: 52,50 − 40,00 = R$ 12,50');
  perform pg_temp.espera_erro($q$select public.owner_payout_create('10000000-0000-0000-0000-0000000000b1', 1251, current_date, null, null, '', 'pix', '', gen_random_uuid())$q$, 'SALDO_INSUFICIENTE', 'repasse acima do saldo é recusado');
  perform pg_temp.espera_erro($q$select public.owner_payout_create('10000000-0000-0000-0000-0000000000b1', 100, current_date + 1, null, null, '', 'pix', '', gen_random_uuid())$q$, 'DATA_INVALIDA', 'repasse com data futura é recusado');
  perform pg_temp.espera_erro($q$select public.owner_payout_create('10000000-0000-0000-0000-0000000000b1', 0, current_date, null, null, '', 'pix', '', gen_random_uuid())$q$, 'VALOR_INVALIDO', 'repasse zero é recusado');
  -- FIFO: 40,00 cobre L2 (10) e L3 (30) aprovados antes; a apuração nova de L1 (12,50) fica pendente
  select x into l from json_array_elements(j->'lancamentos') x where x->>'appointment_id' = '40000000-0000-0000-0000-0000000000d3';
  perform pg_temp.confere(l->>'pay_state' = 'pago', 'lançamento de L3 aparece como pago');
  perform pg_temp.confere((select count(*) from json_array_elements(j->'lancamentos') x where x->>'pay_state' = 'pendente' and (x->>'amount_cents')::int = 1250) = 1, 'nova apuração de L1 aparece como pendente');
  perform pg_temp.confere((select count(*) from json_array_elements(j->'lancamentos') x where x->>'pay_state' in ('estornado', 'estorno')) = 2, 'apuração estornada e o estorno aparecem identificados');
  -- ajustes explícitos e idempotentes
  perform public.owner_commission_adjust('10000000-0000-0000-0000-0000000000b1', 500, 'bônus de domingo', 'bbbbbbbb-0000-0000-0000-000000000001');
  perform public.owner_commission_adjust('10000000-0000-0000-0000-0000000000b1', 500, 'bônus de domingo', 'bbbbbbbb-0000-0000-0000-000000000001');
  perform public.owner_commission_adjust('10000000-0000-0000-0000-0000000000b1', -200, 'vale descontado', 'bbbbbbbb-0000-0000-0000-000000000002');
  perform pg_temp.confere((pg_temp.prof(pg_temp.ext(), '10000000-0000-0000-0000-0000000000b1')->>'saldo_cents')::int = 1250 + 500 - 200, 'ajustes: +5,00 (uma vez só) − 2,00 → saldo R$ 15,50');
  perform pg_temp.espera_erro($q$select public.owner_commission_adjust('10000000-0000-0000-0000-0000000000b1', 300, '', gen_random_uuid())$q$, 'MOTIVO_OBRIGATORIO', 'ajuste exige motivo');
  -- cancelar o registro de repasse devolve o saldo
  perform public.owner_payout_void(p1, 'lançado no profissional errado');
  perform pg_temp.confere((pg_temp.prof(pg_temp.ext(), '10000000-0000-0000-0000-0000000000b1')->>'saldo_cents')::int = 5550, 'repasse cancelado volta para o saldo (R$ 55,50)');
  perform pg_temp.espera_erro(format('select public.owner_payout_void(%L, %L)', p1, 'de novo'), 'NAO_ENCONTRADO', 'repasse não é cancelado duas vezes');
  perform pg_temp.confere((select count(*) from public.payments) = (select n from caixa_antes)
                          and (select sum(amount_cents) from public.payments) = (select s from caixa_antes),
    'remuneração e repasses não criam entradas no caixa de clientes (payments)');
end $$;
commit;

-- ======================================================================
-- 6. Imutabilidade: nem quem administra o banco altera o histórico
-- ======================================================================
do $$ begin
  perform pg_temp.espera_erro($q$update public.commission_entries set amount_cents = 1 where kind = 'apuracao'$q$, 'REGISTRO_IMUTAVEL', 'lançamento do livro não é alterado');
  perform pg_temp.espera_erro($q$delete from public.commission_entries$q$, 'REGISTRO_IMUTAVEL', 'lançamento do livro não é apagado');
  perform pg_temp.espera_erro($q$update public.commission_rules set percent_bp = 9000 where kind = 'percentual'$q$, 'REGISTRO_IMUTAVEL', 'regra não é editada (só nova versão ou revogação)');
  perform pg_temp.espera_erro($q$delete from public.commission_rules$q$, 'REGISTRO_IMUTAVEL', 'regra não é apagada');
  perform pg_temp.espera_erro($q$update public.commission_payouts set amount_cents = 1$q$, 'REGISTRO_IMUTAVEL', 'repasse não é editado');
  perform pg_temp.espera_erro($q$delete from public.commission_payouts$q$, 'REGISTRO_IMUTAVEL', 'repasse não é apagado');
  perform pg_temp.espera_erro($q$update public.commission_payouts set voided_at = null where voided_at is not null$q$, 'REGISTRO_IMUTAVEL', 'cancelamento de repasse não é desfeito por fora');
  perform pg_temp.espera_erro($q$delete from public.appointments where id = '40000000-0000-0000-0000-0000000000d2'$q$, 'TEM_REMUNERACAO', 'atendimento com remuneração apurada não é apagado');
end $$;

-- ======================================================================
-- 7. BARBEIRO Leo: vê só o próprio; nada administrativo
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ declare j json; n int; begin
  j := pg_temp.ext('10000000-0000-0000-0000-0000000000b2');
  perform pg_temp.confere((select bool_and((x->>'barber_id')::uuid = '10000000-0000-0000-0000-0000000000b1') from json_array_elements(j->'linhas') x), 'extrato pedindo o Rafa devolve só atendimentos do Leo');
  perform pg_temp.confere(json_array_length(j->'profissionais') = 1 and j->'profissionais'->0->>'nome' = 'Leo', 'extrato do Leo tem só o Leo');
  perform pg_temp.confere((j->'profissionais'->0->>'saldo_cents')::int = 5550, 'Leo vê o próprio saldo (R$ 55,50)');
  perform pg_temp.confere((select bool_and((x->>'barber_id')::uuid = '10000000-0000-0000-0000-0000000000b1') from json_array_elements(j->'regras') x), 'Leo vê só as próprias regras');
  perform pg_temp.confere(json_array_length(j->'alertas') = 0, 'alertas administrativos não aparecem para o barbeiro');
  perform pg_temp.confere(not exists (select 1 from public.commission_rules where barber_id = '10000000-0000-0000-0000-0000000000b2'), 'Leo não lê regras do Rafa na tabela');
  perform pg_temp.confere(not exists (select 1 from public.commission_entries where barber_id = '10000000-0000-0000-0000-0000000000b2'), 'Leo não lê ganhos do Rafa');
  perform pg_temp.confere(exists (select 1 from public.commission_entries) and not exists (select 1 from public.commission_payouts where barber_id <> '10000000-0000-0000-0000-0000000000b1'), 'Leo lê só os próprios lançamentos e repasses');
  perform pg_temp.espera_erro($q$select commission_pct from public.barbers$q$, '42501', 'Leo não lê o percentual antigo dos colegas (barbers.commission_pct)');
  perform pg_temp.confere((select count(*) from public.barbers) = 2, 'Leo continua lendo nome e foto dos profissionais');
  perform pg_temp.espera_erro($q$select public.owner_commission_rule_save('10000000-0000-0000-0000-0000000000b1', null, 'percentual', 10000, null, current_date, 'me dei 100%')$q$, 'SEM_PERMISSAO', 'Leo não altera a própria regra');
  perform pg_temp.espera_erro($q$select public.owner_commission_rule_revoke((select id from public.commission_rules limit 1), 'tirar')$q$, 'SEM_PERMISSAO', 'Leo não revoga regra');
  perform pg_temp.espera_erro($q$select public.owner_commission_approve(array['40000000-0000-0000-0000-0000000000d1'::uuid])$q$, 'SEM_PERMISSAO', 'Leo não aprova a própria remuneração');
  perform pg_temp.espera_erro($q$select public.owner_commission_reverse((select id from public.commission_entries limit 1), 'tirar')$q$, 'SEM_PERMISSAO', 'Leo não estorna lançamento');
  perform pg_temp.espera_erro($q$select public.owner_commission_adjust('10000000-0000-0000-0000-0000000000b1', 100000, 'bônus', gen_random_uuid())$q$, 'SEM_PERMISSAO', 'Leo não lança ajuste para si');
  perform pg_temp.espera_erro($q$select public.owner_payout_create('10000000-0000-0000-0000-0000000000b1', 100, current_date, null, null, '', 'pix', '', gen_random_uuid())$q$, 'SEM_PERMISSAO', 'Leo não registra repasse');
  perform pg_temp.espera_erro($q$select public.owner_payout_void((select id from public.commission_payouts limit 1), 'tirar')$q$, 'SEM_PERMISSAO', 'Leo não cancela repasse');
  perform pg_temp.espera_erro($q$insert into public.commission_entries (barber_id, kind, amount_cents, reason) values ('10000000-0000-0000-0000-0000000000b1', 'ajuste', 99999, 'forjado')$q$, '42501', 'Leo não grava no livro direto');
  perform pg_temp.espera_erro($q$insert into public.commission_rules (barber_id, kind, percent_bp, valid_from) values ('10000000-0000-0000-0000-0000000000b1', 'percentual', 10000, current_date)$q$, '42501', 'Leo não grava regra direto');
  perform pg_temp.espera_erro($q$update public.commission_payouts set amount_cents = 1$q$, '42501', 'Leo não altera repasse direto');
  update public.settings set comissao_base = 'preco_servico';
  get diagnostics n = row_count;
  perform pg_temp.confere(n = 0, 'Leo não muda a base de cálculo');
end $$;
commit;
do $$ begin perform pg_temp.confere((select comissao_base from public.settings) = 'valor_recebido', 'base de cálculo continua a do dono'); end $$;

-- ======================================================================
-- 8. RAFA, usuário sem staff e visitante
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
set local role authenticated;
do $$ declare j json; begin
  j := pg_temp.ext();
  perform pg_temp.confere((j->'profissionais'->0->>'aprovado_total_cents')::int = 2000 and json_array_length(j->'profissionais') = 1, 'Rafa vê só a própria apuração (R$ 20,00)');
  perform pg_temp.confere(not exists (select 1 from json_array_elements(j->'linhas') x where (x->>'barber_id')::uuid <> '10000000-0000-0000-0000-0000000000b2'), 'Rafa não vê atendimentos do Leo');
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.espera_erro($q$select public.commission_statement(current_date - 1, current_date)$q$, 'SEM_PERMISSAO', 'usuário sem staff não abre extrato');
  perform pg_temp.confere((select count(*) from public.commission_entries) + (select count(*) from public.commission_rules) + (select count(*) from public.commission_payouts) = 0, 'usuário sem staff não lê regras, livro nem repasses');
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ begin
  perform pg_temp.espera_erro($q$select public.commission_statement(current_date - 1, current_date)$q$, '42501', 'visitante não executa o extrato');
  perform pg_temp.espera_erro($q$select count(*) from public.commission_rules$q$, '42501', 'visitante não lê regras');
  perform pg_temp.espera_erro($q$select commission_pct from public.barbers$q$, '42501', 'visitante não lê percentuais (brecha anterior fechada)');
  perform pg_temp.confere((select count(*) from public.barbers) = 2, 'site público continua listando os profissionais');
end $$;
commit;

-- ======================================================================
-- 9. Período inválido e extrato do dono sem filtro
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.espera_erro($q$select public.commission_statement(current_date, current_date - 1)$q$, 'PERIODO_INVALIDO', 'período invertido é recusado');
  perform pg_temp.espera_erro($q$select public.commission_statement(current_date - 400, current_date)$q$, 'PERIODO_INVALIDO', 'período acima de 1 ano é recusado');
  perform pg_temp.confere(json_array_length(pg_temp.ext()->'profissionais') = 2, 'dono vê os dois profissionais');
  perform pg_temp.confere((select count(*) from public.audit_log where action in ('regra_remuneracao', 'remuneracao_aprovada', 'remuneracao_estornada', 'repasse', 'repasse_cancelado', 'remuneracao_ajuste')) >= 10,
    'trilha de auditoria registra regras, aprovações, estornos, ajustes e repasses');
end $$;
commit;

select teste from resultado order by at;
