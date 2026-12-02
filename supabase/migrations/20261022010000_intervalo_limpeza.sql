-- Intervalo de limpeza: tempo reservado depois de cada atendimento (padrão 15 min),
-- antes do próximo cliente do mesmo profissional. Só muda a checagem de conflito;
-- agendamentos já existentes continuam válidos.

alter table public.settings
  add column if not exists buffer_min int not null default 15 check (buffer_min between 0 and 60);

create or replace function app_private.slot_problem(
  p_barber uuid, p_service uuid, p_start timestamptz, p_ignore uuid default null,
  p_public boolean default true, p_force boolean default false
) returns text
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  s public.settings;
  svc public.services;
  b public.barbers;
  v_end timestamptz;
  v_buf interval;
  tz text;
  local_day date;
begin
  select * into s from public.settings limit 1;
  tz := s.timezone;
  v_buf := make_interval(mins => s.buffer_min);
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
  -- o atendimento novo precisa caber com a limpeza depois dele, e os já marcados também precisam de limpeza
  if exists (
    select 1 from public.appointments a
    where a.barber_id = p_barber and a.status in ('pendente', 'confirmado', 'concluido')
      and (p_ignore is null or a.id <> p_ignore)
      and tstzrange(a.starts_at, a.ends_at + v_buf, '[)') && tstzrange(p_start, v_end + v_buf, '[)')
  ) then return 'HORARIO_INDISPONIVEL'; end if;
  return null;
end $$;
