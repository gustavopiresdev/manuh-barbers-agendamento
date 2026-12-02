-- =====================================================================
-- Combinar serviços no mesmo horário, preço por profissional, cupom e sinal.
--
-- Modelo:
--  * appointments.service_id = primeiro serviço (compatibilidade); duration_min e price_cents = totais.
--  * appointment_items = cada serviço da reserva (nome, preço e duração no momento da reserva).
--  * barber_services.price_cents = preço do profissional (nulo = preço padrão do serviço).
--  * coupons = códigos de desconto criados pelo proprietário.
--  * settings.deposit_pct = sinal (padrão 50%) para garantir o horário. Enquanto não é pago,
--    a reserva segura o horário por 30 min; depois disso é cancelada automaticamente.
--  As funções antigas (um serviço) continuam existindo e chamam as novas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabelas e colunas
-- ---------------------------------------------------------------------
alter table public.settings
  add column if not exists deposit_pct int not null default 50 check (deposit_pct between 0 and 100);

alter table public.appointments
  add column if not exists discount_cents int not null default 0 check (discount_cents >= 0),
  add column if not exists coupon_code text,
  add column if not exists deposit_cents int not null default 0 check (deposit_cents >= 0),
  add column if not exists deposit_paid boolean not null default true,
  add column if not exists payment_due_at timestamptz;

alter table public.barber_services
  add column if not exists price_cents int check (price_cents is null or price_cents between 0 and 10000000);

create table if not exists public.appointment_items (
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete restrict,
  ordem int not null default 1,
  name text not null,
  price_cents int not null check (price_cents >= 0),
  duration_min int not null check (duration_min between 5 and 480),
  primary key (appointment_id, service_id)
);
create index if not exists appointment_items_ordem on public.appointment_items (appointment_id, ordem);

create table if not exists public.coupons (
  code text primary key check (code ~ '^[A-Z0-9]{3,20}$'),
  kind text not null check (kind in ('percent', 'amount')),
  value int not null check (value > 0),
  active boolean not null default true,
  valid_until timestamptz,
  max_uses int check (max_uses is null or max_uses > 0),
  uses int not null default 0 check (uses >= 0),
  created_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 100)
);

-- dados de reservas que já existem: cada uma vira um item (o serviço que já estava nela)
insert into public.appointment_items (appointment_id, service_id, ordem, name, price_cents, duration_min)
select a.id, a.service_id, 1, s.name, a.price_cents, a.duration_min
from public.appointments a join public.services s on s.id = a.service_id
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. Permissões e RLS
-- ---------------------------------------------------------------------
alter table public.appointment_items enable row level security;
alter table public.coupons enable row level security;
revoke all on public.appointment_items from anon, authenticated;
revoke all on public.coupons from anon, authenticated;
grant select on public.appointment_items to authenticated;
grant select, insert, update, delete on public.coupons to authenticated;

drop policy if exists staff_items_read on public.appointment_items;
create policy staff_items_read on public.appointment_items for select to authenticated using (
  exists (select 1 from public.appointments a where a.id = appointment_id)
);
drop policy if exists own_coupons on public.coupons;
create policy own_coupons on public.coupons for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- ---------------------------------------------------------------------
-- 3. Disponibilidade e conflito com lista de serviços
-- ---------------------------------------------------------------------
-- Regra de limpeza e de sinal não pago: igual à versão de 20261022010000, agora com vários serviços.
create or replace function app_private.slot_problem_v2(
  p_barber uuid, p_services uuid[], p_start timestamptz, p_ignore uuid default null,
  p_public boolean default true, p_force boolean default false
) returns text
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  s public.settings;
  b public.barbers;
  v_n int;
  v_found int;
  v_active int;
  v_dur int;
  v_end timestamptz;
  v_buf interval;
  local_day date;
begin
  if p_services is null or cardinality(p_services) = 0 or cardinality(p_services) > 5
     or array_position(p_services, null) is not null then
    return 'SERVICO_INDISPONIVEL';
  end if;
  select * into s from public.settings limit 1;
  v_buf := make_interval(mins => s.buffer_min);
  v_n := (select count(distinct x) from unnest(p_services) x);
  if v_n <> cardinality(p_services) then return 'SERVICO_INDISPONIVEL'; end if;
  select count(*), count(*) filter (where active), coalesce(sum(duration_min), 0)::int
    into v_found, v_active, v_dur
  from public.services where id = any(p_services);
  if v_found <> v_n then return 'SERVICO_INDISPONIVEL'; end if;
  if p_public and v_active <> v_n then return 'SERVICO_INDISPONIVEL'; end if;
  select * into b from public.barbers where id = p_barber;
  if b is null or not b.active then return 'BARBEIRO_INDISPONIVEL'; end if;
  if (select count(*) from public.barber_services where barber_id = p_barber and service_id = any(p_services)) <> v_n then
    return 'BARBEIRO_NAO_FAZ_SERVICO';
  end if;
  v_end := p_start + make_interval(mins => v_dur);
  if p_public then
    if p_start < now() + make_interval(mins => s.min_advance_min) then return 'ANTECEDENCIA_MINIMA'; end if;
    if p_start > now() + make_interval(days => s.max_days_ahead) then return 'FORA_DA_JANELA'; end if;
  elsif p_start < now() - interval '30 days' then
    return 'DATA_INVALIDA';
  end if;
  if not p_force then
    local_day := (p_start at time zone s.timezone)::date;
    if not exists (
      select 1 from app_private.work_ranges(p_barber, local_day) w
      where w.r_start <= p_start and w.r_end >= v_end
    ) then return 'FORA_DO_EXPEDIENTE'; end if;
    if exists (
      select 1 from public.time_blocks t
      where (t.barber_id = p_barber or t.barber_id is null)
        and tstzrange(t.starts_at, t.ends_at, '[)') && tstzrange(p_start, v_end, '[)')
    ) then return 'HORARIO_BLOQUEADO'; end if;
  end if;
  if exists (
    select 1 from public.appointments a
    where a.barber_id = p_barber and a.status in ('pendente', 'confirmado', 'concluido')
      and (p_ignore is null or a.id <> p_ignore)
      and (a.deposit_paid or a.payment_due_at is null or a.payment_due_at > now())
      and tstzrange(a.starts_at, a.ends_at + v_buf, '[)') && tstzrange(p_start, v_end + v_buf, '[)')
  ) then return 'HORARIO_INDISPONIVEL'; end if;
  return null;
end $$;

-- versão de um serviço: continua valendo para quem ainda chama a função antiga
create or replace function app_private.slot_problem(
  p_barber uuid, p_service uuid, p_start timestamptz, p_ignore uuid default null,
  p_public boolean default true, p_force boolean default false
) returns text
language sql stable security definer set search_path = public, extensions as $$
  select app_private.slot_problem_v2(p_barber, array[p_service], p_start, p_ignore, p_public, p_force)
$$;

-- serviços da reserva (para remarcar e checar conflito)
create or replace function app_private.appt_service_ids(p_id uuid, p_fallback uuid) returns uuid[]
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(
    (select array_agg(service_id order by ordem) from public.appointment_items where appointment_id = p_id),
    array[p_fallback])
$$;

create or replace function public.available_slots_v2(p_services uuid[], p_day date, p_barber uuid default null)
returns table (starts_at timestamptz, barber_ids uuid[])
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  s public.settings;
  bar record;
  w record;
  t timestamptz;
  v_dur int;
  v_n int;
  v_step interval;
  v_ts timestamptz[] := '{}';
  v_b uuid[] := '{}';
  today date;
begin
  select * into s from public.settings limit 1;
  if not s.booking_enabled then return; end if;
  if p_services is null or cardinality(p_services) = 0 or cardinality(p_services) > 5 then return; end if;
  v_n := (select count(distinct x) from unnest(p_services) x);
  if v_n <> cardinality(p_services) then return; end if;
  if (select count(*) from public.services where id = any(p_services) and active) <> v_n then return; end if;
  select coalesce(sum(duration_min), 0)::int into v_dur from public.services where id = any(p_services);
  v_step := make_interval(mins => s.slot_step_min);
  today := (now() at time zone s.timezone)::date;
  if p_day < today or p_day > today + s.max_days_ahead then return; end if;
  for bar in
    select b.id from public.barbers b
    where b.active and (p_barber is null or b.id = p_barber)
      and (select count(*) from public.barber_services bs where bs.barber_id = b.id and bs.service_id = any(p_services)) = v_n
  loop
    for w in select * from app_private.work_ranges(bar.id, p_day) loop
      t := w.r_start;
      while t + make_interval(mins => v_dur) <= w.r_end loop
        if app_private.slot_problem_v2(bar.id, p_services, t, null, true, false) is null then
          v_ts := v_ts || t;
          v_b := v_b || bar.id;
        end if;
        t := t + v_step;
      end loop;
    end loop;
  end loop;
  return query
    select u.ts, array_agg(u.bid order by u.bid)
    from unnest(v_ts, v_b) as u(ts, bid)
    group by u.ts order by u.ts;
end $$;

create or replace function public.available_slots(p_service uuid, p_day date, p_barber uuid default null)
returns table (starts_at timestamptz, barber_ids uuid[])
language sql stable security definer set search_path = public, extensions as $$
  select * from public.available_slots_v2(array[p_service], p_day, p_barber)
$$;

create or replace function public.available_days_v2(p_services uuid[], p_barber uuid default null)
returns table (day date, slots int)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  s public.settings;
  d date;
  today date;
  n int;
begin
  select * into s from public.settings limit 1;
  today := (now() at time zone s.timezone)::date;
  for d in select generate_series(today, today + s.max_days_ahead, interval '1 day')::date loop
    select count(*) into n from public.available_slots_v2(p_services, d, p_barber);
    if n > 0 then day := d; slots := n; return next; end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4. Cupom e cotação (preço, desconto e sinal, antes de confirmar)
-- ---------------------------------------------------------------------
create or replace function app_private.coupon_check(p_code text, p_subtotal int) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare c public.coupons; v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if v_code = '' then return json_build_object('code', null, 'discount', 0); end if;
  select * into c from public.coupons where code = v_code;
  if c.code is null or not c.active then
    return json_build_object('error', 'CUPOM_INVALIDO', 'detail', 'Cupom inválido.');
  end if;
  if c.valid_until is not null and c.valid_until < now() then
    return json_build_object('error', 'CUPOM_EXPIRADO', 'detail', 'Este cupom expirou.');
  end if;
  if c.max_uses is not null and c.uses >= c.max_uses then
    return json_build_object('error', 'CUPOM_ESGOTADO', 'detail', 'Este cupom já atingiu o limite de uso.');
  end if;
  return json_build_object('code', c.code,
    'discount', case when c.kind = 'percent' then floor(p_subtotal * c.value / 100.0)
                     else least(c.value, p_subtotal) end);
end $$;

create or replace function public.quote_booking(p_services uuid[], p_barber uuid default null, p_coupon text default null)
returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  s public.settings;
  v_sub int; v_dur int; v_cnt int; v_disc int := 0; v_total int; v_dep int;
  v_check json;
begin
  select * into s from public.settings limit 1;
  if p_services is null or cardinality(p_services) = 0 or cardinality(p_services) > 5 then
    return json_build_object('error', 'SERVICO_INDISPONIVEL', 'detail', 'Escolha ao menos um serviço.');
  end if;
  select coalesce(sum(coalesce(bs.price_cents, sv.price_cents, 0)), 0)::int,
         coalesce(sum(sv.duration_min), 0)::int, count(sv.id)::int
    into v_sub, v_dur, v_cnt
  from public.services sv
  left join public.barber_services bs on bs.service_id = sv.id and bs.barber_id = p_barber
  where sv.id = any(p_services);
  if v_cnt <> cardinality(p_services) then
    return json_build_object('error', 'SERVICO_INDISPONIVEL', 'detail', 'Serviço indisponível.');
  end if;
  v_check := app_private.coupon_check(p_coupon, v_sub);
  if v_check->>'error' is not null then
    return json_build_object('error', v_check->>'error', 'detail', v_check->>'detail');
  end if;
  v_disc := coalesce((v_check->>'discount')::int, 0);
  v_total := v_sub - v_disc;
  v_dep := round(v_total * s.deposit_pct / 100.0)::int;
  return json_build_object('subtotal_cents', v_sub, 'discount_cents', v_disc, 'total_cents', v_total,
    'deposit_cents', v_dep, 'duration_min', v_dur, 'coupon_code', v_check->>'code');
end $$;

-- ---------------------------------------------------------------------
-- 5. Reserva pelo site (vários serviços)
-- ---------------------------------------------------------------------
create or replace function public.book_appointment_v2(
  p_services uuid[], p_starts_at timestamptz, p_name text, p_phone text,
  p_barber uuid default null, p_email text default null, p_note text default null, p_coupon text default null
) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.settings;
  v_phone text := app_private.normalize_phone(p_phone);
  v_name text := btrim(coalesce(p_name, ''));
  v_ip text := app_private.client_ip_hash();
  v_barber uuid;
  v_problem text;
  v_customer uuid;
  v_tok record;
  v_id uuid;
  cand record;
  v_detail text;
  v_sub int; v_dur int; v_disc int := 0; v_total int; v_dep int;
  v_check json;
  v_names text;
begin
  -- limite de abuso: 20 tentativas por IP a cada 10 minutos (igual à função de um serviço)
  if (select count(*) from app_private.booking_attempts where ip_hash = v_ip and at > now() - interval '10 minutes') >= 20 then
    return json_build_object('error', 'MUITAS_TENTATIVAS', 'detail', 'Aguarde alguns minutos.');
  end if;
  insert into app_private.booking_attempts (ip_hash) values (v_ip);
  delete from app_private.booking_attempts where at < now() - interval '1 day';

  begin
    select * into s from public.settings limit 1;
    if not s.booking_enabled then perform app_private.err('AGENDA_FECHADA', 'Agendamento online desativado.'); end if;
    if char_length(v_name) < 2 or char_length(v_name) > 80 then perform app_private.err('NOME_INVALIDO', 'Informe seu nome.'); end if;
    if v_phone is null then perform app_private.err('TELEFONE_INVALIDO', 'Telefone com DDD.'); end if;
    if p_email is not null and p_email <> '' and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      perform app_private.err('EMAIL_INVALIDO', 'E-mail inválido.');
    end if;
    if p_services is null or cardinality(p_services) = 0 or cardinality(p_services) > 5 then
      perform app_private.err('SERVICO_INDISPONIVEL', 'Escolha ao menos um serviço.');
    end if;
    if (select count(distinct x) from unnest(p_services) x) <> cardinality(p_services) then
      perform app_private.err('SERVICO_INDISPONIVEL', 'Serviço repetido.');
    end if;
    if (select count(*) from public.services where id = any(p_services) and active) <> cardinality(p_services) then
      perform app_private.err('SERVICO_INDISPONIVEL', 'Serviço indisponível.');
    end if;

    -- limite de reservas futuras ativas por telefone
    if (select count(*) from public.appointments a join public.customers c on c.id = a.customer_id
        where c.phone = v_phone and a.status in ('pendente', 'confirmado') and a.starts_at > now()) >= s.max_active_per_phone then
      perform app_private.err('LIMITE_RESERVAS', 'Já existem reservas ativas para este telefone.');
    end if;

    if p_barber is not null then
      v_problem := app_private.slot_problem_v2(p_barber, p_services, p_starts_at, null, true, false);
      if v_problem is not null then perform app_private.err(v_problem, 'Horário indisponível.'); end if;
      v_barber := p_barber;
    else
      -- "qualquer barbeiro": quem faz todos os serviços e tem menos atendimentos no dia
      for cand in
        select b.id from public.barbers b
        where b.active
          and (select count(*) from public.barber_services bs where bs.barber_id = b.id and bs.service_id = any(p_services)) = cardinality(p_services)
        order by (select count(*) from public.appointments a where a.barber_id = b.id
                  and a.status in ('pendente', 'confirmado', 'concluido')
                  and (a.starts_at at time zone s.timezone)::date = (p_starts_at at time zone s.timezone)::date), b.sort, b.id
      loop
        if app_private.slot_problem_v2(cand.id, p_services, p_starts_at, null, true, false) is null then
          v_barber := cand.id; exit;
        end if;
      end loop;
      if v_barber is null then perform app_private.err('HORARIO_INDISPONIVEL', 'Horário indisponível.'); end if;
    end if;

    -- preço do profissional escolhido (ou o padrão do serviço) e cupom
    select coalesce(sum(coalesce(bs.price_cents, sv.price_cents, 0)), 0)::int, coalesce(sum(sv.duration_min), 0)::int
      into v_sub, v_dur
    from public.services sv
    left join public.barber_services bs on bs.service_id = sv.id and bs.barber_id = v_barber
    where sv.id = any(p_services);
    v_check := app_private.coupon_check(p_coupon, v_sub);
    if v_check->>'error' is not null then perform app_private.err(v_check->>'error', v_check->>'detail'); end if;
    v_disc := coalesce((v_check->>'discount')::int, 0);
    v_total := v_sub - v_disc;
    v_dep := round(v_total * s.deposit_pct / 100.0)::int;

    -- sinal não pago no prazo: libera o horário antes de checar conflitos de novo
    update public.appointments set status = 'cancelado', cancelled_at = now(), cancel_reason = 'Sinal não pago no prazo'
    where deposit_paid = false and payment_due_at < now() and status in ('pendente', 'confirmado');

    -- cliente: identificado pelo telefone. Um visitante não altera dados de cadastro existente.
    select id into v_customer from public.customers where phone = v_phone;
    if v_customer is null then
      insert into public.customers (name, phone, email) values (v_name, v_phone, nullif(btrim(coalesce(p_email, '')), ''))
      on conflict (phone) do nothing returning id into v_customer;
      if v_customer is null then select id into v_customer from public.customers where phone = v_phone; end if;
    end if;

    select * into v_tok from app_private.new_token();
    begin
      insert into public.appointments (customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min,
        source, customer_note, manage_token_hash, discount_cents, coupon_code, deposit_cents, deposit_paid, payment_due_at)
      values (v_customer, v_barber, p_services[1], p_starts_at, p_starts_at + make_interval(mins => v_dur),
              (case when s.auto_confirm then 'confirmado' else 'pendente' end)::public.appt_status, v_total, v_dur, 'site',
              left(btrim(coalesce(p_note, '')), 300), v_tok.token_hash, v_disc, nullif(v_check->>'code', ''),
              v_dep, v_dep = 0, case when v_dep > 0 then now() + interval '30 minutes' end)
      returning id into v_id;
    exception when exclusion_violation then
      perform app_private.err('HORARIO_INDISPONIVEL', 'Outra pessoa acabou de reservar este horário.');
    end;

    insert into public.appointment_items (appointment_id, service_id, ordem, name, price_cents, duration_min)
    select v_id, sv.id, u.pos, sv.name, coalesce(bs.price_cents, sv.price_cents, 0), sv.duration_min
    from unnest(p_services) with ordinality as u(id, pos)
    join public.services sv on sv.id = u.id
    left join public.barber_services bs on bs.service_id = sv.id and bs.barber_id = v_barber;

    if v_check->>'code' is not null then
      update public.coupons set uses = uses + 1 where code = v_check->>'code';
    end if;

    select string_agg(name, ' + ' order by ordem) into v_names from public.appointment_items where appointment_id = v_id;
    perform app_private.audit('reserva_site', 'appointment', v_id,
      json_build_object('services', p_services, 'barber', v_barber)::jsonb);

    return (select json_build_object(
      'id', a.id, 'token', v_tok.token, 'status', a.status, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
      'barber', b.name, 'service', v_names, 'price_cents', a.price_cents, 'discount_cents', a.discount_cents,
      'deposit_cents', a.deposit_cents, 'payment_due_at', a.payment_due_at)
      from public.appointments a join public.barbers b on b.id = a.barber_id where a.id = v_id);
  exception when sqlstate 'P0001' then
    -- erro de regra de negócio: devolve o código (a transação confirma só o registro da tentativa)
    get stacked diagnostics v_detail = pg_exception_detail;
    return json_build_object('error', sqlerrm, 'detail', v_detail);
  end;
end $$;

-- versão de um serviço: mesma resposta de antes
create or replace function public.book_appointment(
  p_service uuid, p_starts_at timestamptz, p_name text, p_phone text,
  p_barber uuid default null, p_email text default null, p_note text default null
) returns json
language sql volatile security definer set search_path = public, extensions as $$
  select public.book_appointment_v2(array[p_service], p_starts_at, p_name, p_phone, p_barber, p_email, p_note, null)
$$;

-- ---------------------------------------------------------------------
-- 6. Consulta, cancelamento e remarcação pelo cliente
-- ---------------------------------------------------------------------
create or replace function public.get_booking(p_token text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare a public.appointments; s public.settings;
begin
  a := app_private.appt_by_token(p_token);
  if a.id is null then perform app_private.err('RESERVA_NAO_ENCONTRADA', 'Reserva não encontrada.'); end if;
  select * into s from public.settings limit 1;
  return (select json_build_object(
    'status', a.status, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'price_cents', a.price_cents,
    'discount_cents', a.discount_cents, 'deposit_cents', a.deposit_cents, 'deposit_paid', a.deposit_paid,
    'payment_due_at', a.payment_due_at, 'duration_min', a.duration_min,
    'service_id', a.service_id,
    'service_ids', (select array_agg(service_id order by ordem) from public.appointment_items where appointment_id = a.id),
    'service', (select string_agg(name, ' + ' order by ordem) from public.appointment_items where appointment_id = a.id),
    'services', (select json_agg(json_build_object('name', name, 'price_cents', price_cents, 'duration_min', duration_min) order by ordem)
                 from public.appointment_items where appointment_id = a.id),
    'barber_id', a.barber_id, 'barber', b.name,
    'customer_first_name', split_part(c.name, ' ', 1),
    'can_change', a.status in ('pendente', 'confirmado') and a.starts_at - now() >= make_interval(hours => s.cancel_min_hours),
    'cancel_min_hours', s.cancel_min_hours, 'politica', s.politica_cancelamento,
    'shop', json_build_object('nome', s.nome, 'whatsapp', s.whatsapp, 'endereco', s.endereco))
    from public.barbers b, public.customers c
    where b.id = a.barber_id and c.id = a.customer_id);
end $$;

create or replace function public.reschedule_booking(p_token text, p_starts_at timestamptz, p_barber uuid default null) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare a public.appointments; s public.settings; v_barber uuid; v_problem text;
begin
  a := app_private.appt_by_token(p_token);
  if a.id is null then perform app_private.err('RESERVA_NAO_ENCONTRADA', 'Reserva não encontrada.'); end if;
  select * into s from public.settings limit 1;
  if a.status not in ('pendente', 'confirmado') then perform app_private.err('NAO_PODE_ALTERAR', 'Esta reserva não pode mais ser alterada.'); end if;
  if a.starts_at - now() < make_interval(hours => s.cancel_min_hours) then
    perform app_private.err('PRAZO_ENCERRADO', 'Prazo para alteração online encerrado.');
  end if;
  v_barber := coalesce(p_barber, a.barber_id);
  v_problem := app_private.slot_problem_v2(v_barber, app_private.appt_service_ids(a.id, a.service_id), p_starts_at, a.id, true, false);
  if v_problem is not null then perform app_private.err(v_problem, 'Horário indisponível.'); end if;
  begin
    update public.appointments set barber_id = v_barber, starts_at = p_starts_at,
      ends_at = p_starts_at + make_interval(mins => a.duration_min) where id = a.id;
  exception when exclusion_violation then
    perform app_private.err('HORARIO_INDISPONIVEL', 'Outra pessoa acabou de reservar este horário.');
  end;
  perform app_private.audit('reagendamento_cliente', 'appointment', a.id,
    json_build_object('de', a.starts_at, 'para', p_starts_at)::jsonb);
  return public.get_booking(p_token);
end $$;

-- ---------------------------------------------------------------------
-- 7. Equipe: criar, mudar status, remarcar e registrar sinal
-- ---------------------------------------------------------------------
create or replace function public.staff_create_appointment(
  p_service uuid, p_barber uuid, p_starts_at timestamptz,
  p_customer uuid default null, p_name text default null, p_phone text default null,
  p_note text default '', p_force boolean default false, p_status public.appt_status default 'confirmado'
) returns uuid
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; svc public.services; v_problem text; v_customer uuid := p_customer; v_phone text; v_id uuid;
  v_preco int;
begin
  st := app_private.require_staff();
  if not app_private.can_touch_barber(st, p_barber) then perform app_private.err('SEM_PERMISSAO', 'Você só pode agendar na sua agenda.'); end if;
  if p_status not in ('pendente', 'confirmado') then perform app_private.err('STATUS_INVALIDO', 'Status inicial inválido.'); end if;
  select * into svc from public.services where id = p_service;
  if svc is null then perform app_private.err('SERVICO_INDISPONIVEL', 'Serviço não encontrado.'); end if;
  v_problem := app_private.slot_problem(p_barber, p_service, p_starts_at, null, false, p_force);
  if v_problem is not null then perform app_private.err(v_problem, 'Horário indisponível.'); end if;
  select bs.price_cents into v_preco from public.barber_services bs where bs.barber_id = p_barber and bs.service_id = p_service;
  v_preco := coalesce(v_preco, svc.price_cents, 0);
  if v_customer is null then
    v_phone := app_private.normalize_phone(p_phone);
    if char_length(btrim(coalesce(p_name, ''))) < 2 then perform app_private.err('NOME_INVALIDO', 'Informe o nome do cliente.'); end if;
    if p_phone is not null and p_phone <> '' and v_phone is null then perform app_private.err('TELEFONE_INVALIDO', 'Telefone inválido.'); end if;
    if v_phone is not null then select id into v_customer from public.customers where phone = v_phone; end if;
    if v_customer is null then
      insert into public.customers (name, phone) values (btrim(p_name), v_phone) returning id into v_customer;
    end if;
  elsif not exists (select 1 from public.customers where id = v_customer and anonymized_at is null)
        or not app_private.customer_in_scope(st, v_customer) then
    -- mesma resposta para "não existe" e "é de outro barbeiro": o ID não revela nada
    perform app_private.err('CLIENTE_INVALIDO', 'Cliente não encontrado.');
  end if;
  begin
    insert into public.appointments (customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source, internal_note)
    values (v_customer, p_barber, p_service, p_starts_at, p_starts_at + make_interval(mins => svc.duration_min), p_status,
            v_preco, svc.duration_min, 'equipe', left(coalesce(p_note, ''), 1000))
    returning id into v_id;
  exception when exclusion_violation then
    perform app_private.err('HORARIO_INDISPONIVEL', 'Conflito com outro atendimento.');
  end;
  insert into public.appointment_items (appointment_id, service_id, ordem, name, price_cents, duration_min)
  values (v_id, p_service, 1, svc.name, v_preco, svc.duration_min);
  perform app_private.audit('reserva_equipe', 'appointment', v_id, json_build_object('forcado', p_force)::jsonb);
  return v_id;
end $$;

create or replace function public.staff_set_status(p_id uuid, p_status public.appt_status, p_reason text default '')
returns void language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; a public.appointments;
begin
  st := app_private.require_staff();
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not app_private.can_touch_barber(st, a.barber_id) then perform app_private.err('NAO_ENCONTRADO', 'Agendamento não encontrado.'); end if;
  if a.status = p_status then return; end if;
  if p_status in ('concluido', 'falta') and a.starts_at > now() then
    perform app_private.err('AINDA_NAO_ACONTECEU', 'Só é possível marcar depois do horário de início.');
  end if;
  if a.status = 'cancelado' and p_status <> 'cancelado' then
    -- reativar: volta a ocupar o horário, então valida conflito
    if app_private.slot_problem_v2(a.barber_id, app_private.appt_service_ids(a.id, a.service_id), a.starts_at, a.id, false, true) is not null then
      perform app_private.err('HORARIO_INDISPONIVEL', 'O horário já foi ocupado por outro atendimento.');
    end if;
  end if;
  begin
    update public.appointments set status = p_status,
      cancelled_at = case when p_status = 'cancelado' then now() else null end,
      cancelled_by = case when p_status = 'cancelado' then 'equipe' else null end,
      cancel_reason = case when p_status = 'cancelado' then left(coalesce(p_reason, ''), 300) else '' end
    where id = p_id;
  exception when exclusion_violation then
    perform app_private.err('HORARIO_INDISPONIVEL', 'Conflito com outro atendimento.');
  end;
  perform app_private.audit('status_' || p_status::text, 'appointment', p_id, json_build_object('de', a.status)::jsonb);
end $$;

create or replace function public.staff_reschedule(p_id uuid, p_starts_at timestamptz, p_barber uuid default null, p_service uuid default null, p_force boolean default false)
returns void language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; a public.appointments; v_barber uuid; v_services uuid[]; svc public.services; v_problem text;
  v_dur int; v_preco int;
begin
  st := app_private.require_staff();
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not app_private.can_touch_barber(st, a.barber_id) then perform app_private.err('NAO_ENCONTRADO', 'Agendamento não encontrado.'); end if;
  if a.status not in ('pendente', 'confirmado') then perform app_private.err('NAO_PODE_ALTERAR', 'Só é possível reagendar reservas pendentes ou confirmadas.'); end if;
  v_barber := coalesce(p_barber, a.barber_id);
  if not app_private.can_touch_barber(st, v_barber) then perform app_private.err('SEM_PERMISSAO', 'Você só pode mover para a sua agenda.'); end if;
  -- trocar o serviço substitui a reserva inteira por um só serviço; sem troca, mantém todos os serviços
  v_services := case when p_service is not null and p_service is distinct from a.service_id then array[p_service]
                     else app_private.appt_service_ids(a.id, a.service_id) end;
  v_problem := app_private.slot_problem_v2(v_barber, v_services, p_starts_at, a.id, false, p_force);
  if v_problem is not null then perform app_private.err(v_problem, 'Horário indisponível.'); end if;
  select coalesce(sum(duration_min), 0)::int into v_dur from public.services where id = any(v_services);
  if p_service is not null and p_service is distinct from a.service_id then
    select * into svc from public.services where id = p_service;
    select bs.price_cents into v_preco from public.barber_services bs where bs.barber_id = v_barber and bs.service_id = p_service;
    v_preco := coalesce(v_preco, svc.price_cents, 0);
    delete from public.appointment_items where appointment_id = p_id;
    insert into public.appointment_items (appointment_id, service_id, ordem, name, price_cents, duration_min)
    values (p_id, p_service, 1, svc.name, v_preco, svc.duration_min);
  else
    v_preco := a.price_cents;
  end if;
  begin
    update public.appointments set barber_id = v_barber,
      service_id = v_services[1], starts_at = p_starts_at,
      ends_at = p_starts_at + make_interval(mins => v_dur), duration_min = v_dur, price_cents = v_preco
    where id = p_id;
  exception when exclusion_violation then
    perform app_private.err('HORARIO_INDISPONIVEL', 'Conflito com outro atendimento.');
  end;
  perform app_private.audit('reagendamento_equipe', 'appointment', p_id,
    json_build_object('de', a.starts_at, 'para', p_starts_at, 'barbeiro', v_barber)::jsonb);
end $$;

-- sinal recebido (ou desfeito) pelo dono ou pelo barbeiro da agenda
create or replace function public.staff_set_deposit(p_id uuid, p_paid boolean) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; a public.appointments;
begin
  st := app_private.require_staff();
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not app_private.can_touch_barber(st, a.barber_id) then perform app_private.err('NAO_ENCONTRADO', 'Agendamento não encontrado.'); end if;
  if a.deposit_cents = 0 then perform app_private.err('SEM_SINAL', 'Este agendamento não tem sinal.'); end if;
  update public.appointments set deposit_paid = p_paid, payment_due_at = case when p_paid then null else payment_due_at end
  where id = p_id;
  perform app_private.audit(case when p_paid then 'sinal_recebido' else 'sinal_desfeito' end, 'appointment', p_id, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- 8. Permissões das funções novas
-- ---------------------------------------------------------------------
grant execute on function public.available_slots_v2(uuid[], date, uuid),
  public.available_days_v2(uuid[], uuid),
  public.quote_booking(uuid[], uuid, text),
  public.book_appointment_v2(uuid[], timestamptz, text, text, uuid, text, text, text)
  to anon, authenticated;
grant execute on function public.staff_set_deposit(uuid, boolean) to authenticated;
