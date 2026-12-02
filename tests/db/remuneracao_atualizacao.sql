-- Depois de aplicar a remuneração sobre um banco que já tinha dados (ver remuneracao_dados_antigos.sql).
create temp table resultado (teste text, at timestamptz default clock_timestamp());
create function pg_temp.confere(p_cond boolean, p_teste text) returns void language plpgsql as $$
begin
  if not coalesce(p_cond, false) then raise exception 'FALHA [%]', p_teste; end if;
  insert into resultado (teste) values ('ok  ' || p_teste);
end $$;
do $$ begin
  perform pg_temp.confere((select row(pagamentos, soma, agendamentos, barbeiros) from public.zz_foto) =
    (select row((select count(*) from public.payments), (select sum(amount_cents) from public.payments), (select count(*) from public.appointments),
                (select string_agg(name || commission_pct, ',' order by name) from public.barbers))),
    'migração não alterou pagamentos, agendamentos nem o percentual antigo');
  perform pg_temp.confere((select count(*) from public.commission_rules) = 2, 'percentuais cadastrados (40% e 37,5%) viraram regras; 0% não vira regra');
  perform pg_temp.confere((select percent_bp from public.commission_rules where barber_id = '10000000-0000-0000-0000-0000000000b3') = 3750, 'Bia: 37,5% vira 3750 pontos-base, sem perder a casa decimal');
  perform pg_temp.confere((select bool_and(service_id is null and valid_from = date '2000-01-01' and kind = 'percentual') from public.commission_rules), 'regras migradas: gerais, percentuais, vigentes desde sempre');
  perform pg_temp.confere((select comissao_base from public.settings) is null, 'base de cálculo continua indefinida: a migração não decide pelo proprietário');
  perform pg_temp.confere((select count(*) from public.commission_entries) = 0 and (select count(*) from public.commission_payouts) = 0, 'nada é aprovado nem repassado automaticamente');
end $$;
drop table public.zz_foto;
select teste from resultado order by at;
