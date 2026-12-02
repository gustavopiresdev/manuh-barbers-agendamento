-- Depois de aplicar o P0 sobre um banco que JÁ tinha dados (ver p0_dados_antigos.sql).
create temp table resultado (teste text, at timestamptz default clock_timestamp());
grant all on resultado to authenticated;
create function pg_temp.confere(p_cond boolean, p_teste text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHA [%]', p_teste; end if;
  insert into resultado (teste) values ('ok  ' || p_teste);
end $$;
grant execute on function pg_temp.confere(boolean, text) to authenticated;

do $$ begin
  perform pg_temp.confere((select bool_and(f.n = x.n and f.h = x.h) from public.zz_teste_foto f join (
      select 'customers' t, count(*) n, md5(string_agg(id::text || name || coalesce(phone, '') || notes, ',' order by id)) h from public.customers
      union all select 'appointments', count(*), md5(string_agg(id::text || barber_id::text || starts_at::text || status::text, ',' order by id)) from public.appointments
      union all select 'payments', count(*), md5(string_agg(id::text || coalesce(barber_id::text, '') || amount_cents::text || coalesce(voided_at::text, ''), ',' order by id)) from public.payments
    ) x using (t)), 'migração não alterou nem apagou clientes, agendamentos ou pagamentos');
  perform pg_temp.confere((select bool_and(created_by_barber is null) from public.customers), 'clientes antigos ficam sem vínculo de cadastro (vínculo pelos agendamentos)');
  perform pg_temp.confere((select count(*) from public.payments p join public.appointments a on a.id = p.appointment_id
                           where p.voided_at is null and p.barber_id is distinct from a.barber_id) = 1,
    'divergência antiga continua registrada como estava (nada é movido automaticamente)');
end $$;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.confere((select array_agg(name order by name) from public.customers) = array['Antigo do Leo', 'Antigo do Rafa'],
    'Leo vê o cliente antigo dele e o que passou para ele no reagendamento');
  perform pg_temp.confere(not exists (select 1 from public.customers where name = 'Antigo sem atendimento'), 'cliente antigo sem atendimento fica só com o dono');
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', true);
set local role authenticated;
do $$ begin
  perform pg_temp.confere((select count(*) from public.customers) = 0, 'Rafa não vê mais clientes que não têm agendamento com ele');
end $$;
commit;

begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
set local role authenticated;
do $$ begin
  perform pg_temp.confere((select count(*) from public.customers) = 3, 'dono continua vendo todos os clientes antigos');
  -- devolver o horário ao barbeiro que recebeu o sinal corrige a divergência antiga
  perform public.staff_reschedule('40000000-0000-0000-0000-000000000002',
    ((current_date + 3)::timestamp + time '10:00') at time zone 'America/Sao_Paulo', '10000000-0000-0000-0000-0000000000b2');
  perform pg_temp.confere((select count(*) from public.payments p join public.appointments a on a.id = p.appointment_id
                           where p.voided_at is null and p.barber_id is distinct from a.barber_id) = 0,
    'dono corrige a divergência antiga devolvendo o horário ao barbeiro do sinal');
  begin
    perform public.staff_reschedule('40000000-0000-0000-0000-000000000002',
      ((current_date + 3)::timestamp + time '10:00') at time zone 'America/Sao_Paulo', '10000000-0000-0000-0000-0000000000b1');
    raise exception 'FALHA [nova troca de barbeiro deveria ser bloqueada]';
  exception when others then
    if sqlerrm <> 'TEM_PAGAMENTO_TROCA_BARBEIRO' then raise; end if;
  end;
  perform pg_temp.confere(true, 'a partir daí, horário com sinal não troca mais de barbeiro');
end $$;
commit;

drop table public.zz_teste_foto;
select teste from resultado order by at;
