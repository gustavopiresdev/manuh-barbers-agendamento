-- =====================================================================
-- MANUHBARBERS — fila de mensagens de WhatsApp (confirmação, cancelamento, lembrete)
--
-- O banco só ENFILEIRA. Quem envia é a Edge Function "whatsapp-dispatch", usando a API
-- oficial do WhatsApp (Meta Cloud API). Uma mensagem só é marcada como 'enviado' quando a
-- API devolve o identificador da mensagem. Sem credenciais, nada é enviado e nada é
-- marcado como enviado.
-- =====================================================================

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid references public.appointments(id) on delete cascade,
  kind text not null check (kind in ('confirmacao', 'cancelamento', 'lembrete')),
  to_phone text not null check (to_phone ~ '^[0-9]{10,15}$'),
  params jsonb not null default '{}',
  status text not null default 'pendente' check (status in ('pendente', 'processando', 'enviado', 'falhou')),
  attempts int not null default 0,
  provider_message_id text,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  locked_at timestamptz,
  sent_at timestamptz,
  unique (appointment_id, kind)
);
create index on public.notifications (status, created_at);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
create policy own_notifications_read on public.notifications for select to authenticated using (public.is_owner());

create function app_private.notif_params(a public.appointments) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'nome', split_part(c.name, ' ', 1),
    'servico', sv.name,
    'profissional', b.name,
    'data', to_char(a.starts_at at time zone s.timezone, 'DD/MM'),
    'hora', to_char(a.starts_at at time zone s.timezone, 'HH24:MI'),
    'barbearia', s.nome)
  from public.customers c, public.services sv, public.barbers b, public.settings s
  where c.id = a.customer_id and sv.id = a.service_id and b.id = a.barber_id;
$$;

create function app_private.enqueue_notification() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare s public.settings; v_phone text; v_kind text;
begin
  select * into s from public.settings limit 1;
  if not s.notif_whatsapp_confirmacao then return new; end if;
  select phone into v_phone from public.customers where id = new.customer_id and anonymized_at is null;
  if v_phone is null then return new; end if;
  if tg_op = 'INSERT' and new.status in ('pendente', 'confirmado') and new.starts_at > now() then
    v_kind := 'confirmacao';
  elsif tg_op = 'UPDATE' and new.status = 'cancelado' and old.status <> 'cancelado' and new.starts_at > now() then
    v_kind := 'cancelamento';
  else
    return new;
  end if;
  insert into public.notifications (appointment_id, kind, to_phone, params)
  values (new.id, v_kind, v_phone, app_private.notif_params(new))
  on conflict (appointment_id, kind) do nothing;
  return new;
end $$;
create trigger t_appointments_notify after insert or update of status on public.appointments
  for each row execute function app_private.enqueue_notification();

-- Lembretes: chamada periodicamente (pg_cron) — enfileira quem tem horário dentro da janela configurada.
create function public.enqueue_reminders() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare s public.settings; n int;
begin
  select * into s from public.settings limit 1;
  if not s.notif_whatsapp_lembrete then return 0; end if;
  insert into public.notifications (appointment_id, kind, to_phone, params)
  select a.id, 'lembrete', c.phone, app_private.notif_params(a)
  from public.appointments a join public.customers c on c.id = a.customer_id
  where a.status in ('pendente', 'confirmado') and c.phone is not null and c.anonymized_at is null
    and a.starts_at > now() and a.starts_at <= now() + make_interval(hours => s.notif_lembrete_horas)
  on conflict (appointment_id, kind) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Uso exclusivo da Edge Function (chave service_role): reserva um lote para envio.
create function public.notifications_claim(p_limit int default 20)
returns setof public.notifications
language sql volatile security definer set search_path = public, extensions as $$
  update public.notifications n set status = 'processando', locked_at = now(), attempts = n.attempts + 1
  where n.id in (
    select id from public.notifications
    where (status = 'pendente' or (status = 'processando' and locked_at < now() - interval '10 minutes'))
      and attempts < 5
    order by created_at
    limit greatest(1, least(p_limit, 100))
    for update skip locked)
  returning n.*;
$$;

create function public.notifications_result(p_id uuid, p_ok boolean, p_provider_id text, p_error text)
returns void
language sql volatile security definer set search_path = public, extensions as $$
  update public.notifications set
    status = case when p_ok and coalesce(p_provider_id, '') <> '' then 'enviado'
                  when attempts >= 5 then 'falhou' else 'pendente' end,
    provider_message_id = case when p_ok then p_provider_id else provider_message_id end,
    sent_at = case when p_ok and coalesce(p_provider_id, '') <> '' then now() else sent_at end,
    last_error = case when p_ok then '' else left(coalesce(p_error, 'erro desconhecido'), 500) end,
    locked_at = null
  where id = p_id;
$$;

revoke execute on function public.enqueue_reminders(), public.notifications_claim(int), public.notifications_result(uuid, boolean, text, text) from public, anon, authenticated;
revoke execute on function app_private.notif_params(public.appointments), app_private.enqueue_notification() from public, anon, authenticated;
grant execute on function public.enqueue_reminders(), public.notifications_claim(int), public.notifications_result(uuid, boolean, text, text) to service_role;
