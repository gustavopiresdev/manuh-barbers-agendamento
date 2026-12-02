-- =====================================================================
-- REVERSÃO de 20261018000000_equipe.sql
-- NÃO é migração automática. Rode manualmente, numa transação:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f supabase/rollback/20261018000000_equipe.down.sql
--
-- Desfaz: funções da equipe, limite, regras de acesso de desativados/encerrados,
-- permissões delegadas, escrita de horários só por função e a correção de folga.
-- PRESERVA os dados: as colunas novas de staff (situação, permissões, primeiros passos)
-- ficam no banco e são ignoradas pelo código antigo.
-- ATENÇÃO: depois da reversão, quem foi DESATIVADO ou ENCERRADO volta a ter acesso
-- (o código antigo não conhece essas situações). Remova esses acessos antes, se for o caso:
--   delete from public.staff where disabled_at is not null or ended_at is not null;
-- Também volta o comportamento antigo de "dia sem turno segue o horário da loja".
-- =====================================================================

drop trigger if exists t_staff_limit on public.staff;
drop function if exists app_private.staff_guard_limit();
drop function if exists app_private.team_limit();
drop function if exists public.team_create_member(uuid, uuid, text, text, uuid[], jsonb, jsonb);
drop function if exists public.team_user_by_email(text);
drop function if exists public.team_check_invite(text);
drop function if exists public.owner_team_member_email(uuid);
drop function if exists public.owner_team_end(uuid, text);
drop function if exists public.owner_team_enable(uuid);
drop function if exists public.owner_team_disable(uuid, text);
drop function if exists public.owner_team_set_perms(uuid, boolean, boolean, boolean);
drop function if exists public.owner_team_overview();
drop function if exists public.staff_onboarding_mark(text);
drop function if exists public.staff_update_my_profile(text, text, text);
drop function if exists public.staff_my_profile();
drop function if exists public.staff_remove_block(uuid);
drop function if exists public.staff_add_block(uuid, public.block_kind, timestamptz, timestamptz, text, boolean);
drop function if exists public.staff_set_hours(uuid, jsonb, boolean);
drop function if exists app_private.hours_conflicts(uuid, jsonb);
drop function if exists app_private.parse_hours(jsonb);

-- políticas e permissões originais (20261012000000_manuh_core.sql)
drop policy if exists own_blocks on public.time_blocks;
create policy own_blocks on public.time_blocks for all to authenticated
  using (public.is_owner() or (barber_id is not null and barber_id = public.my_barber_id()))
  with check (public.is_owner() or (barber_id is not null and barber_id = public.my_barber_id()));
grant insert, update, delete on public.barber_hours to authenticated;
create policy own_barber_hours on public.barber_hours for all to authenticated
  using (public.is_owner() or barber_id = public.my_barber_id())
  with check (public.is_owner() or barber_id = public.my_barber_id());

-- funções com o texto original (mesma assinatura: as permissões de execução continuam)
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

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.staff where user_id = auth.uid());
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'dono');
$$;

create or replace function public.my_barber_id() returns uuid
language sql stable security definer set search_path = public, extensions as $$
  select barber_id from public.staff where user_id = auth.uid();
$$;

create or replace function app_private.require_staff() returns public.staff
language plpgsql stable security definer set search_path = public, extensions as $$
declare st public.staff;
begin
  select * into st from public.staff where user_id = auth.uid();
  if st.user_id is null then perform app_private.err('SEM_PERMISSAO', 'Acesso restrito à equipe.'); end if;
  return st;
end $$;

create or replace function public.commission_statement(p_from date, p_to date, p_barber uuid default null) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare st public.staff; owner boolean; v_barber uuid := p_barber; tz text := app_private.tz(); res json;
begin
  st := app_private.require_staff();
  owner := st.role = 'dono';
  if not owner then
    v_barber := st.barber_id;  -- o parâmetro enviado pelo navegador é ignorado
    if v_barber is null then perform app_private.err('SEM_PROFISSIONAL', 'Seu acesso não está vinculado a um profissional.'); end if;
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

drop function if exists public.my_perm(text);
