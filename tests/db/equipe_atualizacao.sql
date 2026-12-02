-- Depois de aplicar a equipe autônoma sobre um banco que já tinha dados (ver equipe_dados_antigos.sql).
create temp table resultado (teste text, at timestamptz default clock_timestamp());
grant all on resultado to authenticated;
create function pg_temp.confere(p_cond boolean, p_teste text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHA [%]', p_teste; end if;
  insert into resultado (teste) values ('ok  ' || p_teste);
end $$;
grant execute on function pg_temp.confere(boolean, text) to authenticated;
do $$ begin
  perform pg_temp.confere((select row(staff, turnos, barbeiros) from public.zz_foto) =
    (select row((select count(*) from public.staff), (select count(*) from public.barber_hours), (select count(*) from public.barbers))),
    'migração não apagou acessos, turnos nem profissionais');
  perform pg_temp.confere((select bool_and(perm_perfil and perm_horarios and perm_ganhos and disabled_at is null and ended_at is null) from public.staff),
    'acessos existentes continuam ativos e com todas as permissões');
  perform pg_temp.confere((select count(*) from public.available_slots(
      '20000000-0000-0000-0000-000000000001', (select d::date from generate_series(current_date + 2, current_date + 9, interval '1 day') d where extract(dow from d) = 3 limit 1),
      '10000000-0000-0000-0000-0000000000b1')) = 0,
    'turno só na segunda passa a significar folga nos outros dias (correção documentada)');
end $$;
-- um banco antigo com 3 barbeiros não quebra; só impede o 4º
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ declare j json; begin
  j := public.owner_team_overview();
  perform pg_temp.confere((j->>'usados')::int = 3 and (j->>'limite')::int = 2, 'equipe antiga acima do limite aparece como 3 de 2 (nada é cortado)');
  begin
    perform public.team_check_invite('novo@teste.com');
    raise exception 'FALHA [deveria barrar novo convite acima do limite]';
  exception when others then if sqlerrm <> 'LIMITE_EQUIPE' then raise; end if;
  end;
  perform pg_temp.confere(true, 'acima do limite, novos convites ficam bloqueados até liberar vaga');
end $$;
commit;
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b3', true);
set local role authenticated;
do $$ begin perform pg_temp.confere(public.is_staff(), 'barbeiro antigo continua entrando normalmente'); end $$;
commit;
drop table public.zz_foto;
select teste from resultado order by at;
