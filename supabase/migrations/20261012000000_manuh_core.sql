-- =====================================================================
-- MANUHBARBERS — núcleo do sistema (agenda, clientes, equipe, financeiro)
-- Banco: Supabase (Postgres 15+). Rode uma vez no SQL Editor do projeto.
--
-- Princípios:
--  * Toda regra importante é verificada aqui no banco, não só na tela.
--  * Dupla reserva é impossível: restrição de exclusão por barbeiro/intervalo
--    (vale também para requisições simultâneas).
--  * Visitantes (anon) não leem agendamentos nem clientes; só usam funções
--    específicas. Cada reserva pública é gerida por um token aleatório
--    (192 bits), guardado apenas como hash.
--  * Equipe: 'dono' (tudo) e 'barbeiro' (a própria agenda).
--  * Dinheiro recebido = pagamentos registrados. Agendamento não é receita.
--  * Nada é apagado no financeiro: lançamentos são estornados (voided).
-- =====================================================================

-- No Supabase as extensões ficam no schema "extensions".
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists app_private;
revoke all on schema app_private from public;

-- ---------- tipos ----------
create type public.appt_status as enum ('pendente', 'confirmado', 'concluido', 'cancelado', 'falta');
create type public.staff_role as enum ('dono', 'barbeiro');
create type public.block_kind as enum ('bloqueio', 'intervalo', 'folga', 'ferias', 'feriado');
create type public.pay_method as enum ('dinheiro', 'pix', 'debito', 'credito', 'outro');

-- ---------- configurações (linha única) ----------
create table public.settings (
  id boolean primary key default true check (id),
  nome text not null default 'Manuhbarbers' check (char_length(nome) between 1 and 80),
  whatsapp text not null default '' check (whatsapp ~ '^[0-9]{0,15}$'),
  endereco text not null default '' check (char_length(endereco) <= 200),
  instagram text not null default '' check (char_length(instagram) <= 120),
  email text not null default '' check (char_length(email) <= 120),
  logo_url text not null default '' check (char_length(logo_url) <= 500),
  timezone text not null default 'America/Sao_Paulo',
  slot_step_min int not null default 15 check (slot_step_min between 5 and 60),
  min_advance_min int not null default 60 check (min_advance_min between 0 and 10080),
  max_days_ahead int not null default 30 check (max_days_ahead between 1 and 180),
  cancel_min_hours int not null default 2 check (cancel_min_hours between 0 and 168),
  max_active_per_phone int not null default 2 check (max_active_per_phone between 1 and 10),
  auto_confirm boolean not null default true,
  booking_enabled boolean not null default true,
  politica_cancelamento text not null default '' check (char_length(politica_cancelamento) <= 600),
  notif_whatsapp_confirmacao boolean not null default false,
  notif_whatsapp_lembrete boolean not null default false,
  notif_lembrete_horas int not null default 24 check (notif_lembrete_horas between 1 and 72),
  updated_at timestamptz not null default now()
);
insert into public.settings default values;

-- horário de funcionamento da barbearia (0 = domingo ... 6 = sábado)
create table public.business_hours (
  weekday smallint primary key check (weekday between 0 and 6),
  closed boolean not null default true,
  opens time,
  closes time,
  check (closed or (opens is not null and closes is not null and opens < closes))
);
-- Começa tudo fechado: o dono define os horários reais no painel.
insert into public.business_hours (weekday, closed) select g, true from generate_series(0, 6) g;

create table public.barbers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  bio text not null default '' check (char_length(bio) <= 400),
  photo_url text not null default '' check (char_length(photo_url) <= 500),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 400),
  price_cents int check (price_cents is null or price_cents between 0 and 10000000),
  duration_min int not null default 30 check (duration_min between 5 and 480),
  active boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  -- um serviço só pode ficar disponível para reserva com preço definido
  check (not active or price_cents is not null)
);
-- Serviços que já aparecem no site. Ficam inativos até o dono informar preço e duração.
insert into public.services (name, description, sort) values
  ('Corte Masculino', 'Forma, textura e proporção. Um corte que valoriza o seu jeito de ser.', 1),
  ('Degradê', 'Da pele ao volume, uma transição suave que dá definição ao visual.', 2),
  ('Barba', 'Contornos que valorizam o rosto e dão expressão à sua barba.', 3),
  ('Cabelo + Barba', 'Duas partes do mesmo estilo. Cabelo e barba em harmonia, do corte ao contorno.', 4),
  ('Acabamento', 'Nuca, linhas e contornos. O toque final que faz o corte ganhar outra presença.', 5);

create table public.barber_services (
  barber_id uuid not null references public.barbers(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete cascade,
  primary key (barber_id, service_id)
);

-- expediente individual (opcional). Sem linhas no dia = segue o horário da barbearia.
-- Várias linhas no mesmo dia representam turnos (ex.: 09–12 e 13–19 = pausa de almoço).
create table public.barber_hours (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  starts time not null,
  ends time not null,
  check (starts < ends)
);
create index on public.barber_hours (barber_id, weekday);

-- bloqueios: barber_id nulo = vale para a barbearia inteira (feriado, por exemplo)
create table public.time_blocks (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid references public.barbers(id) on delete cascade,
  kind public.block_kind not null default 'bloqueio',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  note text not null default '' check (char_length(note) <= 200),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (starts_at < ends_at)
);
create index on public.time_blocks using gist (tstzrange(starts_at, ends_at));

create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.staff_role not null,
  barber_id uuid references public.barbers(id) on delete set null,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  phone text unique check (phone is null or phone ~ '^[0-9]{10,15}$'),
  email text check (email is null or char_length(email) <= 120),
  notes text not null default '' check (char_length(notes) <= 1000), -- observação interna (só equipe)
  created_at timestamptz not null default now(),
  anonymized_at timestamptz
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  barber_id uuid not null references public.barbers(id) on delete restrict,
  service_id uuid not null references public.services(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.appt_status not null default 'confirmado',
  price_cents int not null default 0 check (price_cents >= 0),  -- preço no momento da reserva
  duration_min int not null check (duration_min between 5 and 480),
  source text not null default 'site' check (source in ('site', 'equipe')),
  customer_note text not null default '' check (char_length(customer_note) <= 300),
  internal_note text not null default '' check (char_length(internal_note) <= 1000),
  manage_token_hash bytea unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by text check (cancelled_by in ('cliente', 'equipe')),
  cancel_reason text not null default '' check (char_length(cancel_reason) <= 300),
  check (ends_at > starts_at),
  -- impede dois atendimentos sobrepostos para o mesmo barbeiro, inclusive em requisições simultâneas
  constraint appointments_sem_sobreposicao exclude using gist (
    barber_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('pendente', 'confirmado', 'concluido'))
);
create index on public.appointments (starts_at);
create index on public.appointments (customer_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid references public.appointments(id) on delete set null,
  barber_id uuid references public.barbers(id) on delete set null,
  amount_cents int not null check (amount_cents > 0),
  method public.pay_method not null,
  paid_at timestamptz not null default now(),
  note text not null default '' check (char_length(note) <= 300),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text not null default '' check (char_length(void_reason) <= 300)
);
create index on public.payments (paid_at);
create index on public.payments (appointment_id);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  amount_cents int not null check (amount_cents > 0),
  category text not null default 'outros' check (char_length(category) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  spent_on date not null default current_date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text not null default '' check (char_length(void_reason) <= 300)
);

create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_kind text not null,
  action text not null,
  entity text not null,
  entity_id uuid,
  details jsonb not null default '{}'
);
create index on public.audit_log (at desc);

-- tentativas de reserva pública (limite de abuso). Guarda só hash do IP.
create table app_private.booking_attempts (
  id bigserial primary key,
  at timestamptz not null default now(),
  ip_hash text not null
);
create index on app_private.booking_attempts (ip_hash, at);

-- =====================================================================
-- Funções auxiliares (schema privado, não expostas pela API)
-- =====================================================================
create function app_private.err(code text, msg text) returns void
language plpgsql as $$
begin
  raise exception using errcode = 'P0001', message = code, detail = msg;
end $$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.staff where user_id = auth.uid());
$$;

create function public.is_owner() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'dono');
$$;

create function public.my_barber_id() returns uuid
language sql stable security definer set search_path = public, extensions as $$
  select barber_id from public.staff where user_id = auth.uid();
$$;

create function app_private.tz() returns text
language sql stable as $$ select timezone from public.settings limit 1 $$;

create function app_private.normalize_phone(p text) returns text
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if char_length(d) in (10, 11) then d := '55' || d; end if;
  if d !~ '^[0-9]{12,15}$' then return null; end if;
  return d;
end $$;

create function app_private.audit(p_action text, p_entity text, p_id uuid, p_details jsonb default '{}')
returns void language sql security definer set search_path = public, extensions as $$
  insert into public.audit_log (actor, actor_kind, action, entity, entity_id, details)
  values (auth.uid(), case when auth.uid() is null then 'cliente' else 'equipe' end, p_action, p_entity, p_id, coalesce(p_details, '{}'));
$$;

-- Minutos de expediente de um barbeiro num dia, como lista de intervalos (timestamptz).
create function app_private.work_ranges(p_barber uuid, p_day date)
returns table (r_start timestamptz, r_end timestamptz)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  tz text := app_private.tz();
  dow int := extract(dow from p_day);
  bh record;
begin
  select * into bh from public.business_hours where weekday = dow;
  if bh is null or bh.closed then return; end if;
  if exists (select 1 from public.barber_hours where barber_id = p_barber and weekday = dow) then
    return query
      select (p_day + greatest(h.starts, bh.opens)) at time zone tz,
             (p_day + least(h.ends, bh.closes)) at time zone tz
      from public.barber_hours h
      where h.barber_id = p_barber and h.weekday = dow and greatest(h.starts, bh.opens) < least(h.ends, bh.closes)
      order by 1;
  else
    return query select (p_day + bh.opens) at time zone tz, (p_day + bh.closes) at time zone tz;
  end if;
end $$;

-- Verifica se um horário é válido. Devolve um código de problema ou NULL se estiver livre.
--  p_public: aplica antecedência mínima e janela máxima (reservas do site)
--  p_force : equipe pode encaixar fora do expediente (nunca sobre outro atendimento)
create function app_private.slot_problem(
  p_barber uuid, p_service uuid, p_start timestamptz, p_ignore uuid default null,
  p_public boolean default true, p_force boolean default false
) returns text
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  s public.settings;
  svc public.services;
  b public.barbers;
  v_end timestamptz;
  tz text;
  local_day date;
begin
  select * into s from public.settings limit 1;
  tz := s.timezone;
  select * into svc from public.services where id = p_service;
  if svc is null or (p_public and not svc.active) then return 'SERVICO_INDISPONIVEL'; end if;
  select * into b from public.barbers where id = p_barber;
  if b is null or not b.active then return 'BARBEIRO_INDISPONIVEL'; end if;
  if not exists (select 1 from public.barber_services where barber_id = p_barber and service_id = p_service) then
    return 'BARBEIRO_NAO_FAZ_SERVICO';
  end if;
  v_end := p_start + make_interval(mins => svc.duration_min);
  if p_public then
    if p_start < now() + make_interval(mins => s.min_advance_min) then return 'ANTECEDENCIA_MINIMA'; end if;
    if p_start > now() + make_interval(days => s.max_days_ahead) then return 'FORA_DA_JANELA'; end if;
  elsif p_start < now() - interval '30 days' then
    return 'DATA_INVALIDA';
  end if;
  if not p_force then
    local_day := (p_start at time zone tz)::date;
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
      and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_start, v_end, '[)')
  ) then return 'HORARIO_INDISPONIVEL'; end if;
  return null;
end $$;

create function app_private.new_token(out token text, out token_hash bytea)
language plpgsql volatile set search_path = public, extensions as $$
begin
  token := translate(encode(gen_random_bytes(24), 'base64'), '+/=', '-_');
  token_hash := digest(token, 'sha256');
end $$;

create function app_private.client_ip_hash() returns text
language plpgsql stable set search_path = public, extensions as $$
declare h json; ip text;
begin
  begin
    h := current_setting('request.headers', true)::json;
  exception when others then h := null;
  end;
  -- cf-connecting-ip é definido pela Cloudflare (na frente do Supabase) e não pode ser forjado pelo cliente
  ip := coalesce(nullif(h ->> 'cf-connecting-ip', ''), nullif(h ->> 'x-real-ip', ''), nullif(split_part(h ->> 'x-forwarded-for', ',', 1), ''), 'desconhecido');
  return encode(digest('manuh:' || btrim(ip), 'sha256'), 'hex');
end $$;

-- =====================================================================
-- API PÚBLICA (site)
-- =====================================================================

-- Horários realmente livres para um serviço num dia (opcionalmente para um barbeiro).
create function public.available_slots(p_service uuid, p_day date, p_barber uuid default null)
returns table (starts_at timestamptz, barber_ids uuid[])
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  s public.settings;
  svc public.services;
  bar record;
  w record;
  t timestamptz;
  v_dur interval;
  v_step interval;
  v_ts timestamptz[] := '{}';
  v_b uuid[] := '{}';
  today date;
begin
  select * into s from public.settings limit 1;
  if not s.booking_enabled then return; end if;
  select * into svc from public.services where id = p_service and active;
  if svc is null then return; end if;
  v_dur := make_interval(mins => svc.duration_min);
  v_step := make_interval(mins => s.slot_step_min);
  today := (now() at time zone s.timezone)::date;
  if p_day < today or p_day > today + s.max_days_ahead then return; end if;
  for bar in
    select b.id from public.barbers b
    join public.barber_services bs on bs.barber_id = b.id and bs.service_id = p_service
    where b.active and (p_barber is null or b.id = p_barber)
  loop
    for w in select * from app_private.work_ranges(bar.id, p_day) loop
      t := w.r_start;
      while t + v_dur <= w.r_end loop
        if app_private.slot_problem(bar.id, p_service, t, null, true, false) is null then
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

-- Dias (a partir de hoje) com pelo menos um horário livre — para o calendário do site.
create function public.available_days(p_service uuid, p_barber uuid default null)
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
    select count(*) into n from public.available_slots(p_service, d, p_barber);
    if n > 0 then day := d; slots := n; return next; end if;
  end loop;
end $$;

create function public.book_appointment(
  p_service uuid, p_starts_at timestamptz, p_name text, p_phone text,
  p_barber uuid default null, p_email text default null, p_note text default null
) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  s public.settings;
  svc public.services;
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
begin
  -- limite de abuso: 20 tentativas por IP a cada 10 minutos (folga para redes móveis com IP compartilhado).
  -- A tentativa é registrada fora do bloco abaixo para continuar contando mesmo quando a reserva falha.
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

  select * into svc from public.services where id = p_service and active;
  if svc is null then perform app_private.err('SERVICO_INDISPONIVEL', 'Serviço indisponível.'); end if;

  -- limite de reservas futuras ativas por telefone
  if (select count(*) from public.appointments a join public.customers c on c.id = a.customer_id
      where c.phone = v_phone and a.status in ('pendente', 'confirmado') and a.starts_at > now()) >= s.max_active_per_phone then
    perform app_private.err('LIMITE_RESERVAS', 'Já existem reservas ativas para este telefone.');
  end if;

  if p_barber is not null then
    v_problem := app_private.slot_problem(p_barber, p_service, p_starts_at, null, true, false);
    if v_problem is not null then perform app_private.err(v_problem, 'Horário indisponível.'); end if;
    v_barber := p_barber;
  else
    -- "qualquer barbeiro": escolhe o que tiver menos atendimentos no dia
    for cand in
      select b.id from public.barbers b
      join public.barber_services bs on bs.barber_id = b.id and bs.service_id = p_service
      where b.active
      order by (select count(*) from public.appointments a where a.barber_id = b.id
                and a.status in ('pendente', 'confirmado', 'concluido')
                and (a.starts_at at time zone s.timezone)::date = (p_starts_at at time zone s.timezone)::date), b.sort, b.id
    loop
      if app_private.slot_problem(cand.id, p_service, p_starts_at, null, true, false) is null then
        v_barber := cand.id; exit;
      end if;
    end loop;
    if v_barber is null then perform app_private.err('HORARIO_INDISPONIVEL', 'Horário indisponível.'); end if;
  end if;

  -- cliente: identificado pelo telefone. Um visitante não altera dados de cadastro existente.
  select id into v_customer from public.customers where phone = v_phone;
  if v_customer is null then
    insert into public.customers (name, phone, email) values (v_name, v_phone, nullif(btrim(coalesce(p_email, '')), ''))
    on conflict (phone) do nothing returning id into v_customer;
    if v_customer is null then select id into v_customer from public.customers where phone = v_phone; end if;
  end if;

  select * into v_tok from app_private.new_token();
  begin
    insert into public.appointments (customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source, customer_note, manage_token_hash)
    values (v_customer, v_barber, p_service, p_starts_at, p_starts_at + make_interval(mins => svc.duration_min),
            (case when s.auto_confirm then 'confirmado' else 'pendente' end)::public.appt_status, svc.price_cents, svc.duration_min, 'site',
            left(btrim(coalesce(p_note, '')), 300), v_tok.token_hash)
    returning id into v_id;
  exception when exclusion_violation then
    perform app_private.err('HORARIO_INDISPONIVEL', 'Outra pessoa acabou de reservar este horário.');
  end;
  perform app_private.audit('reserva_site', 'appointment', v_id, json_build_object('service', p_service, 'barber', v_barber)::jsonb);

  return (select json_build_object(
    'id', a.id, 'token', v_tok.token, 'status', a.status, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
    'barber', b.name, 'service', svc.name, 'price_cents', a.price_cents)
    from public.appointments a join public.barbers b on b.id = a.barber_id where a.id = v_id);
  exception when sqlstate 'P0001' then
    -- erro de regra de negócio: devolve o código (a transação confirma só o registro da tentativa)
    get stacked diagnostics v_detail = pg_exception_detail;
    return json_build_object('error', sqlerrm, 'detail', v_detail);
  end;
end $$;

create function app_private.appt_by_token(p_token text) returns public.appointments
language sql stable security definer set search_path = public, extensions as $$
  select * from public.appointments where manage_token_hash = digest(coalesce(p_token, ''), 'sha256');
$$;

create function public.get_booking(p_token text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare a public.appointments; s public.settings;
begin
  a := app_private.appt_by_token(p_token);
  if a.id is null then perform app_private.err('RESERVA_NAO_ENCONTRADA', 'Reserva não encontrada.'); end if;
  select * into s from public.settings limit 1;
  return (select json_build_object(
    'status', a.status, 'starts_at', a.starts_at, 'ends_at', a.ends_at, 'price_cents', a.price_cents,
    'service_id', a.service_id, 'service', sv.name, 'barber_id', a.barber_id, 'barber', b.name,
    'customer_first_name', split_part(c.name, ' ', 1),
    'can_change', a.status in ('pendente', 'confirmado') and a.starts_at - now() >= make_interval(hours => s.cancel_min_hours),
    'cancel_min_hours', s.cancel_min_hours, 'politica', s.politica_cancelamento,
    'shop', json_build_object('nome', s.nome, 'whatsapp', s.whatsapp, 'endereco', s.endereco))
    from public.services sv, public.barbers b, public.customers c
    where sv.id = a.service_id and b.id = a.barber_id and c.id = a.customer_id);
end $$;

create function public.cancel_booking(p_token text, p_reason text default null) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare a public.appointments; s public.settings;
begin
  a := app_private.appt_by_token(p_token);
  if a.id is null then perform app_private.err('RESERVA_NAO_ENCONTRADA', 'Reserva não encontrada.'); end if;
  select * into s from public.settings limit 1;
  if a.status not in ('pendente', 'confirmado') then perform app_private.err('NAO_PODE_ALTERAR', 'Esta reserva não pode mais ser alterada.'); end if;
  if a.starts_at - now() < make_interval(hours => s.cancel_min_hours) then
    perform app_private.err('PRAZO_ENCERRADO', 'Prazo para cancelamento online encerrado.');
  end if;
  update public.appointments set status = 'cancelado', cancelled_at = now(), cancelled_by = 'cliente',
    cancel_reason = left(btrim(coalesce(p_reason, '')), 300) where id = a.id;
  perform app_private.audit('cancelamento_cliente', 'appointment', a.id);
  return public.get_booking(p_token);
end $$;

create function public.reschedule_booking(p_token text, p_starts_at timestamptz, p_barber uuid default null) returns json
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
  v_problem := app_private.slot_problem(v_barber, a.service_id, p_starts_at, a.id, true, false);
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

-- =====================================================================
-- API DA EQUIPE (exige login e papel na tabela staff)
-- =====================================================================
create function app_private.require_staff() returns public.staff
language plpgsql stable security definer set search_path = public, extensions as $$
declare st public.staff;
begin
  select * into st from public.staff where user_id = auth.uid();
  if st.user_id is null then perform app_private.err('SEM_PERMISSAO', 'Acesso restrito à equipe.'); end if;
  return st;
end $$;

create function app_private.require_owner() returns public.staff
language plpgsql stable security definer set search_path = public, extensions as $$
declare st public.staff;
begin
  st := app_private.require_staff();
  if st.role <> 'dono' then perform app_private.err('SEM_PERMISSAO', 'Apenas o proprietário pode fazer isso.'); end if;
  return st;
end $$;

create function app_private.can_touch_barber(st public.staff, p_barber uuid) returns boolean
language sql immutable as $$ select st.role = 'dono' or (st.barber_id is not null and st.barber_id = p_barber) $$;

create function public.staff_create_appointment(
  p_service uuid, p_barber uuid, p_starts_at timestamptz,
  p_customer uuid default null, p_name text default null, p_phone text default null,
  p_note text default '', p_force boolean default false, p_status public.appt_status default 'confirmado'
) returns uuid
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; svc public.services; v_problem text; v_customer uuid := p_customer; v_phone text; v_id uuid;
begin
  st := app_private.require_staff();
  if not app_private.can_touch_barber(st, p_barber) then perform app_private.err('SEM_PERMISSAO', 'Você só pode agendar na sua agenda.'); end if;
  if p_status not in ('pendente', 'confirmado') then perform app_private.err('STATUS_INVALIDO', 'Status inicial inválido.'); end if;
  select * into svc from public.services where id = p_service;
  if svc is null then perform app_private.err('SERVICO_INDISPONIVEL', 'Serviço não encontrado.'); end if;
  v_problem := app_private.slot_problem(p_barber, p_service, p_starts_at, null, false, p_force);
  if v_problem is not null then perform app_private.err(v_problem, 'Horário indisponível.'); end if;
  if v_customer is null then
    v_phone := app_private.normalize_phone(p_phone);
    if char_length(btrim(coalesce(p_name, ''))) < 2 then perform app_private.err('NOME_INVALIDO', 'Informe o nome do cliente.'); end if;
    if p_phone is not null and p_phone <> '' and v_phone is null then perform app_private.err('TELEFONE_INVALIDO', 'Telefone inválido.'); end if;
    if v_phone is not null then select id into v_customer from public.customers where phone = v_phone; end if;
    if v_customer is null then
      insert into public.customers (name, phone) values (btrim(p_name), v_phone) returning id into v_customer;
    end if;
  elsif not exists (select 1 from public.customers where id = v_customer and anonymized_at is null) then
    perform app_private.err('CLIENTE_INVALIDO', 'Cliente não encontrado.');
  end if;
  begin
    insert into public.appointments (customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source, internal_note)
    values (v_customer, p_barber, p_service, p_starts_at, p_starts_at + make_interval(mins => svc.duration_min), p_status,
            coalesce(svc.price_cents, 0), svc.duration_min, 'equipe', left(coalesce(p_note, ''), 1000))
    returning id into v_id;
  exception when exclusion_violation then
    perform app_private.err('HORARIO_INDISPONIVEL', 'Conflito com outro atendimento.');
  end;
  perform app_private.audit('reserva_equipe', 'appointment', v_id, json_build_object('forcado', p_force)::jsonb);
  return v_id;
end $$;

create function public.staff_set_status(p_id uuid, p_status public.appt_status, p_reason text default '')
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
    if app_private.slot_problem(a.barber_id, a.service_id, a.starts_at, a.id, false, true) is not null then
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

create function public.staff_reschedule(p_id uuid, p_starts_at timestamptz, p_barber uuid default null, p_service uuid default null, p_force boolean default false)
returns void language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; a public.appointments; v_barber uuid; v_service uuid; svc public.services; v_problem text;
begin
  st := app_private.require_staff();
  select * into a from public.appointments where id = p_id for update;
  if a.id is null or not app_private.can_touch_barber(st, a.barber_id) then perform app_private.err('NAO_ENCONTRADO', 'Agendamento não encontrado.'); end if;
  if a.status not in ('pendente', 'confirmado') then perform app_private.err('NAO_PODE_ALTERAR', 'Só é possível reagendar reservas pendentes ou confirmadas.'); end if;
  v_barber := coalesce(p_barber, a.barber_id);
  v_service := coalesce(p_service, a.service_id);
  if not app_private.can_touch_barber(st, v_barber) then perform app_private.err('SEM_PERMISSAO', 'Você só pode mover para a sua agenda.'); end if;
  select * into svc from public.services where id = v_service;
  v_problem := app_private.slot_problem(v_barber, v_service, p_starts_at, a.id, false, p_force);
  if v_problem is not null then perform app_private.err(v_problem, 'Horário indisponível.'); end if;
  begin
    update public.appointments set barber_id = v_barber, service_id = v_service, starts_at = p_starts_at,
      ends_at = p_starts_at + make_interval(mins => svc.duration_min), duration_min = svc.duration_min,
      price_cents = case when v_service <> a.service_id then coalesce(svc.price_cents, 0) else a.price_cents end
    where id = p_id;
  exception when exclusion_violation then
    perform app_private.err('HORARIO_INDISPONIVEL', 'Conflito com outro atendimento.');
  end;
  perform app_private.audit('reagendamento_equipe', 'appointment', p_id,
    json_build_object('de', a.starts_at, 'para', p_starts_at, 'barbeiro', v_barber)::jsonb);
end $$;

create function public.staff_update_note(p_id uuid, p_note text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; a public.appointments;
begin
  st := app_private.require_staff();
  select * into a from public.appointments where id = p_id;
  if a.id is null or not app_private.can_touch_barber(st, a.barber_id) then perform app_private.err('NAO_ENCONTRADO', 'Agendamento não encontrado.'); end if;
  update public.appointments set internal_note = left(coalesce(p_note, ''), 1000) where id = p_id;
end $$;

-- remoção controlada: só agendamentos cancelados e sem pagamento vinculado
create function public.owner_delete_appointment(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare a public.appointments;
begin
  perform app_private.require_owner();
  select * into a from public.appointments where id = p_id;
  if a.id is null then perform app_private.err('NAO_ENCONTRADO', 'Agendamento não encontrado.'); end if;
  if a.status <> 'cancelado' then perform app_private.err('CANCELE_ANTES', 'Cancele o agendamento antes de removê-lo.'); end if;
  if exists (select 1 from public.payments where appointment_id = p_id and voided_at is null) then
    perform app_private.err('TEM_PAGAMENTO', 'Há pagamento registrado. Estorne o pagamento antes.');
  end if;
  delete from public.appointments where id = p_id;
  perform app_private.audit('remocao', 'appointment', p_id, json_build_object('inicio', a.starts_at)::jsonb);
end $$;

create function public.owner_record_payment(p_appointment uuid, p_amount_cents int, p_method public.pay_method, p_note text default '', p_paid_at timestamptz default now())
returns uuid language plpgsql volatile security definer set search_path = public, extensions as $$
declare a public.appointments; v_id uuid;
begin
  perform app_private.require_owner();
  if p_amount_cents is null or p_amount_cents <= 0 then perform app_private.err('VALOR_INVALIDO', 'Informe um valor maior que zero.'); end if;
  if p_appointment is not null then
    select * into a from public.appointments where id = p_appointment;
    if a.id is null then perform app_private.err('NAO_ENCONTRADO', 'Agendamento não encontrado.'); end if;
    if a.status = 'cancelado' then perform app_private.err('CANCELADO', 'Agendamento cancelado.'); end if;
  end if;
  insert into public.payments (appointment_id, barber_id, amount_cents, method, note, paid_at)
  values (p_appointment, a.barber_id, p_amount_cents, p_method, left(coalesce(p_note, ''), 300), coalesce(p_paid_at, now()))
  returning id into v_id;
  perform app_private.audit('pagamento', 'payment', v_id, json_build_object('valor', p_amount_cents, 'metodo', p_method, 'agendamento', p_appointment)::jsonb);
  return v_id;
end $$;

create function public.owner_void_payment(p_id uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app_private.err('MOTIVO_OBRIGATORIO', 'Informe o motivo do estorno.'); end if;
  update public.payments set voided_at = now(), void_reason = left(p_reason, 300) where id = p_id and voided_at is null;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Pagamento não encontrado ou já estornado.'); end if;
  perform app_private.audit('estorno_pagamento', 'payment', p_id, json_build_object('motivo', p_reason)::jsonb);
end $$;

create function public.owner_void_expense(p_id uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app_private.err('MOTIVO_OBRIGATORIO', 'Informe o motivo.'); end if;
  update public.expenses set voided_at = now(), void_reason = left(p_reason, 300) where id = p_id and voided_at is null;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Despesa não encontrada ou já estornada.'); end if;
  perform app_private.audit('estorno_despesa', 'expense', p_id, json_build_object('motivo', p_reason)::jsonb);
end $$;

-- LGPD: anonimiza o cliente e preserva o histórico financeiro sem dados pessoais
create function public.owner_anonymize_customer(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  if exists (select 1 from public.appointments where customer_id = p_id and status in ('pendente', 'confirmado') and starts_at > now()) then
    perform app_private.err('TEM_RESERVA_FUTURA', 'Cancele as reservas futuras antes de anonimizar.');
  end if;
  update public.customers set name = 'Cliente anonimizado', phone = null, email = null, notes = '', anonymized_at = now()
  where id = p_id and anonymized_at is null;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Cliente não encontrado ou já anonimizado.'); end if;
  update public.appointments set customer_note = '', manage_token_hash = null where customer_id = p_id;
  perform app_private.audit('anonimizacao', 'customer', p_id);
end $$;

-- vincula um usuário já criado no Supabase Auth (Authentication > Users) à equipe
create function public.owner_set_staff(p_email text, p_role public.staff_role, p_barber uuid default null, p_name text default '')
returns uuid language plpgsql volatile security definer set search_path = public, auth, extensions as $$
declare v_user uuid;
begin
  perform app_private.require_owner();
  select id into v_user from auth.users where lower(email) = lower(btrim(p_email));
  if v_user is null then perform app_private.err('USUARIO_NAO_EXISTE', 'Crie o usuário em Authentication > Users no Supabase e tente de novo.'); end if;
  if p_role = 'barbeiro' and p_barber is null then perform app_private.err('BARBEIRO_OBRIGATORIO', 'Escolha o barbeiro vinculado.'); end if;
  if v_user = auth.uid() and p_role <> 'dono' then perform app_private.err('NAO_REBAIXE_A_SI', 'Você não pode remover o próprio acesso de proprietário.'); end if;
  insert into public.staff (user_id, role, barber_id, display_name) values (v_user, p_role, p_barber, left(coalesce(p_name, ''), 80))
  on conflict (user_id) do update set role = excluded.role, barber_id = excluded.barber_id, display_name = excluded.display_name;
  perform app_private.audit('equipe_acesso', 'staff', v_user, json_build_object('papel', p_role)::jsonb);
  return v_user;
end $$;

create function public.owner_remove_staff(p_user uuid) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  if p_user = auth.uid() then perform app_private.err('NAO_REMOVA_A_SI', 'Você não pode remover o próprio acesso.'); end if;
  delete from public.staff where user_id = p_user;
  perform app_private.audit('equipe_remocao', 'staff', p_user);
end $$;

-- Ocupação: minutos atendidos / minutos de expediente (descontando bloqueios)
create function app_private.capacity_minutes(p_barber uuid, p_from date, p_to date) returns numeric
language plpgsql stable security definer set search_path = public, extensions as $$
declare d date; w record; total numeric := 0; blocked numeric;
begin
  for d in select generate_series(p_from, p_to, interval '1 day')::date loop
    for w in select * from app_private.work_ranges(p_barber, d) loop
      select coalesce(sum(extract(epoch from (least(t.ends_at, w.r_end) - greatest(t.starts_at, w.r_start))) / 60), 0)
        into blocked from public.time_blocks t
        where (t.barber_id = p_barber or t.barber_id is null) and t.starts_at < w.r_end and t.ends_at > w.r_start;
      total := total + greatest(extract(epoch from (w.r_end - w.r_start)) / 60 - blocked, 0);
    end loop;
  end loop;
  return total;
end $$;

create function public.dashboard_stats(p_from date, p_to date, p_barber uuid default null) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  st public.staff; tz text := app_private.tz(); v_barber uuid := p_barber;
  t0 timestamptz; t1 timestamptz; owner boolean; cap numeric := 0; used numeric; res json; b record;
begin
  st := app_private.require_staff();
  owner := st.role = 'dono';
  if not owner then v_barber := st.barber_id; end if;
  if p_to < p_from or p_to - p_from > 366 then perform app_private.err('PERIODO_INVALIDO', 'Período inválido (máx. 1 ano).'); end if;
  t0 := p_from::timestamp at time zone tz;
  t1 := (p_to + 1)::timestamp at time zone tz;
  for b in select id from public.barbers where active and (v_barber is null or id = v_barber) loop
    cap := cap + app_private.capacity_minutes(b.id, p_from, p_to);
  end loop;
  select coalesce(sum(duration_min), 0) into used from public.appointments
    where starts_at >= t0 and starts_at < t1 and status in ('pendente', 'confirmado', 'concluido') and (v_barber is null or barber_id = v_barber);

  with ap as (
    select a.*, sv.name as service_name from public.appointments a join public.services sv on sv.id = a.service_id
    where a.starts_at >= t0 and a.starts_at < t1 and (v_barber is null or a.barber_id = v_barber)
  ), pay as (
    select p.* from public.payments p
    where p.voided_at is null and p.paid_at >= t0 and p.paid_at < t1 and (v_barber is null or p.barber_id = v_barber)
  ), paid_by_appt as (
    select appointment_id, sum(amount_cents) as paid from public.payments where voided_at is null and appointment_id is not null group by 1
  )
  select json_build_object(
    'periodo', json_build_object('de', p_from, 'ate', p_to),
    'agendamentos', (select count(*) from ap),
    'por_status', (select coalesce(json_object_agg(status, n), '{}') from (select status, count(*) n from ap group by status) x),
    'cancelamentos', (select count(*) from ap where status = 'cancelado'),
    'faltas', (select count(*) from ap where status = 'falta'),
    'ocupacao', case when cap > 0 then round(used / cap, 4) else null end,
    'minutos_ocupados', used, 'minutos_disponiveis', cap,
    'clientes_total', (select count(*) from public.customers where anonymized_at is null),
    'clientes_novos', (select count(*) from public.customers where created_at >= t0 and created_at < t1 and anonymized_at is null),
    'servicos_top', (select coalesce(json_agg(x order by x.n desc), '[]') from
        (select service_name as nome, count(*) n from ap where status in ('pendente', 'confirmado', 'concluido') group by service_name order by n desc limit 6) x),
    'serie', (select coalesce(json_agg(x order by x.dia), '[]') from (
        select d::date as dia,
          (select count(*) from ap where (ap.starts_at at time zone tz)::date = d::date and ap.status in ('pendente', 'confirmado', 'concluido')) as atendimentos,
          case when owner then (select coalesce(sum(amount_cents), 0) from pay where (pay.paid_at at time zone tz)::date = d::date) end as recebido_cents
        from generate_series(p_from, p_to, interval '1 day') d) x),
    'financeiro', case when owner then json_build_object(
        'recebido_cents', (select coalesce(sum(amount_cents), 0) from pay),
        'agendado_cents', (select coalesce(sum(price_cents), 0) from ap where status in ('pendente', 'confirmado', 'concluido')),
        'pendente_cents', (select coalesce(sum(greatest(ap.price_cents - coalesce(pb.paid, 0), 0)), 0) from ap left join paid_by_appt pb on pb.appointment_id = ap.id where ap.status = 'concluido'),
        'despesas_cents', (select coalesce(sum(amount_cents), 0) from public.expenses where voided_at is null and spent_on between p_from and p_to),
        'por_metodo', (select coalesce(json_object_agg(method, v), '{}') from (select method, sum(amount_cents) v from pay group by method) x)
      ) end,
    'por_barbeiro', (select coalesce(json_agg(x), '[]') from (
        select br.id, br.name as nome,
          (select count(*) from ap where ap.barber_id = br.id and ap.status in ('pendente', 'confirmado', 'concluido')) as atendimentos,
          case when owner then (select coalesce(sum(amount_cents), 0) from pay where pay.barber_id = br.id) end as recebido_cents
        from public.barbers br where (v_barber is null or br.id = v_barber) order by br.sort, br.name) x)
  ) into res;
  return res;
end $$;

-- =====================================================================
-- Gatilhos: updated_at e trilha de auditoria de alterações diretas
-- =====================================================================
create function app_private.touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
create trigger t_appointments_touch before update on public.appointments for each row execute function app_private.touch();
create trigger t_settings_touch before update on public.settings for each row execute function app_private.touch();

create function app_private.audit_row() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare changed text[];
begin
  if tg_op = 'UPDATE' then
    select array_agg(key) into changed from jsonb_each(to_jsonb(new)) n
      where n.value is distinct from (to_jsonb(old) -> n.key);
  end if;
  insert into public.audit_log (actor, actor_kind, action, entity, entity_id, details)
  values (auth.uid(), case when auth.uid() is null then 'sistema' else 'equipe' end, lower(tg_op), tg_table_name,
    case when tg_op = 'DELETE' then (to_jsonb(old) ->> 'id')::uuid else (to_jsonb(new) ->> 'id')::uuid end,
    -- registra quais campos mudaram, nunca o conteúdo pessoal
    jsonb_build_object('campos', coalesce(to_jsonb(changed), '[]'::jsonb)));
  return coalesce(new, old);
end $$;

create trigger t_audit_services after insert or update or delete on public.services for each row execute function app_private.audit_row();
create trigger t_audit_barbers after insert or update or delete on public.barbers for each row execute function app_private.audit_row();
create trigger t_audit_blocks after insert or update or delete on public.time_blocks for each row execute function app_private.audit_row();
create trigger t_audit_customers after update on public.customers for each row execute function app_private.audit_row();
create trigger t_audit_expenses after insert or update on public.expenses for each row execute function app_private.audit_row();

create function app_private.audit_settings() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  insert into public.audit_log (actor, actor_kind, action, entity, details)
  values (auth.uid(), 'equipe', 'update', tg_table_name, '{}'::jsonb);
  return new;
end $$;
create trigger t_audit_settings after update on public.settings for each row execute function app_private.audit_settings();
create trigger t_audit_hours after update on public.business_hours for each statement execute function app_private.audit_settings();

-- =====================================================================
-- Segurança: RLS e permissões
-- =====================================================================
alter table public.settings enable row level security;
alter table public.business_hours enable row level security;
alter table public.barbers enable row level security;
alter table public.services enable row level security;
alter table public.barber_services enable row level security;
alter table public.barber_hours enable row level security;
alter table public.time_blocks enable row level security;
alter table public.staff enable row level security;
alter table public.customers enable row level security;
alter table public.appointments enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.audit_log enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- leitura pública do que aparece no site
grant select on public.settings, public.business_hours, public.barbers, public.services, public.barber_services to anon, authenticated;
create policy pub_settings on public.settings for select using (true);
create policy pub_hours on public.business_hours for select using (true);
create policy pub_barbers on public.barbers for select using (active or public.is_staff());
create policy pub_services on public.services for select using (active or public.is_staff());
create policy pub_barber_services on public.barber_services for select using (true);

-- escrita do dono no cadastro
grant update on public.settings to authenticated;
grant update on public.business_hours to authenticated;
grant insert, update, delete on public.barbers, public.services, public.barber_services, public.barber_hours to authenticated;
create policy own_settings on public.settings for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy own_hours on public.business_hours for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy own_barbers on public.barbers for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy own_services on public.services for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy own_barber_services on public.barber_services for all to authenticated using (public.is_owner()) with check (public.is_owner());

grant select on public.barber_hours to authenticated;
create policy staff_read_barber_hours on public.barber_hours for select to authenticated using (public.is_staff());
create policy own_barber_hours on public.barber_hours for all to authenticated
  using (public.is_owner() or barber_id = public.my_barber_id())
  with check (public.is_owner() or barber_id = public.my_barber_id());

grant select, insert, update, delete on public.time_blocks to authenticated;
create policy staff_read_blocks on public.time_blocks for select to authenticated using (public.is_staff());
create policy own_blocks on public.time_blocks for all to authenticated
  using (public.is_owner() or (barber_id is not null and barber_id = public.my_barber_id()))
  with check (public.is_owner() or (barber_id is not null and barber_id = public.my_barber_id()));

grant select on public.staff to authenticated;
create policy staff_read on public.staff for select to authenticated using (user_id = auth.uid() or public.is_owner());

grant select, insert, update on public.customers to authenticated;
create policy staff_customers_read on public.customers for select to authenticated using (public.is_staff());
create policy staff_customers_ins on public.customers for insert to authenticated with check (public.is_staff());
create policy staff_customers_upd on public.customers for update to authenticated using (public.is_staff() and anonymized_at is null) with check (public.is_staff());

-- agendamentos: leitura pela equipe (barbeiro vê a própria agenda); escrita só pelas funções acima
grant select on public.appointments to authenticated;
create policy staff_appointments_read on public.appointments for select to authenticated
  using (public.is_owner() or barber_id = public.my_barber_id());

grant select on public.payments, public.expenses to authenticated;
grant insert on public.expenses to authenticated;
create policy own_payments_read on public.payments for select to authenticated using (public.is_owner());
create policy own_expenses_read on public.expenses for select to authenticated using (public.is_owner());
create policy own_expenses_ins on public.expenses for insert to authenticated with check (public.is_owner());

grant select on public.audit_log to authenticated;
create policy own_audit_read on public.audit_log for select to authenticated using (public.is_owner());

-- funções: nada executável por padrão; liberação explícita
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema app_private from public, anon, authenticated;
grant execute on function public.is_staff(), public.is_owner(), public.my_barber_id() to anon, authenticated;
grant execute on function public.available_slots(uuid, date, uuid), public.available_days(uuid, uuid),
  public.book_appointment(uuid, timestamptz, text, text, uuid, text, text),
  public.get_booking(text), public.cancel_booking(text, text), public.reschedule_booking(text, timestamptz, uuid)
  to anon, authenticated;
grant execute on function
  public.staff_create_appointment(uuid, uuid, timestamptz, uuid, text, text, text, boolean, public.appt_status),
  public.staff_set_status(uuid, public.appt_status, text),
  public.staff_reschedule(uuid, timestamptz, uuid, uuid, boolean),
  public.staff_update_note(uuid, text),
  public.owner_delete_appointment(uuid),
  public.owner_record_payment(uuid, int, public.pay_method, text, timestamptz),
  public.owner_void_payment(uuid, text), public.owner_void_expense(uuid, text),
  public.owner_anonymize_customer(uuid),
  public.owner_set_staff(text, public.staff_role, uuid, text), public.owner_remove_staff(uuid),
  public.dashboard_stats(date, date, uuid)
  to authenticated;
-- novas funções criadas depois não ficam públicas por acidente
alter default privileges in schema public revoke execute on functions from public, anon;
