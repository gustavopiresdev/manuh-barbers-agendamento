-- =====================================================================
-- Equipe autônoma: limite, ciclo de vida, permissões, horários, perfil e segurança.
-- Rodar num Postgres DESCARTÁVEL: node tests/db/postgres/run.cjs tests/db/equipe.sql
-- A criação do colaborador é feita como o servidor (service_role), como na Edge Function.
-- =====================================================================
create temp table resultado (teste text, at timestamptz default clock_timestamp());
grant all on resultado to anon, authenticated, service_role;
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
-- próximo dia (a partir de amanhã+1) com o dia da semana pedido
create function pg_temp.proximo(p_dow int) returns date language sql as $$
  select d::date from generate_series(current_date + 2, current_date + 9, interval '1 day') d where extract(dow from d) = p_dow limit 1
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- ---------- base: loja aberta todo dia 09–19, dono Emanuel (também atende), serviços ----------
update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
insert into auth.users (id, email, last_sign_in_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'emanuel@teste.com', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'leo@teste.com', null),
  ('00000000-0000-0000-0000-0000000000b2', 'rafa@teste.com', null),
  ('00000000-0000-0000-0000-0000000000b3', 'bia@teste.com', null),
  ('00000000-0000-0000-0000-0000000000b4', 'caio@teste.com', null),
  ('00000000-0000-0000-0000-0000000000c1', 'intruso@teste.com', now());
insert into public.barbers (id, name, active) values ('10000000-0000-0000-0000-0000000000a1', 'Emanuel', true);
insert into public.services (id, name, price_cents, duration_min, active, sort) values
  ('20000000-0000-0000-0000-000000000001', 'Corte', 4000, 30, true, 0),
  ('20000000-0000-0000-0000-000000000002', 'Barba', 3000, 30, true, 1);
insert into public.staff (user_id, role, barber_id, display_name) values ('00000000-0000-0000-0000-0000000000a1', 'dono', '10000000-0000-0000-0000-0000000000a1', 'Emanuel');
insert into public.customers (id, name, phone) values ('30000000-0000-0000-0000-000000000001', 'Cliente Teste', '5598999990001');

-- ======================================================================
-- 1. Cadastro pelo servidor: 1º e 2º passam; 3º é barrado
-- ======================================================================
begin;
set local role service_role;
do $$ declare r json; begin
  r := public.team_create_member('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'Leo Silva', 'Degradê',
        array['20000000-0000-0000-0000-000000000001']::uuid[],
        '[{"weekday":1,"starts":"09:00","ends":"12:00"},{"weekday":1,"starts":"13:00","ends":"19:00"},{"weekday":2,"starts":"09:00","ends":"19:00"}]'::jsonb,
        '{"perfil":true,"horarios":true,"ganhos":true}'::jsonb);
  perform pg_temp.confere(r->>'barber_id' is not null, '1º colaborador cadastrado (profissional + serviços + horários + acesso)');
  perform public.team_create_member('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 'Rafa Lima', '',
        array['20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002']::uuid[], '[]'::jsonb, null);
  perform pg_temp.confere((select count(*) from public.staff where role = 'barbeiro') = 2, '2º colaborador cadastrado');
  -- a agenda já tem 3 profissionais ativos (dono + Leo + Rafa), então o limite de profissionais barra antes
  perform pg_temp.espera_erro($q$select public.team_create_member('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b3', 'Bia', '', '{}', '[]', null)$q$,
    'LIMITE_PROFISSIONAIS', '3º colaborador é barrado no banco (limite de 3 profissionais)');
  perform pg_temp.confere(not exists (select 1 from public.barbers where name = 'Bia'), 'tentativa barrada não deixa profissional pela metade');
  perform pg_temp.espera_erro($q$select public.team_create_member('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b4', 'Caio', '', '{}', '[]', null)$q$,
    'SEM_PERMISSAO', 'servidor recusa pedido em nome de quem não é proprietário');
  perform pg_temp.espera_erro($q$select public.team_create_member('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'Leo de novo', '', '{}', '[]', null)$q$,
    'JA_NA_EQUIPE', 'mesmo login não é cadastrado duas vezes');
  perform pg_temp.espera_erro($q$select public.team_create_member('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b4', 'Caio', '', '{}', '[{"weekday":1,"starts":"12:00","ends":"09:00"}]', null)$q$,
    'HORARIO_INVALIDO', 'horário invertido é recusado no cadastro');
end $$;
commit;

-- ======================================================================
-- 2. DONO: visão da equipe, limite por outros caminhos, permissões
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ declare j json; begin
  j := public.owner_team_overview();
  perform pg_temp.confere((j->>'limite')::int = 2 and (j->>'usados')::int = 2, 'visão da equipe: 2 de 2 colaboradores');
  perform pg_temp.confere((select bool_and(m->>'status' = 'convite_pendente') from json_array_elements(j->'membros') m), 'quem ainda não entrou aparece como "convite pendente"');
  perform pg_temp.espera_erro($q$select public.team_check_invite('bia@teste.com')$q$, 'LIMITE_EQUIPE', 'verificação de convite avisa que não há vaga');
  perform pg_temp.espera_erro($q$select public.team_check_invite('leo@teste.com')$q$, 'JA_NA_EQUIPE', 'verificação de convite avisa e-mail já na equipe');
  perform pg_temp.espera_erro($q$select public.team_check_invite('não é email')$q$, 'EMAIL_INVALIDO', 'e-mail inválido é recusado');
  -- caminho antigo (vincular login existente) também respeita o limite
  perform pg_temp.espera_erro($q$select public.owner_set_staff('bia@teste.com', 'barbeiro', '10000000-0000-0000-0000-0000000000a1', 'Bia')$q$, 'LIMITE_EQUIPE', 'vincular um 3º barbeiro pelo caminho antigo também é barrado');
  perform public.owner_team_set_perms('00000000-0000-0000-0000-0000000000b2', null, false, false);
  perform pg_temp.confere((select not perm_horarios and not perm_ganhos and perm_perfil from public.staff where user_id = '00000000-0000-0000-0000-0000000000b2'), 'dono restringe horários e ganhos do Rafa');
end $$;
commit;

-- primeiro acesso do Leo (o Supabase Auth registra o login)
update auth.users set last_sign_in_at = now(), email_confirmed_at = now() where id = '00000000-0000-0000-0000-0000000000b1';

-- ======================================================================
-- 3. COLABORADOR Leo: perfil, horários, folgas, primeiros passos
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ declare j json; r json; v_barber uuid; v_leo uuid; begin
  v_leo := public.my_barber_id();
  j := public.staff_my_profile();
  perform pg_temp.confere(j->'barber'->>'name' = 'Leo Silva' and j->>'email' = 'leo@teste.com', 'Leo abre a própria área');
  perform pg_temp.confere((select (c->>'feito')::boolean from json_array_elements(j->'checklist') c where c->>'item' = 'horarios')
                          and not (select (c->>'feito')::boolean from json_array_elements(j->'checklist') c where c->>'item' = 'perfil'),
    'primeiros passos refletem o que já foi salvo (horários sim, perfil não)');
  perform public.staff_update_my_profile('Leo', 'Especialista em degradê', 'https://exemplo.com/leo.jpg');
  perform pg_temp.espera_erro($q$select public.staff_update_my_profile('Leo', '', 'javascript:alert(1)')$q$, 'FOTO_INVALIDA', 'foto precisa ser endereço https');
  perform pg_temp.espera_erro($q$select public.staff_update_my_profile('L', '', '')$q$, 'NOME_INVALIDO', 'nome curto demais é recusado');
  perform pg_temp.espera_erro(format('select public.staff_update_my_profile(%L, %L, %L)', 'Leo', repeat('x', 401), ''), 'TEXTO_LONGO', 'apresentação acima de 400 caracteres é recusada');
  perform public.staff_onboarding_mark('servicos');
  perform public.staff_onboarding_mark('agenda');
  perform pg_temp.espera_erro($q$select public.staff_onboarding_mark('perfil')$q$, 'DADOS', 'só itens de conferência podem ser marcados manualmente');
  -- horários: inválidos
  perform pg_temp.espera_erro(format('select public.staff_set_hours(%L, %L)', v_leo, '[{"weekday":1,"starts":"09:00","ends":"12:00"},{"weekday":1,"starts":"11:00","ends":"14:00"}]'), 'TURNOS_SOBREPOSTOS', 'turnos sobrepostos são recusados');
  perform pg_temp.espera_erro(format('select public.staff_set_hours(%L, %L)', v_leo, '[{"weekday":8,"starts":"09:00","ends":"12:00"}]'), 'HORARIO_INVALIDO', 'dia da semana inválido é recusado');
  perform pg_temp.espera_erro(format('select public.staff_set_hours(%L, %L)', v_leo, '[{"weekday":1,"starts":"9h","ends":"12:00"}]'), 'HORARIO_INVALIDO', 'horário em formato errado é recusado');
  perform pg_temp.espera_erro(format('select public.staff_set_hours(%L, %L)', v_leo, '[{"weekday":1,"starts":"09:00","ends":"10:00"},{"weekday":1,"starts":"10:00","ends":"11:00"},{"weekday":1,"starts":"11:00","ends":"12:00"},{"weekday":1,"starts":"12:00","ends":"13:00"}]'), 'MUITOS_TURNOS', 'mais de 3 turnos no dia é recusado');
  -- outro profissional
  select barber_id into v_barber from public.staff where user_id = '00000000-0000-0000-0000-0000000000b2';
  perform pg_temp.confere(v_barber is null, 'Leo não lê o cadastro de acesso do Rafa');
  perform pg_temp.espera_erro($q$select public.staff_set_hours('10000000-0000-0000-0000-0000000000a1', '[]')$q$, 'NAO_ENCONTRADO', 'Leo não altera horário de outro profissional pelo ID');
  perform pg_temp.espera_erro($q$select public.staff_add_block('10000000-0000-0000-0000-0000000000a1', 'folga', pg_temp.h(3, '09:00'), pg_temp.h(3, '19:00'), '')$q$, 'NAO_ENCONTRADO', 'Leo não cria folga para outro profissional');
  perform pg_temp.espera_erro($q$select public.staff_add_block(null, 'feriado', pg_temp.h(3, '09:00'), pg_temp.h(3, '19:00'), '')$q$, 'NAO_ENCONTRADO', 'Leo não cria bloqueio para a barbearia inteira');
  perform pg_temp.espera_erro($q$insert into public.barber_hours (barber_id, weekday, starts, ends) values ('10000000-0000-0000-0000-0000000000a1', 1, '09:00', '10:00')$q$, '42501', 'ninguém grava horários direto na tabela (só pela função)');
  -- administração
  perform pg_temp.espera_erro($q$select public.owner_team_overview()$q$, 'SEM_PERMISSAO', 'Leo não vê a administração da equipe');
  perform pg_temp.espera_erro($q$select public.owner_team_set_perms('00000000-0000-0000-0000-0000000000b1', true, true, true)$q$, 'SEM_PERMISSAO', 'Leo não muda as próprias permissões');
  perform pg_temp.espera_erro($q$select public.owner_team_disable('00000000-0000-0000-0000-0000000000b2', 'x')$q$, 'SEM_PERMISSAO', 'Leo não desativa colega');
  perform pg_temp.espera_erro($q$select public.owner_set_staff('leo@teste.com', 'dono', null, 'Leo')$q$, 'SEM_PERMISSAO', 'Leo não se promove a proprietário pela função');
  perform pg_temp.espera_erro($q$update public.staff set role = 'dono', perm_ganhos = true where user_id = auth.uid()$q$, '42501', 'Leo não se promove nem muda permissões direto na tabela');
  perform pg_temp.espera_erro($q$select public.team_check_invite('novo@teste.com')$q$, 'SEM_PERMISSAO', 'Leo não convida ninguém');
  perform pg_temp.espera_erro($q$select public.team_create_member('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b3', 'Bia', '', '{}', '[]', null)$q$, '42501', 'Leo não chama a função do servidor que cria colaborador');
  update public.barbers set name = 'Leo Supremo' where id = public.my_barber_id();
  perform pg_temp.confere((select name from public.barbers where id = public.my_barber_id()) = 'Leo Silva', 'Leo não muda o próprio nome público direto na tabela (0 linhas)');
end $$;
commit;

-- conflitos: agendamento futuro do Leo numa terça às 15h
insert into public.appointments (id, customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source)
select '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', s.barber_id, '20000000-0000-0000-0000-000000000001',
       (pg_temp.proximo(2)::timestamp + time '15:00') at time zone 'America/Sao_Paulo', (pg_temp.proximo(2)::timestamp + time '15:30') at time zone 'America/Sao_Paulo',
       'confirmado', 4000, 30, 'equipe'
from public.staff s where s.user_id = '00000000-0000-0000-0000-0000000000b1';

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ declare r json; v_leo uuid := public.my_barber_id(); n int; begin
  -- tirar a terça da semana: o agendamento das 15h ficaria fora
  r := public.staff_set_hours(v_leo, '[{"weekday":1,"starts":"09:00","ends":"19:00"}]'::jsonb);
  perform pg_temp.confere(not (r->>'salvo')::boolean and json_array_length(r->'conflitos') = 1, 'mudança que tira um atendimento do expediente pede confirmação');
  perform pg_temp.confere((select count(*) from public.barber_hours where barber_id = v_leo and weekday = 2) = 1, 'sem confirmação, nada foi alterado');
  r := public.staff_set_hours(v_leo, '[{"weekday":1,"starts":"09:00","ends":"19:00"}]'::jsonb, true);
  perform pg_temp.confere((r->>'salvo')::boolean, 'com confirmação, os horários são salvos');
  perform pg_temp.confere(exists (select 1 from public.appointments where id = '40000000-0000-0000-0000-000000000001' and status = 'confirmado'),
    'o agendamento existente NÃO é apagado nem cancelado');
  -- folga com agendamento no período
  r := public.staff_add_block(v_leo, 'folga', (pg_temp.proximo(2)::timestamp + time '09:00') at time zone 'America/Sao_Paulo', (pg_temp.proximo(2)::timestamp + time '19:00') at time zone 'America/Sao_Paulo', 'consulta');
  perform pg_temp.confere(not (r->>'salvo')::boolean and json_array_length(r->'conflitos') = 1, 'folga sobre um atendimento avisa antes de salvar');
  r := public.staff_add_block(v_leo, 'folga', pg_temp.h(20, '09:00'), pg_temp.h(20, '19:00'), 'folga');
  perform pg_temp.confere((r->>'salvo')::boolean, 'folga sem conflito é salva');
  perform public.staff_remove_block((r->>'id')::uuid);
  perform pg_temp.confere(not exists (select 1 from public.time_blocks where id = (r->>'id')::uuid), 'Leo remove a própria folga');
  perform pg_temp.espera_erro($q$select public.staff_add_block(public.my_barber_id(), 'folga', pg_temp.h(3, '19:00'), pg_temp.h(3, '09:00'), '')$q$, 'DATA_INVALIDA', 'folga com fim antes do início é recusada');
end $$;
commit;

-- ======================================================================
-- 4. Agenda pública respeita os dias configurados (correção da folga)
-- ======================================================================
do $$ declare v_leo uuid := (select barber_id from public.staff where user_id = '00000000-0000-0000-0000-0000000000b1'); begin
  perform pg_temp.confere((select count(*) from public.available_slots('20000000-0000-0000-0000-000000000001', pg_temp.proximo(1), v_leo)) > 0, 'Leo é reservável na segunda (dia configurado)');
  perform pg_temp.confere((select count(*) from public.available_slots('20000000-0000-0000-0000-000000000001', pg_temp.proximo(3), v_leo)) = 0, 'Leo NÃO é reservável na quarta (dia sem turno = folga)');
  perform pg_temp.confere((select count(*) from public.available_slots('20000000-0000-0000-0000-000000000001', pg_temp.proximo(0), v_leo)) = 0, 'Leo NÃO é reservável no domingo');
  perform pg_temp.confere((select count(*) from public.available_slots('20000000-0000-0000-0000-000000000002', pg_temp.proximo(1), v_leo)) = 0, 'Leo não é oferecido para serviço que não faz (barba)');
end $$;

-- ======================================================================
-- 5. RAFA com permissões restritas
-- ======================================================================
update auth.users set last_sign_in_at = now() where id = '00000000-0000-0000-0000-0000000000b2';
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
set local role authenticated;
do $$ begin
  perform pg_temp.espera_erro($q$select public.staff_set_hours(public.my_barber_id(), '[]')$q$, 'SEM_PERMISSAO', 'sem permissão de horários, Rafa não altera expediente');
  perform pg_temp.espera_erro($q$select public.staff_add_block(public.my_barber_id(), 'folga', pg_temp.h(5, '09:00'), pg_temp.h(5, '12:00'), '')$q$, 'SEM_PERMISSAO', 'sem permissão de horários, Rafa não cria folga pela função');
  perform pg_temp.espera_erro($q$insert into public.time_blocks (barber_id, kind, starts_at, ends_at) values (public.my_barber_id(), 'folga', pg_temp.h(5, '09:00'), pg_temp.h(5, '12:00'))$q$, '42501', 'sem permissão de horários, Rafa não cria folga direto na tabela');
  perform pg_temp.espera_erro($q$select public.commission_statement(current_date - 1, current_date)$q$, 'SEM_PERMISSAO', 'sem permissão de ganhos, Rafa não abre os ganhos');
  perform public.staff_update_my_profile('Rafa', 'Barba e bigode', '');
  perform pg_temp.confere((select bio from public.barbers where id = public.my_barber_id()) = 'Barba e bigode', 'com permissão de perfil, Rafa edita a apresentação');
  perform pg_temp.confere((select count(*) from public.appointments where barber_id <> public.my_barber_id()) = 0, 'Rafa não vê agenda de outros profissionais');
end $$;
commit;

-- ======================================================================
-- 6. Ciclo de vida: desativar (sessão aberta perde acesso), reativar, encerrar
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ begin
  perform public.owner_team_disable('00000000-0000-0000-0000-0000000000b1', 'férias');
  perform pg_temp.espera_erro($q$select public.owner_team_disable('00000000-0000-0000-0000-0000000000a1', 'x')$q$, 'NAO_REMOVA_A_SI', 'dono não desativa a si mesmo');
  perform pg_temp.confere(((public.owner_team_overview())->>'usados')::int = 2, 'conta desativada continua ocupando a vaga');
  perform pg_temp.espera_erro($q$select public.team_check_invite('bia@teste.com')$q$, 'LIMITE_EQUIPE', 'com desativado ocupando a vaga, não cabe novo convite');
end $$;
commit;

-- a mesma "sessão" (mesmo token) do Leo depois da desativação
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.confere(not public.is_staff(), 'desativado deixa de ser equipe na hora');
  perform pg_temp.confere((select count(*) from public.appointments) = 0, 'sessão antiga do desativado não lê agenda');
  perform pg_temp.confere((select count(*) from public.customers) = 0, 'sessão antiga do desativado não lê clientes');
  perform pg_temp.espera_erro($q$select public.staff_my_profile()$q$, 'SEM_PERMISSAO', 'sessão antiga do desativado não abre a área individual');
  perform pg_temp.espera_erro($q$select public.commission_statement(current_date - 1, current_date)$q$, 'SEM_PERMISSAO', 'sessão antiga do desativado não vê ganhos');
  perform pg_temp.espera_erro($q$select public.staff_create_appointment('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000a1', pg_temp.h(4, '10:00'), null, 'X', '98999990002')$q$, 'SEM_PERMISSAO', 'sessão antiga do desativado não agenda');
  perform pg_temp.confere((select disabled_at is not null from public.staff where user_id = auth.uid()), 'desativado ainda lê a própria situação (para a tela explicar)');
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ begin
  perform public.owner_team_enable('00000000-0000-0000-0000-0000000000b1');
  perform pg_temp.espera_erro($q$select public.owner_team_end('00000000-0000-0000-0000-0000000000b1', 'saiu da barbearia')$q$, 'TEM_AGENDAMENTOS_FUTUROS', 'encerrar com agendamento futuro é bloqueado (nada é transferido sozinho)');
  perform pg_temp.espera_erro($q$select public.owner_team_end('00000000-0000-0000-0000-0000000000b2', '')$q$, 'MOTIVO_OBRIGATORIO', 'encerrar exige motivo');
  perform public.owner_team_end('00000000-0000-0000-0000-0000000000b2', 'mudou de cidade');
  perform pg_temp.confere(((public.owner_team_overview())->>'usados')::int = 1, 'vínculo encerrado libera a vaga');
  perform pg_temp.confere((select not active from public.barbers b join public.staff s on s.barber_id = b.id where s.user_id = '00000000-0000-0000-0000-0000000000b2'), 'profissional encerrado sai do site');
  perform pg_temp.espera_erro($q$select public.owner_team_enable('00000000-0000-0000-0000-0000000000b2')$q$, 'NAO_ENCONTRADO', 'encerrado não volta por "reativar" (precisa de novo convite)');
  perform pg_temp.confere((public.team_check_invite('bia@teste.com')->>'vagas')::int = 1, 'com a vaga livre, o convite volta a ser possível');
end $$;
commit;
do $$ begin
  perform pg_temp.confere((select count(*) from public.audit_log where action in ('equipe_convite', 'equipe_desativado', 'equipe_reativado', 'equipe_encerrado', 'equipe_permissoes', 'horarios', 'perfil')) >= 7,
    'trilha de auditoria registra convites, permissões, desativação, reativação, encerramento, horários e perfil');
end $$;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.confere(public.is_staff() and json_array_length((public.staff_my_profile())->'proximos') = 1, 'reativado volta a acessar e vê o próprio agendamento');
end $$;
commit;

-- recontratação de quem foi encerrado: mesmo login volta como novo cadastro
begin;
set local role service_role;
do $$ begin
  perform public.team_create_member('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 'Rafa Lima', '', '{}', '[]', null);
  perform pg_temp.confere((select ended_at is null and disabled_at is null from public.staff where user_id = '00000000-0000-0000-0000-0000000000b2'), 'login encerrado pode ser convidado de novo');
  perform pg_temp.espera_erro($q$select public.team_create_member('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b3', 'Bia', '', '{}', '[]', null)$q$, 'LIMITE_PROFISSIONAIS', 'e o limite volta a valer (3 profissionais)');
end $$;
commit;

-- ======================================================================
-- 7. Usuário logado sem equipe e visitante
-- ======================================================================
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.espera_erro($q$select public.staff_my_profile()$q$, 'SEM_PERMISSAO', 'logado sem equipe não abre área individual');
  perform pg_temp.espera_erro($q$select public.owner_team_overview()$q$, 'SEM_PERMISSAO', 'logado sem equipe não vê a equipe');
  perform pg_temp.confere((select count(*) from public.staff) = 0, 'logado sem equipe não lê acessos');
end $$;
commit;
begin;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ begin
  perform pg_temp.espera_erro($q$select public.owner_team_overview()$q$, '42501', 'visitante não executa funções da equipe');
  perform pg_temp.espera_erro($q$select public.team_create_member(null, null, 'x', '', '{}', '[]', null)$q$, '42501', 'visitante não chama a função do servidor');
  perform pg_temp.espera_erro($q$select * from public.staff$q$, '42501', 'visitante não lê a tabela de acessos');
end $$;
commit;

select teste from resultado order by at;
