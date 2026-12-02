-- =====================================================================
-- MANUHBARBERS — crescimento: clube de assinatura, fidelidade, aviso de retorno,
-- lista de espera, comissões e estoque de produtos.
-- Rode depois das três migrações anteriores, no SQL Editor do Supabase.
--
-- Mesmos princípios do núcleo:
--  * regras verificadas aqui no banco;
--  * visitante só usa funções específicas (nunca lê tabelas da equipe);
--  * dinheiro só entra como pagamento registrado (venda de produto e mensalidade
--    do clube viram pagamentos normais, aparecem no financeiro e podem ser estornados).
-- =====================================================================

-- ---------- configurações novas ----------
alter table public.settings
  add column fidelidade_ativa boolean not null default false,
  add column fidelidade_meta int not null default 10 check (fidelidade_meta between 3 and 50),
  add column fidelidade_premio text not null default 'Um corte por nossa conta' check (char_length(fidelidade_premio) between 1 and 120),
  add column retorno_ativo boolean not null default false,
  add column retorno_dias int not null default 21 check (retorno_dias between 7 and 120),
  add column notif_whatsapp_retorno boolean not null default false,
  add column clube_ativo boolean not null default false;

-- ---------- comissão por profissional ----------
alter table public.barbers
  add column commission_pct numeric(5,2) not null default 0 check (commission_pct between 0 and 100);

-- =====================================================================
-- CLUBE DE ASSINATURA
-- =====================================================================
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  price_cents int not null check (price_cents > 0),
  cuts_per_month int check (cuts_per_month is null or cuts_per_month between 1 and 60), -- null = ilimitado
  perks text[] not null default '{}' check (cardinality(perks) <= 8),
  highlight boolean not null default false,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  plan_id uuid not null references public.plans(id) on delete restrict,
  status text not null default 'ativa' check (status in ('ativa', 'pausada', 'cancelada')),
  price_cents int not null check (price_cents > 0),         -- valor combinado no momento da adesão
  started_on date not null default current_date,
  next_due_on date not null default (current_date + interval '1 month')::date,
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz
);
-- um cliente tem no máximo uma assinatura em andamento
create unique index subscriptions_uma_por_cliente on public.subscriptions (customer_id) where status <> 'cancelada';
create index on public.subscriptions (next_due_on);

-- Assinar (dono): cria a assinatura com o preço atual do plano.
create function public.owner_subscribe(p_customer uuid, p_plan uuid, p_note text default '')
returns uuid language plpgsql volatile security definer set search_path = public, extensions as $$
declare pl public.plans; v_id uuid;
begin
  perform app_private.require_owner();
  select * into pl from public.plans where id = p_plan and active;
  if pl.id is null then perform app_private.err('PLANO_INDISPONIVEL', 'Plano não encontrado ou inativo.'); end if;
  if not exists (select 1 from public.customers where id = p_customer and anonymized_at is null) then
    perform app_private.err('CLIENTE_INVALIDO', 'Cliente não encontrado.');
  end if;
  if exists (select 1 from public.subscriptions where customer_id = p_customer and status <> 'cancelada') then
    perform app_private.err('JA_ASSINANTE', 'Este cliente já tem uma assinatura.');
  end if;
  insert into public.subscriptions (customer_id, plan_id, price_cents, note)
  values (p_customer, p_plan, pl.price_cents, left(coalesce(p_note, ''), 300))
  returning id into v_id;
  perform app_private.audit('assinatura', 'subscription', v_id, jsonb_build_object('plano', pl.name, 'valor', pl.price_cents));
  return v_id;
end $$;

-- Receber mensalidade: registra um pagamento normal e avança o vencimento em um mês.
create function public.owner_subscription_charge(p_id uuid, p_method public.pay_method)
returns uuid language plpgsql volatile security definer set search_path = public, extensions as $$
declare su public.subscriptions; pl public.plans; v_pay uuid;
begin
  perform app_private.require_owner();
  select * into su from public.subscriptions where id = p_id for update;
  if su.id is null then perform app_private.err('NAO_ENCONTRADO', 'Assinatura não encontrada.'); end if;
  if su.status = 'cancelada' then perform app_private.err('CANCELADO', 'Assinatura cancelada.'); end if;
  select * into pl from public.plans where id = su.plan_id;
  insert into public.payments (appointment_id, barber_id, amount_cents, method, note)
  values (null, null, su.price_cents, p_method, left('Clube: ' || pl.name, 300))
  returning id into v_pay;
  update public.subscriptions
     set next_due_on = (greatest(next_due_on, current_date - 31) + interval '1 month')::date,
         status = 'ativa'
   where id = p_id;
  perform app_private.audit('mensalidade', 'subscription', p_id, jsonb_build_object('pagamento', v_pay, 'valor', su.price_cents));
  return v_pay;
end $$;

create function public.owner_subscription_status(p_id uuid, p_status text)
returns void language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  if p_status not in ('ativa', 'pausada', 'cancelada') then perform app_private.err('STATUS_INVALIDO', 'Status inválido.'); end if;
  update public.subscriptions
     set status = p_status, cancelled_at = case when p_status = 'cancelada' then now() else null end
   where id = p_id and status <> 'cancelada';
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Assinatura não encontrada ou já cancelada.'); end if;
  perform app_private.audit('assinatura_' || p_status, 'subscription', p_id);
end $$;

-- =====================================================================
-- FIDELIDADE (a cada N atendimentos concluídos, um prêmio)
-- =====================================================================
create table public.loyalty_redemptions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  note text not null default '' check (char_length(note) <= 200),
  created_by uuid default auth.uid()
);
create index on public.loyalty_redemptions (customer_id, redeemed_at desc);

-- Selos = atendimentos concluídos desde o último resgate.
create function app_private.loyalty_stamps(p_customer uuid) returns int
language sql stable security definer set search_path = public, extensions as $$
  select count(*)::int from public.appointments a
  where a.customer_id = p_customer and a.status = 'concluido'
    and a.starts_at > coalesce((select max(redeemed_at) from public.loyalty_redemptions r where r.customer_id = p_customer), '-infinity');
$$;

create function public.staff_loyalty(p_customer uuid) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare s public.settings; v int;
begin
  perform app_private.require_staff();
  select * into s from public.settings limit 1;
  v := app_private.loyalty_stamps(p_customer);
  return json_build_object('ativo', s.fidelidade_ativa, 'meta', s.fidelidade_meta, 'premio', s.fidelidade_premio,
    'selos', v, 'pode_resgatar', s.fidelidade_ativa and v >= s.fidelidade_meta,
    'resgates', (select count(*) from public.loyalty_redemptions where customer_id = p_customer));
end $$;

create function public.staff_loyalty_redeem(p_customer uuid, p_note text default '') returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare s public.settings;
begin
  perform app_private.require_staff();
  select * into s from public.settings limit 1;
  if not s.fidelidade_ativa then perform app_private.err('FIDELIDADE_DESATIVADA', 'Programa de fidelidade desativado.'); end if;
  if app_private.loyalty_stamps(p_customer) < s.fidelidade_meta then
    perform app_private.err('SELOS_INSUFICIENTES', 'O cliente ainda não completou o cartão.');
  end if;
  insert into public.loyalty_redemptions (customer_id, note) values (p_customer, left(coalesce(p_note, ''), 200));
  perform app_private.audit('fidelidade_resgate', 'customer', p_customer);
end $$;

-- Para o cliente, na página da reserva (pelo link com token).
create function public.get_loyalty(p_token text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare a public.appointments; s public.settings;
begin
  a := app_private.appt_by_token(p_token);
  if a.id is null then perform app_private.err('RESERVA_NAO_ENCONTRADA', 'Reserva não encontrada.'); end if;
  select * into s from public.settings limit 1;
  if not s.fidelidade_ativa then return json_build_object('ativo', false); end if;
  return json_build_object('ativo', true, 'meta', s.fidelidade_meta, 'premio', s.fidelidade_premio,
    'selos', least(app_private.loyalty_stamps(a.customer_id), s.fidelidade_meta));
end $$;

-- =====================================================================
-- AVISO DE RETORNO (clientes que já passaram do tempo de voltar)
-- =====================================================================
create function public.owner_return_list(p_days int default null) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare s public.settings; v_days int;
begin
  perform app_private.require_owner();
  select * into s from public.settings limit 1;
  v_days := greatest(7, least(coalesce(p_days, s.retorno_dias), 365));
  return coalesce((
    select json_agg(x order by x.ultima_visita) from (
      select c.id, c.name as nome, c.phone as telefone, last.starts_at as ultima_visita,
             (now()::date - (last.starts_at at time zone s.timezone)::date) as dias,
             sv.name as ultimo_servico, b.name as profissional,
             (select count(*) from public.appointments a2 where a2.customer_id = c.id and a2.status = 'concluido') as visitas
      from public.customers c
      join lateral (
        select a.* from public.appointments a
        where a.customer_id = c.id and a.status = 'concluido'
        order by a.starts_at desc limit 1) last on true
      join public.services sv on sv.id = last.service_id
      join public.barbers b on b.id = last.barber_id
      where c.anonymized_at is null and c.phone is not null
        and last.starts_at < now() - make_interval(days => v_days)
        and not exists (select 1 from public.appointments f where f.customer_id = c.id
                        and f.status in ('pendente', 'confirmado') and f.starts_at > now())
      limit 300) x), '[]'::json);
end $$;

-- Envio automático (opcional, via pg_cron + API oficial do WhatsApp): um aviso por última visita.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('confirmacao', 'cancelamento', 'lembrete', 'retorno'));

create function public.enqueue_return_reminders() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare s public.settings; n int;
begin
  select * into s from public.settings limit 1;
  if not (s.retorno_ativo and s.notif_whatsapp_retorno) then return 0; end if;
  insert into public.notifications (appointment_id, kind, to_phone, params)
  select last.id, 'retorno', c.phone,
         jsonb_build_object('nome', split_part(c.name, ' ', 1),
                            'dias', (now()::date - (last.starts_at at time zone s.timezone)::date)::text,
                            'servico', sv.name, 'barbearia', s.nome)
  from public.customers c
  join lateral (select a.* from public.appointments a where a.customer_id = c.id and a.status = 'concluido'
                order by a.starts_at desc limit 1) last on true
  join public.services sv on sv.id = last.service_id
  where c.anonymized_at is null and c.phone is not null
    and last.starts_at < now() - make_interval(days => s.retorno_dias)
    and last.starts_at > now() - make_interval(days => s.retorno_dias + 30)   -- não insiste com quem sumiu há muito tempo
    and not exists (select 1 from public.appointments f where f.customer_id = c.id
                    and f.status in ('pendente', 'confirmado') and f.starts_at > now())
  on conflict (appointment_id, kind) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- =====================================================================
-- LISTA DE ESPERA
-- =====================================================================
create table public.waitlist (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  phone text not null check (phone ~ '^[0-9]{12,15}$'),
  service_id uuid references public.services(id) on delete set null,
  barber_id uuid references public.barbers(id) on delete set null,
  day date not null,
  period text not null default 'qualquer' check (period in ('manha', 'tarde', 'noite', 'qualquer')),
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'aguardando' check (status in ('aguardando', 'avisado', 'agendado', 'removido')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.waitlist (day, status);

create function public.join_waitlist(
  p_name text, p_phone text, p_day date,
  p_period text default 'qualquer', p_service uuid default null, p_barber uuid default null, p_note text default null
) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.settings;
  v_phone text := app_private.normalize_phone(p_phone);
  v_name text := btrim(coalesce(p_name, ''));
  v_ip text := app_private.client_ip_hash();
  v_today date;
  v_id uuid;
begin
  -- mesmo limite de abuso das reservas públicas
  if (select count(*) from app_private.booking_attempts where ip_hash = v_ip and at > now() - interval '10 minutes') >= 20 then
    return json_build_object('error', 'MUITAS_TENTATIVAS');
  end if;
  insert into app_private.booking_attempts (ip_hash) values (v_ip);

  select * into s from public.settings limit 1;
  v_today := (now() at time zone s.timezone)::date;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then return json_build_object('error', 'NOME_INVALIDO'); end if;
  if v_phone is null then return json_build_object('error', 'TELEFONE_INVALIDO'); end if;
  if p_day is null or p_day < v_today or p_day > v_today + s.max_days_ahead then return json_build_object('error', 'DATA_INVALIDA'); end if;
  if coalesce(p_period, 'qualquer') not in ('manha', 'tarde', 'noite', 'qualquer') then return json_build_object('error', 'DADOS'); end if;
  if p_service is not null and not exists (select 1 from public.services where id = p_service and active) then
    return json_build_object('error', 'SERVICO_INDISPONIVEL');
  end if;
  if p_barber is not null and not exists (select 1 from public.barbers where id = p_barber and active) then
    return json_build_object('error', 'BARBEIRO_INDISPONIVEL');
  end if;

  -- mesmo telefone no mesmo dia: atualiza em vez de duplicar
  select id into v_id from public.waitlist where phone = v_phone and day = p_day and status = 'aguardando';
  if v_id is not null then
    update public.waitlist set name = v_name, period = coalesce(p_period, 'qualquer'), service_id = p_service,
      barber_id = p_barber, note = left(coalesce(p_note, ''), 300), updated_at = now() where id = v_id;
    return json_build_object('ok', true, 'id', v_id);
  end if;
  if (select count(*) from public.waitlist where phone = v_phone and status = 'aguardando' and day >= v_today) >= 3 then
    return json_build_object('error', 'LIMITE_ESPERA');
  end if;
  insert into public.waitlist (name, phone, service_id, barber_id, day, period, note)
  values (v_name, v_phone, p_service, p_barber, p_day, coalesce(p_period, 'qualquer'), left(coalesce(p_note, ''), 300))
  returning id into v_id;
  return json_build_object('ok', true, 'id', v_id);
end $$;

create function public.staff_waitlist_status(p_id uuid, p_status text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_staff();
  if p_status not in ('aguardando', 'avisado', 'agendado', 'removido') then perform app_private.err('STATUS_INVALIDO', 'Status inválido.'); end if;
  update public.waitlist set status = p_status, updated_at = now() where id = p_id;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Registro não encontrado.'); end if;
end $$;

-- =====================================================================
-- ESTOQUE DE PRODUTOS
-- =====================================================================
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  price_cents int not null default 0 check (price_cents >= 0),
  cost_cents int not null default 0 check (cost_cents >= 0),
  qty int not null default 0 check (qty >= 0),
  min_qty int not null default 0 check (min_qty >= 0),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table public.stock_moves (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  kind text not null check (kind in ('entrada', 'venda', 'perda', 'ajuste')),
  delta int not null,
  unit_cents int,
  payment_id uuid references public.payments(id) on delete set null,
  note text not null default '' check (char_length(note) <= 200),
  at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index on public.stock_moves (at desc);
create index on public.stock_moves (product_id, at desc);

-- Movimento de estoque atômico. Venda com forma de pagamento vira pagamento no financeiro.
-- ajuste: p_qty é a quantidade contada (nova quantidade total).
create function public.owner_stock_move(
  p_product uuid, p_kind text, p_qty int, p_note text default '',
  p_method public.pay_method default null, p_unit_cents int default null
) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare pr public.products; v_delta int; v_unit int; v_pay uuid;
begin
  perform app_private.require_owner();
  select * into pr from public.products where id = p_product for update;
  if pr.id is null then perform app_private.err('NAO_ENCONTRADO', 'Produto não encontrado.'); end if;
  if p_qty is null or p_qty < 0 or (p_kind <> 'ajuste' and p_qty = 0) then
    perform app_private.err('QUANTIDADE_INVALIDA', 'Informe uma quantidade válida.');
  end if;
  v_delta := case p_kind when 'entrada' then p_qty when 'venda' then -p_qty when 'perda' then -p_qty
                         when 'ajuste' then p_qty - pr.qty else null end;
  if v_delta is null then perform app_private.err('DADOS', 'Tipo de movimento inválido.'); end if;
  if pr.qty + v_delta < 0 then perform app_private.err('ESTOQUE_INSUFICIENTE', 'Quantidade maior que o estoque.'); end if;
  if p_kind = 'ajuste' and v_delta = 0 then return json_build_object('qty', pr.qty); end if;

  v_unit := coalesce(p_unit_cents, case when p_kind = 'venda' then pr.price_cents else pr.cost_cents end);
  if p_kind = 'venda' and p_method is not null and v_unit * p_qty > 0 then
    insert into public.payments (appointment_id, barber_id, amount_cents, method, note)
    values (null, null, v_unit * p_qty, p_method, left('Produto: ' || p_qty || 'x ' || pr.name, 300))
    returning id into v_pay;
  end if;
  update public.products set qty = qty + v_delta where id = p_product;
  insert into public.stock_moves (product_id, kind, delta, unit_cents, payment_id, note)
  values (p_product, p_kind, v_delta, v_unit, v_pay, left(coalesce(p_note, ''), 200));
  perform app_private.audit('estoque_' || p_kind, 'product', p_product, jsonb_build_object('delta', v_delta, 'pagamento', v_pay));
  return json_build_object('qty', pr.qty + v_delta, 'payment_id', v_pay);
end $$;

-- =====================================================================
-- Auditoria, segurança e permissões
-- =====================================================================
create trigger t_audit_plans after insert or update or delete on public.plans for each row execute function app_private.audit_row();
create trigger t_audit_products after insert or update or delete on public.products for each row execute function app_private.audit_row();

alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.loyalty_redemptions enable row level security;
alter table public.waitlist enable row level security;
alter table public.products enable row level security;
alter table public.stock_moves enable row level security;

revoke all on public.plans, public.subscriptions, public.loyalty_redemptions, public.waitlist, public.products, public.stock_moves from anon, authenticated;

-- planos ativos aparecem no site
grant select on public.plans to anon, authenticated;
create policy pub_plans on public.plans for select using (active or public.is_staff());
grant insert, update, delete on public.plans to authenticated;
create policy own_plans on public.plans for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- assinaturas: equipe vê (para saber quem é assinante); só o dono altera (pelas funções)
grant select on public.subscriptions to authenticated;
grant update (note) on public.subscriptions to authenticated;
create policy staff_subs_read on public.subscriptions for select to authenticated using (public.is_staff());
create policy own_subs_upd on public.subscriptions for update to authenticated using (public.is_owner()) with check (public.is_owner());

grant select on public.loyalty_redemptions to authenticated;
create policy staff_loyalty_read on public.loyalty_redemptions for select to authenticated using (public.is_staff());

grant select on public.waitlist to authenticated;
create policy staff_waitlist_read on public.waitlist for select to authenticated using (public.is_staff());

grant select on public.products to authenticated;
-- a quantidade só muda pelos movimentos (owner_stock_move): o dono edita apenas estas colunas
grant insert (name, price_cents, cost_cents, min_qty, active, sort) on public.products to authenticated;
grant update (name, price_cents, cost_cents, min_qty, active, sort) on public.products to authenticated;
create policy staff_products_read on public.products for select to authenticated using (public.is_staff());
create policy own_products_ins on public.products for insert to authenticated with check (public.is_owner());
create policy own_products_upd on public.products for update to authenticated using (public.is_owner()) with check (public.is_owner());

grant select on public.stock_moves to authenticated;
create policy own_moves_read on public.stock_moves for select to authenticated using (public.is_owner());

-- comissão: só o dono altera barbeiros (política own_barbers já cobre a coluna nova)

revoke execute on all functions in schema app_private from public, anon, authenticated;
revoke execute on function
  public.owner_subscribe(uuid, uuid, text), public.owner_subscription_charge(uuid, public.pay_method),
  public.owner_subscription_status(uuid, text), public.staff_loyalty(uuid), public.staff_loyalty_redeem(uuid, text),
  public.get_loyalty(text), public.owner_return_list(int), public.enqueue_return_reminders(),
  public.join_waitlist(text, text, date, text, uuid, uuid, text), public.staff_waitlist_status(uuid, text),
  public.owner_stock_move(uuid, text, int, text, public.pay_method, int)
  from public, anon, authenticated;

grant execute on function public.get_loyalty(text), public.join_waitlist(text, text, date, text, uuid, uuid, text)
  to anon, authenticated;
grant execute on function
  public.owner_subscribe(uuid, uuid, text), public.owner_subscription_charge(uuid, public.pay_method),
  public.owner_subscription_status(uuid, text), public.staff_loyalty(uuid), public.staff_loyalty_redeem(uuid, text),
  public.owner_return_list(int), public.staff_waitlist_status(uuid, text),
  public.owner_stock_move(uuid, text, int, text, public.pay_method, int)
  to authenticated;
grant execute on function public.enqueue_return_reminders() to service_role;
