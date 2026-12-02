-- =====================================================================
-- EQUIPE AUTÔNOMA (18/10/2026)
-- Cadastro de até 2 colaboradores pelo próprio painel, ciclo de vida do acesso,
-- permissões delegáveis, área individual (perfil, horários, folgas) e correção
-- dos dias de folga na agenda.
--
-- Migração ADITIVA: não apaga tabela, coluna nem dado. Reversão em
-- supabase/rollback/20261018000000_equipe.down.sql
--
-- Regras de produto (decididas aqui e documentadas em SISTEMA.md):
--   * Limite: 2 colaboradores (papel "barbeiro"). O proprietário não conta.
--   * Conta DESATIVADA continua ocupando a vaga (a reativação é garantida).
--     Conta com vínculo ENCERRADO libera a vaga; o histórico fica.
--   * Desativar/encerrar bloqueia todo acesso aos dados NO BANCO na hora,
--     mesmo que a pessoa ainda tenha uma sessão aberta.
--   * Encerrar exige que não haja agendamentos futuros: nada é transferido sozinho.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Correção da agenda: "dias sem turno = não atende"
--    Antes, um barbeiro com horário só na segunda continuava reservável nos
--    outros dias no horário da loja inteira (inclusive domingo).
--    Agora: sem nenhum turno cadastrado → segue o horário da barbearia;
--    com turnos cadastrados → só atende nos dias/turnos cadastrados.
-- ---------------------------------------------------------------------
create or replace function app_private.work_ranges(p_barber uuid, p_day date)
returns table (r_start timestamptz, r_end timestamptz)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  tz text := app_private.tz();
  dow int := extract(dow from p_day);
  bh record;
begin
  select * into bh from public.business_hours where weekday = dow;
  if bh is null or bh.closed then return; end if;
  if exists (select 1 from public.barber_hours where barber_id = p_barber) then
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

-- ---------------------------------------------------------------------
-- 2. Situação do acesso, permissões e primeiros passos
-- ---------------------------------------------------------------------
alter table public.staff
  add column if not exists invited_at timestamptz,
  add column if not exists disabled_at timestamptz,
  add column if not exists disabled_reason text not null default '' check (char_length(disabled_reason) <= 300),
  add column if not exists ended_at timestamptz,
  add column if not exists ended_reason text not null default '' check (char_length(ended_reason) <= 300),
  add column if not exists perm_perfil boolean not null default true,    -- editar o próprio perfil
  add column if not exists perm_horarios boolean not null default true,  -- horários, folgas e bloqueios próprios
  add column if not exists perm_ganhos boolean not null default true,    -- ver os próprios ganhos
  add column if not exists onboarding jsonb not null default '{}'::jsonb;

-- ---------------------------------------------------------------------
-- 3. Quem está ativo: desativado ou encerrado perde o acesso no banco na hora
-- ---------------------------------------------------------------------
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and disabled_at is null and ended_at is null);
$$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'dono' and disabled_at is null and ended_at is null);
$$;
create or replace function public.my_barber_id() returns uuid
language sql stable security definer set search_path = public, extensions as $$
  select barber_id from public.staff where user_id = auth.uid() and disabled_at is null and ended_at is null;
$$;
create or replace function app_private.require_staff() returns public.staff
language plpgsql stable security definer set search_path = public, extensions as $$
declare st public.staff;
begin
  select * into st from public.staff where user_id = auth.uid() and disabled_at is null and ended_at is null;
  if st.user_id is null then perform app_private.err('SEM_PERMISSAO', 'Acesso restrito à equipe.'); end if;
  return st;
end $$;

-- permissão delegada ao colaborador logado (o proprietário não passa por aqui)
create function public.my_perm(p text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select coalesce((
    select case p when 'perfil' then s.perm_perfil when 'horarios' then s.perm_horarios when 'ganhos' then s.perm_ganhos else false end
    from public.staff s where s.user_id = auth.uid() and s.disabled_at is null and s.ended_at is null), false);
$$;

-- ---------------------------------------------------------------------
-- 4. Limite de colaboradores — vale para QUALQUER caminho de escrita em staff
-- ---------------------------------------------------------------------
create function app_private.team_limit() returns int language sql immutable as $$ select 2 $$;

create function app_private.staff_guard_limit() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare n int;
begin
  if new.role = 'barbeiro' and new.ended_at is null
     and (tg_op = 'INSERT' or old.role <> 'barbeiro' or old.ended_at is not null) then
    -- serializa: dois cadastros ao mesmo tempo não passam juntos do limite
    perform pg_advisory_xact_lock(hashtext('manuh_limite_equipe'));
    select count(*) into n from public.staff
     where role = 'barbeiro' and ended_at is null and user_id <> new.user_id;
    if n >= app_private.team_limit() then
      perform app_private.err('LIMITE_EQUIPE', 'A equipe já tem o máximo de colaboradores do plano.');
    end if;
  end if;
  return new;
end $$;
create trigger t_staff_limit before insert or update of role, ended_at on public.staff
  for each row execute function app_private.staff_guard_limit();

-- ---------------------------------------------------------------------
-- 5. Horários: escrita só pela função (valida, avisa conflitos, é atômica)
-- ---------------------------------------------------------------------
revoke insert, update, delete on public.barber_hours from authenticated;
drop policy if exists own_barber_hours on public.barber_hours;

-- folgas e bloqueios próprios exigem a permissão de horários
drop policy if exists own_blocks on public.time_blocks;
create policy own_blocks on public.time_blocks for all to authenticated
  using (public.is_owner() or (barber_id is not null and barber_id = public.my_barber_id() and public.my_perm('horarios')))
  with check (public.is_owner() or (barber_id is not null and barber_id = public.my_barber_id() and public.my_perm('horarios')));

-- linhas [{weekday, starts, ends}] → validadas (formato, ordem, sobreposição, até 3 turnos/dia)
create function app_private.parse_hours(p_rows jsonb)
returns table (weekday int, starts time, ends time)
language plpgsql immutable as $$
declare x jsonb; w int; s time; e time; seen jsonb := '[]';
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then perform app_private.err('HORARIO_INVALIDO', 'Horários em formato inválido.'); end if;
  if jsonb_array_length(p_rows) > 21 then perform app_private.err('MUITOS_TURNOS', 'No máximo 3 turnos por dia.'); end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    begin
      w := (x->>'weekday')::int; s := (x->>'starts')::time; e := (x->>'ends')::time;
    exception when others then
      perform app_private.err('HORARIO_INVALIDO', 'Use horários no formato 09:00.');
    end;
    if w is null or w < 0 or w > 6 or s is null or e is null then perform app_private.err('HORARIO_INVALIDO', 'Dia ou horário inválido.'); end if;
    if s >= e then perform app_private.err('HORARIO_INVALIDO', 'Cada turno precisa terminar depois de começar.'); end if;
    seen := seen || jsonb_build_object('w', w, 's', s, 'e', e);
  end loop;
  if exists (select 1 from jsonb_array_elements(seen) a group by a->>'w' having count(*) > 3) then
    perform app_private.err('MUITOS_TURNOS', 'No máximo 3 turnos por dia.');
  end if;
  if exists (select 1 from jsonb_array_elements(seen) a group by a having count(*) > 1)
     or exists (select 1 from jsonb_array_elements(seen) a, jsonb_array_elements(seen) b
             where a <> b and a->>'w' = b->>'w' and (a->>'s')::time < (b->>'e')::time and (b->>'s')::time < (a->>'e')::time) then
    perform app_private.err('TURNOS_SOBREPOSTOS', 'Dois turnos do mesmo dia estão sobrepostos.');
  end if;
  return query select (a->>'w')::int, (a->>'s')::time, (a->>'e')::time from jsonb_array_elements(seen) a order by 1, 2;
end $$;

-- agendamentos futuros que ficariam fora do expediente com os turnos propostos
create function app_private.hours_conflicts(p_barber uuid, p_rows jsonb) returns json
language sql stable security definer set search_path = public, extensions as $$
  with tz as (select app_private.tz() as z),
  novos as (select * from app_private.parse_hours(p_rows)),
  ap as (
    select a.id, a.starts_at, a.ends_at, sv.name as servico, split_part(c.name, ' ', 1) as cliente,
           (a.starts_at at time zone tz.z) as ini, (a.ends_at at time zone tz.z) as fim
    from public.appointments a, tz, public.services sv, public.customers c
    where a.barber_id = p_barber and a.status in ('pendente', 'confirmado') and a.starts_at > now()
      and sv.id = a.service_id and c.id = a.customer_id
  )
  select coalesce(json_agg(json_build_object('id', ap.id, 'starts_at', ap.starts_at, 'servico', ap.servico, 'cliente', ap.cliente)
                           order by ap.starts_at), '[]')
  from ap
  where not exists (
    select 1 from public.business_hours bh
    where bh.weekday = extract(dow from ap.ini) and not bh.closed
      and (
        ((select count(*) from novos) = 0 and bh.opens <= ap.ini::time and bh.closes >= ap.fim::time)
        or exists (select 1 from novos n where n.weekday = bh.weekday
                     and greatest(n.starts, bh.opens) <= ap.ini::time and least(n.ends, bh.closes) >= ap.fim::time)
      )
      and ap.ini::date = ap.fim::date
  )
$$;

create function public.staff_set_hours(p_barber uuid, p_rows jsonb, p_confirm boolean default false) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; v_conf json;
begin
  st := app_private.require_staff();
  if st.role <> 'dono' then
    if st.barber_id is null or p_barber is distinct from st.barber_id then perform app_private.err('NAO_ENCONTRADO', 'Profissional não encontrado.'); end if;
    if not st.perm_horarios then perform app_private.err('SEM_PERMISSAO', 'O proprietário não liberou a alteração de horários.'); end if;
  end if;
  perform 1 from public.barbers where id = p_barber for update;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Profissional não encontrado.'); end if;
  v_conf := app_private.hours_conflicts(p_barber, p_rows);  -- também valida os turnos
  if json_array_length(v_conf) > 0 and not coalesce(p_confirm, false) then
    return json_build_object('salvo', false, 'conflitos', v_conf);
  end if;
  delete from public.barber_hours where barber_id = p_barber;
  insert into public.barber_hours (barber_id, weekday, starts, ends)
    select p_barber, h.weekday, h.starts, h.ends from app_private.parse_hours(p_rows) h;
  update public.staff set onboarding = onboarding || jsonb_build_object('horarios_at', now())
   where barber_id = p_barber and role = 'barbeiro' and ended_at is null;
  perform app_private.audit('horarios', 'barber', p_barber, jsonb_build_object('turnos', jsonb_array_length(p_rows), 'conflitos', json_array_length(v_conf)));
  -- os agendamentos em conflito NÃO são alterados: ficam na agenda para remarcar
  return json_build_object('salvo', true, 'conflitos', v_conf);
end $$;

-- folga/bloqueio com aviso de agendamentos atingidos (que continuam valendo)
create function public.staff_add_block(
  p_barber uuid, p_kind public.block_kind, p_starts timestamptz, p_ends timestamptz, p_note text default '', p_confirm boolean default false
) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; v_conf json; v_id uuid;
begin
  st := app_private.require_staff();
  if st.role <> 'dono' then
    if st.barber_id is null or p_barber is distinct from st.barber_id then perform app_private.err('NAO_ENCONTRADO', 'Profissional não encontrado.'); end if;
    if not st.perm_horarios then perform app_private.err('SEM_PERMISSAO', 'O proprietário não liberou a alteração de horários.'); end if;
  end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then perform app_private.err('DATA_INVALIDA', 'O fim precisa ser depois do início.'); end if;
  if p_ends - p_starts > interval '90 days' then perform app_private.err('DATA_INVALIDA', 'Um bloqueio pode ter no máximo 90 dias.'); end if;
  if p_ends < now() then perform app_private.err('DATA_INVALIDA', 'Esse período já passou.'); end if;
  select coalesce(json_agg(json_build_object('id', a.id, 'starts_at', a.starts_at, 'servico', sv.name, 'cliente', split_part(c.name, ' ', 1)) order by a.starts_at), '[]')
    into v_conf
  from public.appointments a join public.services sv on sv.id = a.service_id join public.customers c on c.id = a.customer_id
  where (p_barber is null or a.barber_id = p_barber) and a.status in ('pendente', 'confirmado')
    and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts, p_ends, '[)');
  if json_array_length(v_conf) > 0 and not coalesce(p_confirm, false) then
    return json_build_object('salvo', false, 'conflitos', v_conf);
  end if;
  insert into public.time_blocks (barber_id, kind, starts_at, ends_at, note)
  values (p_barber, p_kind, p_starts, p_ends, left(coalesce(p_note, ''), 200)) returning id into v_id;
  perform app_private.audit('bloqueio', 'time_block', v_id, jsonb_build_object('tipo', p_kind, 'conflitos', json_array_length(v_conf)));
  return json_build_object('salvo', true, 'id', v_id, 'conflitos', v_conf);
end $$;

create function public.staff_remove_block(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; b public.time_blocks;
begin
  st := app_private.require_staff();
  select * into b from public.time_blocks where id = p_id for update;
  if b.id is null or (st.role <> 'dono' and (b.barber_id is null or b.barber_id is distinct from st.barber_id)) then
    perform app_private.err('NAO_ENCONTRADO', 'Bloqueio não encontrado.');
  end if;
  if st.role <> 'dono' and not st.perm_horarios then perform app_private.err('SEM_PERMISSAO', 'O proprietário não liberou a alteração de horários.'); end if;
  delete from public.time_blocks where id = p_id;
  perform app_private.audit('bloqueio_removido', 'time_block', p_id);
end $$;

-- ---------------------------------------------------------------------
-- 6. Área individual: perfil, primeiros passos
-- ---------------------------------------------------------------------
create function public.staff_my_profile() returns json
language plpgsql stable security definer set search_path = public, auth, extensions as $$
declare st public.staff; b public.barbers; tz text := app_private.tz(); v_open boolean; v_serv int; v_hours int; res json;
begin
  st := app_private.require_staff();
  if st.barber_id is null then perform app_private.err('SEM_PROFISSIONAL', 'Seu acesso não está vinculado a um profissional.'); end if;
  select * into b from public.barbers where id = st.barber_id;
  select count(*) into v_serv from public.barber_services bs join public.services s on s.id = bs.service_id
   where bs.barber_id = b.id and s.active;
  select count(*) into v_hours from public.barber_hours where barber_id = b.id;
  -- agenda aberta: algum expediente nos próximos 14 dias e ao menos um serviço ativo
  select v_serv > 0 and exists (
    select 1 from generate_series((now() at time zone tz)::date, (now() at time zone tz)::date + 13, interval '1 day') d,
                  lateral app_private.work_ranges(b.id, d::date) w
    where w.r_end > now()) into v_open;
  select json_build_object(
    'user_id', st.user_id, 'role', st.role, 'display_name', st.display_name,
    'email', (select email from auth.users where id = st.user_id),
    'barber', json_build_object('id', b.id, 'name', b.name, 'bio', b.bio, 'photo_url', b.photo_url, 'active', b.active),
    'perms', json_build_object('perfil', st.role = 'dono' or st.perm_perfil, 'horarios', st.role = 'dono' or st.perm_horarios, 'ganhos', st.role = 'dono' or st.perm_ganhos),
    'checklist', json_build_array(
      json_build_object('item', 'perfil', 'feito', st.onboarding ? 'perfil_at'),
      json_build_object('item', 'dias', 'feito', st.onboarding ? 'horarios_at' and v_open),
      json_build_object('item', 'horarios', 'feito', st.onboarding ? 'horarios_at'),
      json_build_object('item', 'servicos', 'feito', st.onboarding ? 'servicos_at' and v_serv > 0),
      json_build_object('item', 'disponibilidade', 'feito', coalesce(v_open, false) and b.active),
      json_build_object('item', 'agenda', 'feito', st.onboarding ? 'agenda_at')),
    'segue_barbearia', v_hours = 0,
    'horarios', (select coalesce(json_agg(json_build_object('weekday', h.weekday, 'starts', to_char(h.starts, 'HH24:MI'), 'ends', to_char(h.ends, 'HH24:MI')) order by h.weekday, h.starts), '[]')
                 from public.barber_hours h where h.barber_id = b.id),
    'loja', (select json_agg(json_build_object('weekday', x.weekday, 'closed', x.closed, 'opens', to_char(x.opens, 'HH24:MI'), 'closes', to_char(x.closes, 'HH24:MI')) order by x.weekday)
             from public.business_hours x),
    'servicos', (select coalesce(json_agg(json_build_object('id', s.id, 'name', s.name, 'price_cents', s.price_cents, 'duration_min', s.duration_min,
                    'autorizado', exists (select 1 from public.barber_services bs where bs.barber_id = b.id and bs.service_id = s.id)) order by s.sort, s.name), '[]')
                 from public.services s where s.active),
    'bloqueios', (select coalesce(json_agg(json_build_object('id', t.id, 'kind', t.kind, 'starts_at', t.starts_at, 'ends_at', t.ends_at, 'note', t.note, 'geral', t.barber_id is null) order by t.starts_at), '[]')
                  from public.time_blocks t where (t.barber_id = b.id or t.barber_id is null) and t.ends_at > now()),
    'proximos', (select coalesce(json_agg(x order by x.starts_at), '[]') from (
                   select a.id, a.starts_at, a.status, sv.name as servico, split_part(c.name, ' ', 1) as cliente
                   from public.appointments a join public.services sv on sv.id = a.service_id join public.customers c on c.id = a.customer_id
                   where a.barber_id = b.id and a.starts_at > now() and a.status in ('pendente', 'confirmado')
                   order by a.starts_at limit 5) x)
  ) into res;
  return res;
end $$;

create function public.staff_update_my_profile(p_display_name text, p_bio text, p_photo_url text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; v_name text := btrim(coalesce(p_display_name, '')); v_photo text := btrim(coalesce(p_photo_url, ''));
begin
  st := app_private.require_staff();
  if st.barber_id is null then perform app_private.err('SEM_PROFISSIONAL', 'Seu acesso não está vinculado a um profissional.'); end if;
  if st.role <> 'dono' and not st.perm_perfil then perform app_private.err('SEM_PERMISSAO', 'O proprietário não liberou a edição do perfil.'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then perform app_private.err('NOME_INVALIDO', 'Nome entre 2 e 80 letras.'); end if;
  if char_length(coalesce(p_bio, '')) > 400 then perform app_private.err('TEXTO_LONGO', 'A apresentação pode ter até 400 caracteres.'); end if;
  if v_photo <> '' and (v_photo !~ '^https://[^\s]+$' or char_length(v_photo) > 500) then
    perform app_private.err('FOTO_INVALIDA', 'Use um endereço de imagem que comece com https://');
  end if;
  update public.staff set display_name = v_name, onboarding = onboarding || jsonb_build_object('perfil_at', now()) where user_id = st.user_id;
  update public.barbers set bio = btrim(coalesce(p_bio, '')), photo_url = v_photo where id = st.barber_id;
  perform app_private.audit('perfil', 'barber', st.barber_id);
end $$;

create function public.staff_onboarding_mark(p_item text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff;
begin
  st := app_private.require_staff();
  if p_item not in ('servicos', 'agenda') then perform app_private.err('DADOS', 'Item inválido.'); end if;
  update public.staff set onboarding = onboarding || jsonb_build_object(p_item || '_at', now())
   where user_id = st.user_id and not (onboarding ? (p_item || '_at'));
end $$;

-- ---------------------------------------------------------------------
-- 7. Proprietário: visão da equipe e ciclo de vida
-- ---------------------------------------------------------------------
create function public.owner_team_overview() returns json
language plpgsql stable security definer set search_path = public, auth, extensions as $$
declare res json;
begin
  perform app_private.require_owner();
  select json_build_object(
    'limite', app_private.team_limit(),
    'usados', (select count(*) from public.staff where role = 'barbeiro' and ended_at is null),
    'membros', (select coalesce(json_agg(m order by m.encerrado, m.nome), '[]') from (
      select s.user_id, u.email, coalesce(nullif(s.display_name, ''), b.name) as nome, s.barber_id,
        b.name as barber_name, b.photo_url, b.active as no_site,
        case when s.ended_at is not null then 'encerrado'
             when s.disabled_at is not null then 'desativado'
             when u.last_sign_in_at is null then 'convite_pendente'
             else 'ativo' end as status,
        s.ended_at is not null as encerrado,
        coalesce(s.invited_at, s.created_at) as convidado_em, u.last_sign_in_at as ultimo_acesso,
        s.disabled_at, s.disabled_reason, s.ended_at, s.ended_reason,
        json_build_object('perfil', s.perm_perfil, 'horarios', s.perm_horarios, 'ganhos', s.perm_ganhos) as perms,
        (select count(*) from public.barber_services bs where bs.barber_id = s.barber_id) as servicos,
        (select count(*) from public.barber_hours h where h.barber_id = s.barber_id) as turnos,
        (select count(*) from jsonb_object_keys(s.onboarding)) as passos,
        (select count(*) from public.appointments a where a.barber_id = s.barber_id and a.starts_at > now() and a.status in ('pendente', 'confirmado')) as futuros,
        (select json_build_object('starts_at', a.starts_at, 'servico', sv.name) from public.appointments a join public.services sv on sv.id = a.service_id
          where a.barber_id = s.barber_id and a.starts_at > now() and a.status in ('pendente', 'confirmado') order by a.starts_at limit 1) as proximo
      from public.staff s
      left join auth.users u on u.id = s.user_id
      left join public.barbers b on b.id = s.barber_id
      where s.role = 'barbeiro') m)
  ) into res;
  return res;
end $$;

create function public.owner_team_set_perms(p_user uuid, p_perfil boolean, p_horarios boolean, p_ganhos boolean) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  update public.staff set perm_perfil = coalesce(p_perfil, perm_perfil), perm_horarios = coalesce(p_horarios, perm_horarios),
                          perm_ganhos = coalesce(p_ganhos, perm_ganhos)
   where user_id = p_user and role = 'barbeiro' and ended_at is null;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Colaborador não encontrado.'); end if;
  perform app_private.audit('equipe_permissoes', 'staff', p_user, jsonb_build_object('perfil', p_perfil, 'horarios', p_horarios, 'ganhos', p_ganhos));
end $$;

create function public.owner_team_disable(p_user uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  if p_user = auth.uid() then perform app_private.err('NAO_REMOVA_A_SI', 'Você não pode desativar o próprio acesso.'); end if;
  update public.staff set disabled_at = now(), disabled_reason = left(btrim(coalesce(p_reason, '')), 300)
   where user_id = p_user and role = 'barbeiro' and ended_at is null and disabled_at is null;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Colaborador não encontrado ou já desativado.'); end if;
  perform app_private.audit('equipe_desativado', 'staff', p_user, jsonb_build_object('motivo', p_reason));
end $$;

create function public.owner_team_enable(p_user uuid) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  update public.staff set disabled_at = null, disabled_reason = ''
   where user_id = p_user and role = 'barbeiro' and ended_at is null and disabled_at is not null;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Colaborador não encontrado, ativo ou com vínculo encerrado.'); end if;
  perform app_private.audit('equipe_reativado', 'staff', p_user);
end $$;

create function public.owner_team_end(p_user uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare st public.staff; n int;
begin
  perform app_private.require_owner();
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app_private.err('MOTIVO_OBRIGATORIO', 'Informe o motivo.'); end if;
  select * into st from public.staff where user_id = p_user and role = 'barbeiro' and ended_at is null for update;
  if st.user_id is null then perform app_private.err('NAO_ENCONTRADO', 'Colaborador não encontrado ou já encerrado.'); end if;
  select count(*) into n from public.appointments
   where barber_id = st.barber_id and starts_at > now() and status in ('pendente', 'confirmado');
  if n > 0 then
    perform app_private.err('TEM_AGENDAMENTOS_FUTUROS', 'Remarque ou cancele os agendamentos futuros deste profissional antes de encerrar.');
  end if;
  update public.staff set ended_at = now(), ended_reason = left(btrim(p_reason), 300), disabled_at = coalesce(disabled_at, now())
   where user_id = p_user;
  update public.barbers set active = false where id = st.barber_id;  -- sai do site; histórico fica
  perform app_private.audit('equipe_encerrado', 'staff', p_user, jsonb_build_object('motivo', p_reason));
end $$;

-- e-mail e situação de um colaborador (para reenviar convite)
create function public.owner_team_member_email(p_user uuid) returns json
language plpgsql stable security definer set search_path = public, auth, extensions as $$
declare r json;
begin
  perform app_private.require_owner();
  select json_build_object('email', u.email, 'primeiro_acesso_feito', u.last_sign_in_at is not null,
                           'encerrado', s.ended_at is not null, 'desativado', s.disabled_at is not null)
    into r
  from public.staff s join auth.users u on u.id = s.user_id
  where s.user_id = p_user and s.role = 'barbeiro';
  if r is null then perform app_private.err('NAO_ENCONTRADO', 'Colaborador não encontrado.'); end if;
  return r;
end $$;

-- verificação antes do convite (chamada com o login do proprietário)
create function public.team_check_invite(p_email text) returns json
language plpgsql stable security definer set search_path = public, auth, extensions as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); n int;
begin
  perform app_private.require_owner();
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 120 then perform app_private.err('EMAIL_INVALIDO', 'E-mail inválido.'); end if;
  if exists (select 1 from public.staff s join auth.users u on u.id = s.user_id where lower(u.email) = v_email and s.ended_at is null) then
    perform app_private.err('JA_NA_EQUIPE', 'Este e-mail já tem acesso à equipe.');
  end if;
  select count(*) into n from public.staff where role = 'barbeiro' and ended_at is null;
  if n >= app_private.team_limit() then perform app_private.err('LIMITE_EQUIPE', 'A equipe já tem o máximo de colaboradores do plano.'); end if;
  return json_build_object('ok', true, 'vagas', app_private.team_limit() - n);
end $$;

-- ---------------------------------------------------------------------
-- 8. Só para o servidor (Edge Function com service_role): cria o colaborador
--    já vinculado ao usuário que o Supabase Auth acabou de convidar.
-- ---------------------------------------------------------------------
create function public.team_user_by_email(p_email text) returns json
language sql stable security definer set search_path = public, auth, extensions as $$
  select json_build_object('id', u.id, 'confirmado', u.email_confirmed_at is not null, 'acessou', u.last_sign_in_at is not null,
                           'na_equipe', exists (select 1 from public.staff s where s.user_id = u.id and s.ended_at is null))
  from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1
$$;

create function public.team_create_member(
  p_owner uuid, p_user uuid, p_name text, p_bio text, p_services uuid[], p_hours jsonb, p_perms jsonb
) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare v_barber uuid; v_name text := btrim(coalesce(p_name, '')); old public.staff;
begin
  -- quem pediu precisa ser proprietário ativo (o servidor confirmou a identidade pelo token)
  if not exists (select 1 from public.staff where user_id = p_owner and role = 'dono' and disabled_at is null and ended_at is null) then
    perform app_private.err('SEM_PERMISSAO', 'Apenas o proprietário cadastra colaboradores.');
  end if;
  if p_user is null or not exists (select 1 from auth.users where id = p_user) then perform app_private.err('USUARIO_NAO_EXISTE', 'Login não encontrado.'); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then perform app_private.err('NOME_INVALIDO', 'Nome entre 2 e 80 letras.'); end if;
  if char_length(coalesce(p_bio, '')) > 400 then perform app_private.err('TEXTO_LONGO', 'A apresentação pode ter até 400 caracteres.'); end if;
  select * into old from public.staff where user_id = p_user;
  if old.user_id is not null and old.ended_at is null then perform app_private.err('JA_NA_EQUIPE', 'Este login já tem acesso à equipe.'); end if;
  if exists (select 1 from unnest(coalesce(p_services, '{}')) x where not exists (select 1 from public.services s where s.id = x)) then
    perform app_private.err('SERVICO_INDISPONIVEL', 'Serviço não encontrado.');
  end if;
  perform 1 from app_private.parse_hours(coalesce(p_hours, '[]'::jsonb));  -- valida antes de gravar
  insert into public.barbers (name, bio, active, sort)
  values (v_name, btrim(coalesce(p_bio, '')), true, coalesce((select max(sort) + 1 from public.barbers), 0))
  returning id into v_barber;
  insert into public.barber_services (barber_id, service_id) select v_barber, x from unnest(coalesce(p_services, '{}')) x;
  insert into public.barber_hours (barber_id, weekday, starts, ends)
    select v_barber, h.weekday, h.starts, h.ends from app_private.parse_hours(coalesce(p_hours, '[]'::jsonb)) h;
  -- o gatilho t_staff_limit garante o limite também aqui (inclusive em pedidos simultâneos)
  insert into public.staff (user_id, role, barber_id, display_name, invited_at, perm_perfil, perm_horarios, perm_ganhos, onboarding)
  values (p_user, 'barbeiro', v_barber, v_name, now(),
          coalesce((p_perms->>'perfil')::boolean, true), coalesce((p_perms->>'horarios')::boolean, true), coalesce((p_perms->>'ganhos')::boolean, true),
          case when jsonb_array_length(coalesce(p_hours, '[]'::jsonb)) > 0 then jsonb_build_object('horarios_at', now()) else '{}'::jsonb end)
  on conflict (user_id) do update set role = 'barbeiro', barber_id = excluded.barber_id, display_name = excluded.display_name,
    invited_at = excluded.invited_at, disabled_at = null, disabled_reason = '', ended_at = null, ended_reason = '',
    perm_perfil = excluded.perm_perfil, perm_horarios = excluded.perm_horarios, perm_ganhos = excluded.perm_ganhos,
    onboarding = excluded.onboarding;
  insert into public.audit_log (actor, actor_kind, action, entity, entity_id, details)
  values (p_owner, 'equipe', 'equipe_convite', 'staff', p_user, jsonb_build_object('profissional', v_barber, 'nome', v_name));
  return json_build_object('barber_id', v_barber);
end $$;

-- ---------------------------------------------------------------------
-- 8b. Ganhos do colaborador respeitam a permissão "ver os próprios ganhos".
--     Texto idêntico ao de 20261017000000_remuneracao.sql, só com a checagem nova.
-- ---------------------------------------------------------------------
create or replace function public.commission_statement(p_from date, p_to date, p_barber uuid default null) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare st public.staff; owner boolean; v_barber uuid := p_barber; tz text := app_private.tz(); res json;
begin
  st := app_private.require_staff();
  owner := st.role = 'dono';
  if not owner then
    v_barber := st.barber_id;  -- o parâmetro enviado pelo navegador é ignorado
    if v_barber is null then perform app_private.err('SEM_PROFISSIONAL', 'Seu acesso não está vinculado a um profissional.'); end if;
    if not st.perm_ganhos then perform app_private.err('SEM_PERMISSAO', 'O proprietário não liberou a consulta de ganhos.'); end if;
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    perform app_private.err('PERIODO_INVALIDO', 'Período inválido (máx. 1 ano).');
  end if;

  with ln as (select * from app_private.commission_lines(p_from, p_to, v_barber)),
  lg as (select l.*, case when l.kind = 'apuracao' then l.appointment_day else (l.created_at at time zone tz)::date end as dia
         from app_private.commission_ledger(v_barber) l),
  po as (select p.* from public.commission_payouts p where v_barber is null or p.barber_id = v_barber),
  br as (select b.id, b.name, b.active from public.barbers b
         where (v_barber is null and (b.active or exists (select 1 from lg where lg.barber_id = b.id)))
            or b.id = v_barber)
  select json_build_object(
    'base_mode', (select comissao_base from public.settings limit 1),
    'periodo', json_build_object('de', p_from, 'ate', p_to),
    'profissionais', (select coalesce(json_agg(x order by x.nome), '[]') from (
      select br.id, br.name as nome, br.active as ativo,
        (select count(*) from ln where ln.barber_id = br.id and ln.status = 'concluido') as concluidos,
        (select coalesce(sum(price_cents), 0) from ln where ln.barber_id = br.id and ln.status = 'concluido') as servicos_cents,
        (select coalesce(sum(amount_cents), 0) from ln where ln.barber_id = br.id and ln.state = 'estimado') as estimado_cents,
        (select coalesce(sum(amount_cents), 0) from ln where ln.barber_id = br.id and ln.state = 'calculado') as calculado_cents,
        (select count(*) from ln where ln.barber_id = br.id and ln.state = 'calculado') as a_aprovar,
        (select count(*) from ln where ln.barber_id = br.id and ln.state in ('sem_regra', 'indefinido') and ln.status = 'concluido') as pendentes_definicao,
        (select coalesce(sum(amount_cents), 0) from lg where lg.barber_id = br.id and lg.dia between p_from and p_to) as aprovado_periodo_cents,
        (select coalesce(sum(amount_cents), 0) from po where po.barber_id = br.id and po.voided_at is null and po.paid_on between p_from and p_to) as pago_periodo_cents,
        (select coalesce(sum(amount_cents), 0) from lg where lg.barber_id = br.id) as aprovado_total_cents,
        (select coalesce(sum(amount_cents), 0) from po where po.barber_id = br.id and po.voided_at is null) as pago_total_cents,
        (select coalesce(sum(amount_cents), 0) from lg where lg.barber_id = br.id)
          - (select coalesce(sum(amount_cents), 0) from po where po.barber_id = br.id and po.voided_at is null) as saldo_cents
      from br) x),
    'linhas', (select coalesce(json_agg(ln order by ln.starts_at desc), '[]') from ln),
    'lancamentos', (select coalesce(json_agg(lg order by lg.created_at desc), '[]') from lg where lg.dia between p_from and p_to),
    'repasses', (select coalesce(json_agg(json_build_object('id', po.id, 'barber_id', po.barber_id, 'amount_cents', po.amount_cents,
                    'paid_on', po.paid_on, 'period_from', po.period_from, 'period_to', po.period_to, 'method', po.method,
                    'reference', po.reference, 'note', po.note, 'created_at', po.created_at, 'voided_at', po.voided_at,
                    'void_reason', po.void_reason) order by po.paid_on desc, po.created_at desc), '[]')
                 from po where po.paid_on between p_from and p_to),
    'regras', (select coalesce(json_agg(r order by r.barber_id, r.service_id nulls first, r.valid_from desc, r.created_at desc), '[]')
               from (select r.id, r.barber_id, r.service_id, sv.name as service_name, r.kind, r.percent_bp, r.fixed_cents,
                            r.valid_from, r.note, r.created_at, r.revoked_at, r.revoke_reason
                     from public.commission_rules r left join public.services sv on sv.id = r.service_id
                     where v_barber is null or r.barber_id = v_barber) r),
    'alertas', case when owner then (select coalesce(json_agg(a), '[]') from (
        select 'base_indefinida' as tipo, count(*) as n from ln
          where ln.state = 'indefinido' having count(*) > 0
        union all select 'sem_regra', count(*) from ln where ln.state = 'sem_regra' and ln.status = 'concluido' having count(*) > 0
        union all select 'a_aprovar', count(*) from ln where ln.state = 'calculado' having count(*) > 0
        union all select 'divergente', count(*) from ln where ln.divergente having count(*) > 0
        union all select 'pagamento_incompleto', count(*) from ln
          where ln.status = 'concluido' and ln.paid_cents < ln.price_cents having count(*) > 0
        union all select 'pago_acima_do_preco', count(*) from ln
          where ln.status = 'concluido' and ln.paid_cents > ln.price_cents having count(*) > 0
        union all select 'saldo_negativo', count(*) from (
            select lg.barber_id from lg group by lg.barber_id
            having sum(lg.amount_cents) < coalesce((select sum(po.amount_cents) from po where po.barber_id = lg.barber_id and po.voided_at is null), 0)) s
          having count(*) > 0
        union all select 'pagamento_cliente_divergente', count(*) from public.payments p join public.appointments a on a.id = p.appointment_id
          where p.voided_at is null and p.barber_id is distinct from a.barber_id and (v_barber is null or a.barber_id = v_barber) having count(*) > 0
      ) a) else '[]'::json end
  ) into res;
  return res;
end $$;

-- ---------------------------------------------------------------------
-- 9. Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on all functions in schema app_private from public, anon, authenticated;
revoke execute on function
  public.my_perm(text), public.staff_set_hours(uuid, jsonb, boolean),
  public.staff_add_block(uuid, public.block_kind, timestamptz, timestamptz, text, boolean), public.staff_remove_block(uuid),
  public.staff_my_profile(), public.staff_update_my_profile(text, text, text), public.staff_onboarding_mark(text),
  public.owner_team_overview(), public.owner_team_set_perms(uuid, boolean, boolean, boolean),
  public.owner_team_disable(uuid, text), public.owner_team_enable(uuid), public.owner_team_end(uuid, text),
  public.owner_team_member_email(uuid), public.team_check_invite(text),
  public.team_user_by_email(text), public.team_create_member(uuid, uuid, text, text, uuid[], jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.my_perm(text), public.staff_set_hours(uuid, jsonb, boolean),
  public.staff_add_block(uuid, public.block_kind, timestamptz, timestamptz, text, boolean), public.staff_remove_block(uuid),
  public.staff_my_profile(), public.staff_update_my_profile(text, text, text), public.staff_onboarding_mark(text),
  public.owner_team_overview(), public.owner_team_set_perms(uuid, boolean, boolean, boolean),
  public.owner_team_disable(uuid, text), public.owner_team_enable(uuid), public.owner_team_end(uuid, text),
  public.owner_team_member_email(uuid), public.team_check_invite(text)
  to authenticated;
grant execute on function public.team_user_by_email(text), public.team_create_member(uuid, uuid, text, text, uuid[], jsonb, jsonb)
  to service_role;
