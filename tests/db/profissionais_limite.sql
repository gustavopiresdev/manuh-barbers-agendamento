-- =====================================================================
-- Limite de 3 profissionais ATIVOS na agenda (proprietário + 2 barbeiros).
-- Rodar: node tests/db/postgres/run.cjs tests/db/profissionais_limite.sql
-- =====================================================================
create temp table resultado (teste text, at timestamptz default clock_timestamp());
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

-- 1. Até 3 ativos entram
insert into public.barbers (id, name, active) values
  ('30000000-0000-0000-0000-000000000001', 'Emanuel', true),
  ('30000000-0000-0000-0000-000000000002', 'Leo', true),
  ('30000000-0000-0000-0000-000000000003', 'Rafa', true);
select pg_temp.confere((select count(*) from public.barbers where active) = 3, '3 profissionais ativos cadastrados (dono + 2 barbeiros)');

-- 2. O 4º ativo é barrado, por INSERT e por reativação
select pg_temp.espera_erro($q$insert into public.barbers (id, name, active) values ('30000000-0000-0000-0000-000000000004', 'Caio', true)$q$,
  'LIMITE_PROFISSIONAIS', '4º profissional ativo é barrado');
select pg_temp.confere(not exists (select 1 from public.barbers where id = '30000000-0000-0000-0000-000000000004'), 'tentativa barrada não deixa linha');

-- 3. Cadastrar como inativo é permitido (fica fora da agenda)
insert into public.barbers (id, name, active) values ('30000000-0000-0000-0000-000000000005', 'Dani', false);
select pg_temp.confere((select count(*) from public.barbers where active) = 3, 'profissional inativo não ocupa vaga');

-- 4. Reativar um inativo com 3 ativos é barrado
select pg_temp.espera_erro($q$update public.barbers set active = true where id = '30000000-0000-0000-0000-000000000005'$q$,
  'LIMITE_PROFISSIONAIS', 'reativar com 3 ativos é barrado');

-- 5. Editar um ativo (nome, sem mudar 'active') continua permitido
update public.barbers set name = 'Leonardo' where id = '30000000-0000-0000-0000-000000000002';
select pg_temp.confere((select name from public.barbers where id = '30000000-0000-0000-0000-000000000002') = 'Leonardo', 'editar um ativo com 3 ativos é permitido');

-- 6. Desativar libera a vaga; a reativação passa a ser permitida
update public.barbers set active = false where id = '30000000-0000-0000-0000-000000000003';
update public.barbers set active = true where id = '30000000-0000-0000-0000-000000000005';
select pg_temp.confere((select count(*) from public.barbers where active) = 3, 'desativar um libera vaga para reativar outro');

-- 7. Encerrar (desativar) e recadastrar de novo na vaga
update public.barbers set active = false where id = '30000000-0000-0000-0000-000000000005';
insert into public.barbers (id, name, active) values ('30000000-0000-0000-0000-000000000006', 'Nova', true);
select pg_temp.confere((select count(*) from public.barbers where active) = 3, 'vaga liberada pode ser ocupada por novo profissional');

insert into resultado (teste) values ('--- TODOS OS TESTES PASSARAM');
select teste from resultado order by at;
