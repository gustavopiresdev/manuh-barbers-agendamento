-- Limite de profissionais na agenda: no máximo 3 ATIVOS (o proprietário + 2 barbeiros).
-- Vale para qualquer caminho que ative um profissional (cadastro pela equipe, tela de profissionais,
-- reativação). Encerrar/desativar um profissional libera a vaga.
-- Não altera dados existentes: se já houver mais de 3 ativos, nada é apagado; só não entra um 4º.

create function app_private.barber_limit() returns int language sql immutable as $$ select 3 $$;

create function app_private.barbers_limit_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.active and (tg_op = 'INSERT' or old.active is distinct from true) then
    perform pg_advisory_xact_lock(hashtext('manuh_barbers_limit'));
    if (select count(*) from public.barbers b where b.active and b.id <> new.id) >= app_private.barber_limit() then
      perform app_private.err('LIMITE_PROFISSIONAIS',
        'A agenda já tem 3 profissionais (o proprietário + 2 barbeiros). Para cadastrar outro, desative ou encerre um deles.');
    end if;
  end if;
  return new;
end $$;

create trigger t_barbers_limite
  before insert or update of active on public.barbers
  for each row execute function app_private.barbers_limit_check();
