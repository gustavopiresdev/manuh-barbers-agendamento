-- ===== preparação (como administrador do banco) =====
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'dono@teste'),
  ('00000000-0000-0000-0000-000000000002', 'barbeiro@teste');
insert into public.barbers (id, name, active, commission_pct) values ('10000000-0000-0000-0000-000000000001', 'Emanuel', true, 40);
insert into public.services (id, name, price_cents, duration_min, active) values ('20000000-0000-0000-0000-000000000001', 'Corte teste', 3500, 30, true);
insert into public.barber_services values ('10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001');
insert into public.staff (user_id, role, barber_id, display_name) values
  ('00000000-0000-0000-0000-000000000001', 'dono', null, 'Dono'),
  ('00000000-0000-0000-0000-000000000002', 'barbeiro', '10000000-0000-0000-0000-000000000001', 'Barb');
insert into public.customers (id, name, phone) values
  ('30000000-0000-0000-0000-000000000001', 'Cliente Fiel', '5598999990001'),
  ('30000000-0000-0000-0000-000000000002', 'Cliente Sumido', '5598999990002');
-- 10 cortes concluídos do cliente fiel (o último há 3 dias)
insert into public.appointments (customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source)
select '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
       date_trunc('day', now()) - make_interval(days => 3 + i * 7) + interval '13 hours',
       date_trunc('day', now()) - make_interval(days => 3 + i * 7) + interval '13 hours 30 minutes', 'concluido', 3500, 30, 'equipe'
from generate_series(0, 9) i;
-- cliente sumido: último corte há 40 dias
insert into public.appointments (customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source)
values ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
        date_trunc('day', now()) - interval '40 days' + interval '15 hours', date_trunc('day', now()) - interval '40 days' + interval '15 hours 30 minutes',
        'concluido', 3500, 30, 'equipe');

insert into public.products (id, name, price_cents, cost_cents, min_qty) values ('50000000-0000-0000-0000-000000000001', 'Pomada teste', 4000, 1800, 2);

-- ===== como DONO =====
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
set local role authenticated;

do $$ declare j json; begin
  j := public.staff_loyalty('30000000-0000-0000-0000-000000000001');
  if (j->>'selos')::int <> 10 then raise exception 'esperava 10 selos, veio %', j; end if;
  if (j->>'pode_resgatar')::boolean then raise exception 'fidelidade desativada não deveria permitir resgate'; end if;
end $$;
update public.settings set fidelidade_ativa = true, retorno_ativo = true, notif_whatsapp_retorno = true, retorno_dias = 21;
do $$ declare j json; begin
  perform public.staff_loyalty_redeem('30000000-0000-0000-0000-000000000001', 'teste');
  j := public.staff_loyalty('30000000-0000-0000-0000-000000000001');
  if (j->>'selos')::int <> 0 then raise exception 'após resgate esperava 0 selos, veio %', j; end if;
  begin perform public.staff_loyalty_redeem('30000000-0000-0000-0000-000000000001');
        raise exception 'resgate duplo deveria falhar';
  exception when others then if sqlerrm <> 'SELOS_INSUFICIENTES' then raise; end if; end;
end $$;

do $$ declare j json; begin
  j := public.owner_return_list(21);
  if json_array_length(j) <> 1 or j->0->>'nome' <> 'Cliente Sumido' then raise exception 'lista de retorno errada: %', j; end if;
  if (j->0->>'dias')::int < 39 then raise exception 'dias errado: %', j; end if;
end $$;

insert into public.plans (id, name, price_cents, cuts_per_month, perks) values
  ('40000000-0000-0000-0000-000000000001', 'Clube teste', 9900, null, array['Cortes ilimitados']);
do $$ declare v uuid; v_pay uuid; d1 date; d2 date; begin
  v := public.owner_subscribe('30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '');
  begin perform public.owner_subscribe('30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '');
        raise exception 'assinatura dupla deveria falhar';
  exception when others then if sqlerrm <> 'JA_ASSINANTE' then raise; end if; end;
  select next_due_on into d1 from public.subscriptions where id = v;
  v_pay := public.owner_subscription_charge(v, 'pix');
  select next_due_on into d2 from public.subscriptions where id = v;
  if d2 <> (d1 + interval '1 month')::date then raise exception 'vencimento não avançou: % -> %', d1, d2; end if;
  if (select amount_cents from public.payments where id = v_pay) <> 9900 then raise exception 'pagamento errado'; end if;
  perform public.owner_subscription_status(v, 'cancelada');
end $$;

insert into public.products (name, price_cents, cost_cents, min_qty) values ('Óleo criado pelo painel', 3000, 1200, 1);
do $$ declare j json; begin
  -- a quantidade não pode ser editada direto
  begin update public.products set qty = 99 where id = '50000000-0000-0000-0000-000000000001';
        raise exception 'update direto de qty deveria ser negado';
  exception when insufficient_privilege then null; end;
  j := public.owner_stock_move('50000000-0000-0000-0000-000000000001', 'entrada', 10, 'compra');
  if (j->>'qty')::int <> 10 then raise exception 'entrada errada %', j; end if;
  j := public.owner_stock_move('50000000-0000-0000-0000-000000000001', 'venda', 3, '', 'pix');
  if (j->>'qty')::int <> 7 or j->>'payment_id' is null then raise exception 'venda errada %', j; end if;
  if (select amount_cents from public.payments where id = (j->>'payment_id')::uuid) <> 12000 then raise exception 'valor da venda errado'; end if;
  begin perform public.owner_stock_move('50000000-0000-0000-0000-000000000001', 'venda', 20, '', 'pix');
        raise exception 'venda acima do estoque deveria falhar';
  exception when others then if sqlerrm <> 'ESTOQUE_INSUFICIENTE' then raise; end if; end;
  j := public.owner_stock_move('50000000-0000-0000-0000-000000000001', 'ajuste', 5, 'contagem');
  if (j->>'qty')::int <> 5 then raise exception 'ajuste errado %', j; end if;
end $$;
update public.barbers set commission_pct = 45 where id = '10000000-0000-0000-0000-000000000001';
commit;

-- ===== como BARBEIRO =====
begin;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
set local role authenticated;
do $$ begin
  perform public.staff_loyalty('30000000-0000-0000-0000-000000000001');
  begin perform public.owner_stock_move('50000000-0000-0000-0000-000000000001', 'entrada', 1);
        raise exception 'barbeiro não deveria mexer no estoque';
  exception when others then if sqlerrm <> 'SEM_PERMISSAO' then raise; end if; end;
  begin perform public.owner_return_list(21);
        raise exception 'barbeiro não deveria ver lista de retorno';
  exception when others then if sqlerrm <> 'SEM_PERMISSAO' then raise; end if; end;
  if (select count(*) from public.stock_moves) <> 0 then raise exception 'barbeiro não deveria ler movimentos'; end if;
  begin update public.barbers set commission_pct = 90; raise exception 'x';
  exception when others then null; end;
end $$;
commit;
do $$ begin if (select commission_pct from public.barbers limit 1) <> 45 then raise exception 'barbeiro alterou comissão'; end if; end $$;

-- ===== como VISITANTE (anon) =====
begin;
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ declare j json; n int; begin
  j := public.join_waitlist('Novo Cliente', '(98) 98888-7777', (now() at time zone 'America/Sao_Paulo')::date + 1, 'tarde',
                            '20000000-0000-0000-0000-000000000001', null, 'qualquer horário');
  if (j->>'ok') is null then raise exception 'lista de espera falhou: %', j; end if;
  j := public.join_waitlist('Novo Cliente', '98988887777', (now() at time zone 'America/Sao_Paulo')::date + 1, 'manha');
  if (j->>'ok') is null then raise exception 'atualização da espera falhou: %', j; end if;
  j := public.join_waitlist('X', '98988887777', (now() at time zone 'America/Sao_Paulo')::date + 1);
  if j->>'error' <> 'NOME_INVALIDO' then raise exception 'deveria recusar nome: %', j; end if;
  j := public.join_waitlist('Fulano', '123', (now() at time zone 'America/Sao_Paulo')::date + 1);
  if j->>'error' <> 'TELEFONE_INVALIDO' then raise exception 'deveria recusar telefone: %', j; end if;
  j := public.join_waitlist('Fulano', '98988887777', (now() at time zone 'America/Sao_Paulo')::date - 1);
  if j->>'error' <> 'DATA_INVALIDA' then raise exception 'deveria recusar data passada: %', j; end if;
  begin perform count(*) from public.waitlist; raise exception 'visitante não deveria ler a lista de espera';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.subscriptions; raise exception 'visitante não deveria ler assinaturas';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.plans; if n <> 1 then raise exception 'visitante deveria ver 1 plano ativo, viu %', n; end if;
  begin perform public.owner_return_list(21); raise exception 'visitante não deveria chamar função do dono';
  exception when insufficient_privilege then null; end;
  begin perform public.get_loyalty('token-invalido'); raise exception 'token inválido deveria falhar';
  exception when others then if sqlerrm <> 'RESERVA_NAO_ENCONTRADA' then raise; end if; end;
end $$;
commit;
do $$ begin if (select count(*) from public.waitlist) <> 1 then raise exception 'esperava 1 registro na espera (sem duplicar)'; end if; end $$;

-- ===== envio automático de retorno (service_role) =====
begin;
set local role service_role;
do $$ declare n int; begin
  n := public.enqueue_return_reminders();
  if n <> 1 then raise exception 'esperava 1 aviso de retorno, veio %', n; end if;
  n := public.enqueue_return_reminders();
  if n <> 0 then raise exception 'não deveria duplicar aviso, veio %', n; end if;
end $$;
commit;

select 'tudo certo' as resultado,
  (select count(*) from public.payments) as pagamentos,
  (select qty from public.products where name = 'Pomada teste') as estoque,
  (select status from public.subscriptions) as assinatura,
  (select params->>'dias' from public.notifications where kind = 'retorno') as dias_retorno;
