-- =====================================================================
-- P0 (auditoria de 16/10/2026): isolamento de clientes por barbeiro,
-- contagem de clientes no painel e troca de barbeiro com pagamento.
--
-- Migração ADITIVA: não apaga tabela, coluna nem dado. Reversão em
-- supabase/rollback/20261016000000_p0_isolamento.down.sql
--
-- Modelo de vínculo cliente ↔ barbeiro (sem tabela nova, sem duplicar cliente):
--   um cliente está no escopo do barbeiro B quando
--     (a) B cadastrou o cliente (customers.created_by_barber = B), ou
--     (b) existe algum agendamento do cliente com B (appointments.barber_id = B).
--   Um cliente pode pertencer a vários barbeiros. O dono vê todos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Quem cadastrou o cliente (preenchido pelo banco, nunca pelo navegador)
-- ---------------------------------------------------------------------
alter table public.customers
  add column if not exists created_by_barber uuid references public.barbers(id) on delete set null;
-- o barbeiro de quem está logado; nulo para o site público, para a fila e para o dono sem barbeiro
alter table public.customers alter column created_by_barber set default public.my_barber_id();

create index if not exists customers_created_by_barber_idx on public.customers (created_by_barber);
create index if not exists appointments_customer_barber_idx on public.appointments (customer_id, barber_id);

-- ---------------------------------------------------------------------
-- 2. Regra única de escopo, usada pelas funções do banco (SECURITY DEFINER
--    ignora RLS, então cada função precisa conferir por conta própria)
-- ---------------------------------------------------------------------
create or replace function app_private.customer_in_scope(st public.staff, p_customer uuid) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select st.role = 'dono'
      or (st.barber_id is not null and exists (
            select 1 from public.customers c
            where c.id = p_customer
              and (c.created_by_barber = st.barber_id
                   or exists (select 1 from public.appointments a
                              where a.customer_id = c.id and a.barber_id = st.barber_id))));
$$;
revoke execute on function app_private.customer_in_scope(public.staff, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. RLS de customers: substitui as três políticas permissivas antigas
--    (is_staff() liberava todos os clientes para qualquer barbeiro).
--    Trocadas dentro desta mesma transação: não há instante sem regra.
-- ---------------------------------------------------------------------
drop policy if exists staff_customers_read on public.customers;
drop policy if exists staff_customers_ins on public.customers;
drop policy if exists staff_customers_upd on public.customers;

create policy staff_customers_read on public.customers for select to authenticated using (
  public.is_owner()
  or (public.my_barber_id() is not null and (
        created_by_barber = public.my_barber_id()
        or exists (select 1 from public.appointments a
                   where a.customer_id = customers.id and a.barber_id = public.my_barber_id())))
);

create policy staff_customers_ins on public.customers for insert to authenticated with check (
  public.is_owner()
  or (public.is_staff() and public.my_barber_id() is not null and created_by_barber = public.my_barber_id())
);

create policy staff_customers_upd on public.customers for update to authenticated
using (
  anonymized_at is null and (
    public.is_owner()
    or (public.my_barber_id() is not null and (
          created_by_barber = public.my_barber_id()
          or exists (select 1 from public.appointments a
                     where a.customer_id = customers.id and a.barber_id = public.my_barber_id()))))
)
with check (
  public.is_owner()
  or (public.my_barber_id() is not null and (
        created_by_barber = public.my_barber_id()
        or exists (select 1 from public.appointments a
                   where a.customer_id = customers.id and a.barber_id = public.my_barber_id())))
);

-- Escrita direta só nos campos que a tela usa. Antes, o UPDATE valia para a
-- tabela inteira: dava para mexer em id, created_at e até anonymized_at,
-- pulando owner_anonymize_customer. O vínculo created_by_barber não é editável.
revoke insert, update on public.customers from authenticated;
grant insert (name, phone, email, notes) on public.customers to authenticated;
grant update (name, phone, email, notes) on public.customers to authenticated;

-- ---------------------------------------------------------------------
-- 4. Caminhos secundários que expõem dados de cliente pelo customer_id
-- ---------------------------------------------------------------------
-- assinaturas e resgates: visíveis quando o cliente é visível (a subconsulta passa pela RLS de customers)
drop policy if exists staff_subs_read on public.subscriptions;
create policy staff_subs_read on public.subscriptions for select to authenticated using (
  public.is_owner()
  or (public.is_staff() and exists (select 1 from public.customers c where c.id = subscriptions.customer_id))
);
drop policy if exists staff_loyalty_read on public.loyalty_redemptions;
create policy staff_loyalty_read on public.loyalty_redemptions for select to authenticated using (
  public.is_owner()
  or (public.is_staff() and exists (select 1 from public.customers c where c.id = loyalty_redemptions.customer_id))
);

-- fidelidade: mesma checagem de escopo; cliente fora do escopo = "não encontrado"
create or replace function public.staff_loyalty(p_customer uuid) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare st public.staff; s public.settings; v int;
begin
  st := app_private.require_staff();
  if not app_private.customer_in_scope(st, p_customer) then perform app_private.err('CLIENTE_INVALIDO', 'Cliente não encontrado.'); end if;
  select * into s from public.settings limit 1;
  v := app_private.loyalty_stamps(p_customer);
  return json_build_object('ativo', s.fidelidade_ativa, 'meta', s.fidelidade_meta, 'premio', s.fidelidade_premio,
    'selos', v, 'pode_resgatar', s.fidelidade_ativa and v >= s.fidelidade_meta,
    'resgates', (select count(*) from public.loyalty_redemptions where customer_id = p_customer));
end $$;

create or replace function public.staff_loyalty_redeem(p_customer uuid, p_note text default '') returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; s public.settings;
begin
  st := app_private.require_staff();
  if not app_private.customer_in_scope(st, p_customer) then perform app_private.err('CLIENTE_INVALIDO', 'Cliente não encontrado.'); end if;
  select * into s from public.settings limit 1;
  if not s.fidelidade_ativa then perform app_private.err('FIDELIDADE_DESATIVADA', 'Programa de fidelidade desativado.'); end if;
  if app_private.loyalty_stamps(p_customer) < s.fidelidade_meta then
    perform app_private.err('SELOS_INSUFICIENTES', 'O cliente ainda não completou o cartão.');
  end if;
  insert into public.loyalty_redemptions (customer_id, note) values (p_customer, left(coalesce(p_note, ''), 200));
  perform app_private.audit('fidelidade_resgate', 'customer', p_customer);
end $$;

-- agendamento pela equipe: escolher um cliente existente pelo ID exige que ele esteja no escopo.
-- Pelo telefone continua igual: o telefone é único, então o cliente que já existe é reaproveitado
-- (sem duplicar) e passa a ser atendido também por este barbeiro. É o atendimento legítimo de
-- quem chega na cadeira; fica registrado no agendamento e na auditoria.
create or replace function public.staff_create_appointment(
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
  elsif not exists (select 1 from public.customers where id = v_customer and anonymized_at is null)
        or not app_private.customer_in_scope(st, v_customer) then
    -- mesma resposta para "não existe" e "é de outro barbeiro": o ID não revela nada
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

-- ---------------------------------------------------------------------
-- 5. Painel: clientes_total e clientes_novos no escopo de quem pergunta.
--    Dono: total global (como antes). Barbeiro: só os clientes do escopo.
--    Todo o resto da função é idêntico à versão de 20261012000000_manuh_core.sql.
-- ---------------------------------------------------------------------
create or replace function public.dashboard_stats(p_from date, p_to date, p_barber uuid default null) returns json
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
  ), cli as (
    -- mesma regra da RLS de customers (app_private.customer_in_scope)
    select c.created_at from public.customers c
    where c.anonymized_at is null
      and (owner or (st.barber_id is not null and (
            c.created_by_barber = st.barber_id
            or exists (select 1 from public.appointments a2 where a2.customer_id = c.id and a2.barber_id = st.barber_id))))
  )
  select json_build_object(
    'periodo', json_build_object('de', p_from, 'ate', p_to),
    'agendamentos', (select count(*) from ap),
    'por_status', (select coalesce(json_object_agg(status, n), '{}') from (select status, count(*) n from ap group by status) x),
    'cancelamentos', (select count(*) from ap where status = 'cancelado'),
    'faltas', (select count(*) from ap where status = 'falta'),
    'ocupacao', case when cap > 0 then round(used / cap, 4) else null end,
    'minutos_ocupados', used, 'minutos_disponiveis', cap,
    'clientes_total', (select count(*) from cli),
    'clientes_novos', (select count(*) from cli where cli.created_at >= t0 and cli.created_at < t1),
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

-- ---------------------------------------------------------------------
-- 6. Troca de barbeiro com pagamento ativo: bloqueada no próprio banco.
--    Gatilho na tabela: cobre staff_reschedule, reschedule_booking (link do
--    cliente) e qualquer caminho futuro que altere appointments.barber_id.
--    Nada é movido nem estornado: o pagamento continua com quem atendeu/recebeu.
-- ---------------------------------------------------------------------
create or replace function app_private.appt_guard_barber_change() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  -- bloqueia quando sobraria pagamento ativo em nome de outro profissional.
  -- (Mover DE VOLTA para o barbeiro do pagamento é permitido: só corrige uma divergência antiga.)
  if new.barber_id is distinct from old.barber_id
     and exists (select 1 from public.payments p
                 where p.appointment_id = old.id and p.voided_at is null
                   and p.barber_id is distinct from new.barber_id) then
    perform app_private.err('TEM_PAGAMENTO_TROCA_BARBEIRO',
      'Este horário tem pagamento registrado com o profissional atual. Mantenha o profissional ou estorne o pagamento antes de trocar.');
  end if;
  return new;
end $$;
revoke execute on function app_private.appt_guard_barber_change() from public, anon, authenticated;

drop trigger if exists t_appointments_guard_barber on public.appointments;
create trigger t_appointments_guard_barber before update of barber_id on public.appointments
  for each row execute function app_private.appt_guard_barber_change();

-- Concorrência: um pagamento novo trava o agendamento (FOR SHARE) e confere o
-- barbeiro ATUAL. Se uma troca de barbeiro estiver em andamento, ele espera;
-- se ela já tiver sido gravada, o pagamento é recusado em vez de nascer no
-- barbeiro antigo. Pagamentos sem agendamento (clube, produtos) não são afetados.
create or replace function app_private.payment_guard_barber() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_barber uuid;
begin
  if new.appointment_id is null then return new; end if;
  select a.barber_id into v_barber from public.appointments a where a.id = new.appointment_id for share;
  if found and new.barber_id is distinct from v_barber then
    perform app_private.err('PAGAMENTO_BARBEIRO_DIVERGENTE',
      'O profissional deste horário acabou de mudar. Atualize a tela e registre o pagamento de novo.');
  end if;
  return new;
end $$;
revoke execute on function app_private.payment_guard_barber() from public, anon, authenticated;

drop trigger if exists t_payments_guard_barber on public.payments;
create trigger t_payments_guard_barber before insert or update of appointment_id, barber_id on public.payments
  for each row execute function app_private.payment_guard_barber();
