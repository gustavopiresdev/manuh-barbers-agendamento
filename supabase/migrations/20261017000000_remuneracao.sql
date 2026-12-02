-- =====================================================================
-- REMUNERAÇÃO DOS PROFISSIONAIS (Operação Titã, 17/10/2026)
--
-- Migração ADITIVA: não apaga tabela, coluna nem dado. Reversão em
-- supabase/rollback/20261017000000_remuneracao.down.sql
--
-- Conceitos (cada um com uma origem única; nada é contado duas vezes):
--   pagamento do cliente  → public.payments (já existia; NÃO é alterado aqui)
--   regra de remuneração  → public.commission_rules (versões imutáveis, com vigência)
--   valor estimado/calculado → calculado na hora, a partir de agendamentos + regras (não é gravado)
--   valor aprovado        → public.commission_entries (livro imutável: apuração, ajuste, estorno)
--   repasse ao profissional → public.commission_payouts (registro manual; não movimenta dinheiro)
--   saldo a repassar      → soma do livro − repasses ativos
-- A comissão NUNCA vira entrada de caixa: payments continua sendo só dinheiro de cliente.
--
-- Fórmulas (iguais às de src/lib/sys/remuneracao.ts; casos em tests/fixtures/remuneracao-casos.json):
--   percentual: (base × pontos-base + 5000) / 10000, em inteiros (meio centavo arredonda para cima)
--   fixo:       valor fixo por atendimento concluído
--   base:       definida pelo proprietário em settings.comissao_base
--               'preco_servico'  = appointments.price_cents (preço registrado no agendamento)
--               'valor_recebido' = soma dos pagamentos ativos do atendimento
--               null             = não definida → nada pode ser aprovado (só estimativas)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Brecha encontrada na inspeção: barbers.commission_pct era legível por
--    qualquer visitante (anon) e por qualquer barbeiro. A tabela continua
--    pública (o site precisa de nome/foto), mas só nestas colunas.
-- ---------------------------------------------------------------------
revoke select on public.barbers from anon, authenticated;
grant select (id, name, bio, photo_url, active, sort, created_at) on public.barbers to anon, authenticated;
comment on column public.barbers.commission_pct is
  'DESCONTINUADA em 20261017: substituída por public.commission_rules. Mantida só para não perder dados.';

-- ---------------------------------------------------------------------
-- 1. Base de cálculo (decisão comercial do proprietário; começa indefinida)
-- ---------------------------------------------------------------------
alter table public.settings
  add column if not exists comissao_base text check (comissao_base in ('preco_servico', 'valor_recebido'));

-- ---------------------------------------------------------------------
-- 2. Regras (cada linha é uma versão; nunca é alterada, só revogada)
-- ---------------------------------------------------------------------
create table public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers(id) on delete restrict,
  service_id uuid references public.services(id) on delete restrict, -- null = todos os serviços
  kind text not null check (kind in ('percentual', 'fixo')),
  percent_bp int check (percent_bp between 0 and 10000),            -- 1% = 100
  fixed_cents int check (fixed_cents between 0 and 10000000),
  valid_from date not null check (valid_from >= date '2000-01-01'),
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default clock_timestamp(), -- ordem real, mesmo dentro de uma transação
  created_by uuid default auth.uid(),
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text not null default '' check (char_length(revoke_reason) <= 300),
  check ((kind = 'percentual' and percent_bp is not null and fixed_cents is null)
      or (kind = 'fixo' and fixed_cents is not null and percent_bp is null))
);
-- duas regras ativas para o mesmo profissional, serviço e vigência seriam incompatíveis
create unique index commission_rules_uma_ativa on public.commission_rules
  (barber_id, coalesce(service_id, '00000000-0000-0000-0000-000000000000'::uuid), valid_from)
  where revoked_at is null;
create index commission_rules_busca on public.commission_rules (barber_id, valid_from desc) where revoked_at is null;

-- ---------------------------------------------------------------------
-- 3. Livro de remunerações (imutável)
-- ---------------------------------------------------------------------
create table public.commission_entries (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers(id) on delete restrict,
  kind text not null check (kind in ('apuracao', 'ajuste', 'reversao')),
  -- fotografia do atendimento no momento da apuração
  appointment_id uuid references public.appointments(id) on delete restrict,
  appointment_day date,
  service_id uuid references public.services(id) on delete restrict,
  service_name text,
  price_cents int,
  paid_cents int,
  base_mode text check (base_mode in ('preco_servico', 'valor_recebido')),
  base_cents int check (base_cents >= 0),
  -- fotografia da regra
  rule_id uuid references public.commission_rules(id) on delete restrict,
  rule_kind text check (rule_kind in ('percentual', 'fixo')),
  percent_bp int,
  fixed_cents int,
  amount_cents int not null,
  -- estornos e ajustes
  reverses_id uuid references public.commission_entries(id) on delete restrict,
  reversed_at timestamptz,
  reason text not null default '' check (char_length(reason) <= 300),
  request_key uuid unique,
  created_at timestamptz not null default clock_timestamp(), -- ordem real, mesmo dentro de uma transação
  created_by uuid default auth.uid(),
  check (kind <> 'apuracao' or (appointment_id is not null and rule_id is not null and base_mode is not null
                                and base_cents is not null and amount_cents >= 0)),
  check (kind <> 'reversao' or (reverses_id is not null and amount_cents <= 0 and char_length(btrim(reason)) >= 3)),
  check (kind <> 'ajuste' or (amount_cents <> 0 and appointment_id is null and char_length(btrim(reason)) >= 3)),
  check (abs(amount_cents) <= 10000000)
);
-- uma apuração ativa por atendimento; um estorno por apuração
create unique index commission_entries_uma_apuracao on public.commission_entries (appointment_id)
  where kind = 'apuracao' and reversed_at is null;
create unique index commission_entries_um_estorno on public.commission_entries (reverses_id) where kind = 'reversao';
create index commission_entries_barbeiro on public.commission_entries (barber_id, created_at);

-- ---------------------------------------------------------------------
-- 4. Repasses ao profissional (registro manual; não comprova transferência)
-- ---------------------------------------------------------------------
create table public.commission_payouts (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers(id) on delete restrict,
  amount_cents int not null check (amount_cents > 0 and amount_cents <= 10000000),
  paid_on date not null,
  period_from date,
  period_to date,
  method public.pay_method,
  reference text not null default '' check (char_length(reference) <= 120),
  note text not null default '' check (char_length(note) <= 300),
  request_key uuid not null unique,
  created_at timestamptz not null default clock_timestamp(), -- ordem real, mesmo dentro de uma transação
  created_by uuid default auth.uid(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text not null default '' check (char_length(void_reason) <= 300),
  check (period_from is null or period_to is null or period_from <= period_to)
);
create index commission_payouts_barbeiro on public.commission_payouts (barber_id, paid_on desc);

-- ---------------------------------------------------------------------
-- 5. Imutabilidade (vale até para quem tem acesso total ao banco)
-- ---------------------------------------------------------------------
create function app_private.guard_rules() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if tg_op = 'DELETE' then perform app_private.err('REGISTRO_IMUTAVEL', 'Regras não são apagadas: revogue a regra.'); end if;
  if old.revoked_at is not null
     or (to_jsonb(new) - array['revoked_at', 'revoked_by', 'revoke_reason']) is distinct from (to_jsonb(old) - array['revoked_at', 'revoked_by', 'revoke_reason'])
     or new.revoked_at is null then
    perform app_private.err('REGISTRO_IMUTAVEL', 'Regras não são alteradas: crie uma nova versão ou revogue.');
  end if;
  return new;
end $$;
create function app_private.guard_entries() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if tg_op = 'DELETE' then perform app_private.err('REGISTRO_IMUTAVEL', 'O livro de remunerações não é apagado: use estorno ou ajuste.'); end if;
  if old.reversed_at is not null or new.reversed_at is null or old.kind <> 'apuracao'
     or (to_jsonb(new) - 'reversed_at') is distinct from (to_jsonb(old) - 'reversed_at') then
    perform app_private.err('REGISTRO_IMUTAVEL', 'Lançamentos do livro não são alterados: use estorno ou ajuste.');
  end if;
  return new;
end $$;
create function app_private.guard_payouts() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if tg_op = 'DELETE' then perform app_private.err('REGISTRO_IMUTAVEL', 'Repasses não são apagados: cancele o registro.'); end if;
  if old.voided_at is not null or new.voided_at is null
     or (to_jsonb(new) - array['voided_at', 'voided_by', 'void_reason']) is distinct from (to_jsonb(old) - array['voided_at', 'voided_by', 'void_reason']) then
    perform app_private.err('REGISTRO_IMUTAVEL', 'Repasses não são alterados: cancele e registre de novo.');
  end if;
  return new;
end $$;

create trigger t_commission_rules_guard before update or delete on public.commission_rules
  for each row execute function app_private.guard_rules();
create trigger t_commission_entries_guard before update or delete on public.commission_entries
  for each row execute function app_private.guard_entries();
create trigger t_commission_payouts_guard before update or delete on public.commission_payouts
  for each row execute function app_private.guard_payouts();

-- atendimento com histórico de remuneração não pode ser apagado (preserva a trilha)
create function app_private.appt_guard_commission_delete() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if exists (select 1 from public.commission_entries e where e.appointment_id = old.id) then
    perform app_private.err('TEM_REMUNERACAO', 'Este atendimento tem remuneração apurada e não pode ser removido.');
  end if;
  return old;
end $$;
create trigger t_appointments_guard_commission before delete on public.appointments
  for each row execute function app_private.appt_guard_commission_delete();

-- ---------------------------------------------------------------------
-- 6. Cálculo (uma única implementação no banco)
-- ---------------------------------------------------------------------
create function app_private.commission_amount(p_kind text, p_bp int, p_fixed int, p_base int) returns int
language sql immutable as $$
  select case when p_kind = 'fixo' then coalesce(p_fixed, 0)
              else ((greatest(coalesce(p_base, 0), 0)::bigint * coalesce(p_bp, 0) + 5000) / 10000)::int end
$$;

create function app_private.commission_base(p_mode text, p_price int, p_paid int) returns int
language sql immutable as $$
  select greatest(0, case when p_mode = 'preco_servico' then coalesce(p_price, 0) else coalesce(p_paid, 0) end)
$$;

-- precedência: serviço específico > geral; depois vigência mais recente; depois a mais nova
create function app_private.commission_rule_for(p_barber uuid, p_service uuid, p_day date)
returns public.commission_rules
language sql stable security definer set search_path = public, extensions as $$
  select r.* from public.commission_rules r
  where r.barber_id = p_barber and r.revoked_at is null and r.valid_from <= p_day
    and (r.service_id is null or r.service_id = p_service)
  order by (r.service_id is not null) desc, r.valid_from desc, r.created_at desc, r.id desc
  limit 1
$$;

-- uma linha por atendimento do período, com a situação da remuneração
create function app_private.commission_lines(p_from date, p_to date, p_barber uuid)
returns table (
  appointment_id uuid, starts_at timestamptz, day date, barber_id uuid, barber_name text,
  service_id uuid, service_name text, customer_name text, status public.appt_status,
  price_cents int, paid_cents int, base_mode text, base_cents int,
  rule_id uuid, rule_kind text, percent_bp int, fixed_cents int, amount_cents int,
  state text, entry_id uuid, divergente boolean
)
language sql stable security definer set search_path = public, extensions as $$
  with cfg as (select s.timezone as tz, s.comissao_base as mode from public.settings s limit 1),
  ap as (
    select a.*, (a.starts_at at time zone cfg.tz)::date as dia, cfg.mode
    from public.appointments a, cfg
    where a.starts_at >= (p_from::timestamp at time zone cfg.tz)
      and a.starts_at < ((p_to + 1)::timestamp at time zone cfg.tz)
      and (p_barber is null or a.barber_id = p_barber)
  )
  select ap.id, ap.starts_at, ap.dia, ap.barber_id, b.name, ap.service_id, sv.name, c.name, ap.status,
    ap.price_cents, pg.paid,
    coalesce(e.base_mode, case when ap.status in ('pendente', 'confirmado') then 'preco_servico' else ap.mode end),
    case when e.id is not null then e.base_cents
         when ap.status in ('pendente', 'confirmado') then ap.price_cents
         when ap.mode is not null then app_private.commission_base(ap.mode, ap.price_cents, pg.paid) end,
    coalesce(e.rule_id, r.id), coalesce(e.rule_kind, r.kind), coalesce(e.percent_bp, r.percent_bp), coalesce(e.fixed_cents, r.fixed_cents),
    case when e.id is not null then e.amount_cents
         when ap.status in ('cancelado', 'falta') then 0
         when r.id is null then null
         when ap.status in ('pendente', 'confirmado') then app_private.commission_amount(r.kind, r.percent_bp, r.fixed_cents, ap.price_cents)
         when ap.mode is null then null
         else app_private.commission_amount(r.kind, r.percent_bp, r.fixed_cents, app_private.commission_base(ap.mode, ap.price_cents, pg.paid)) end,
    case when e.id is not null then 'aprovado'
         when ap.status in ('cancelado', 'falta') then 'nao_elegivel'
         when r.id is null then 'sem_regra'
         when ap.status in ('pendente', 'confirmado') then 'estimado'
         when ap.mode is null then 'indefinido'
         else 'calculado' end,
    e.id,
    -- aprovado, mas os fatos mudaram depois (cancelamento, estorno ou novo pagamento do cliente, troca de preço)
    coalesce(e.id is not null and (ap.status <> 'concluido'
      or app_private.commission_amount(e.rule_kind, e.percent_bp, e.fixed_cents,
           app_private.commission_base(e.base_mode, ap.price_cents, pg.paid)) <> e.amount_cents), false)
  from ap
  join public.barbers b on b.id = ap.barber_id
  join public.services sv on sv.id = ap.service_id
  join public.customers c on c.id = ap.customer_id
  cross join lateral (select coalesce(sum(p.amount_cents), 0)::int as paid from public.payments p
                      where p.appointment_id = ap.id and p.voided_at is null) pg
  left join lateral (select * from public.commission_entries x
                     where x.appointment_id = ap.id and x.kind = 'apuracao' and x.reversed_at is null) e on true
  left join lateral (select * from app_private.commission_rule_for(ap.barber_id, ap.service_id, ap.dia)) r on r.id is not null
$$;

-- livro com a situação de cada lançamento diante dos repasses (ordem de chegada, igual a allocate() no app)
create function app_private.commission_ledger(p_barber uuid)
returns table (
  id uuid, barber_id uuid, kind text, appointment_id uuid, appointment_day date, service_name text,
  base_mode text, base_cents int, rule_kind text, percent_bp int, fixed_cents int, amount_cents int,
  reverses_id uuid, reversed_at timestamptz, reason text, created_at timestamptz, pay_state text, covered_cents int
)
language sql stable security definer set search_path = public, extensions as $$
  with pool as (
    select b.id as barber_id,
      coalesce((select sum(p.amount_cents) from public.commission_payouts p where p.barber_id = b.id and p.voided_at is null), 0)
      + coalesce((select -sum(e.amount_cents) from public.commission_entries e where e.barber_id = b.id and e.kind = 'ajuste' and e.amount_cents < 0), 0) as total
    from public.barbers b where p_barber is null or b.id = p_barber
  ),
  elig as (
    select e.*, sum(e.amount_cents) over (partition by e.barber_id order by e.created_at, e.id) as cum
    from public.commission_entries e
    where (p_barber is null or e.barber_id = p_barber) and e.amount_cents > 0
      and not (e.kind = 'apuracao' and e.reversed_at is not null)
  ),
  cover as (
    select el.id, greatest(0, least(el.amount_cents, pool.total - (el.cum - el.amount_cents)))::int as covered
    from elig el join pool on pool.barber_id = el.barber_id
  )
  select e.id, e.barber_id, e.kind, e.appointment_id, e.appointment_day, e.service_name,
    e.base_mode, e.base_cents, e.rule_kind, e.percent_bp, e.fixed_cents, e.amount_cents,
    e.reverses_id, e.reversed_at, e.reason, e.created_at,
    case when e.kind = 'reversao' then 'estorno'
         when e.kind = 'apuracao' and e.reversed_at is not null then 'estornado'
         when e.amount_cents < 0 then 'abatimento'
         when cv.covered = e.amount_cents then 'pago'
         when cv.covered > 0 then 'parcial'
         else 'pendente' end,
    coalesce(cv.covered, 0)
  from public.commission_entries e left join cover cv on cv.id = e.id
  where p_barber is null or e.barber_id = p_barber
$$;

-- ---------------------------------------------------------------------
-- 7. Extrato (dono: todos ou um profissional; barbeiro: SEMPRE só o próprio)
-- ---------------------------------------------------------------------
create function public.commission_statement(p_from date, p_to date, p_barber uuid default null) returns json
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

-- ---------------------------------------------------------------------
-- 8. Operações do proprietário
-- ---------------------------------------------------------------------
create function public.owner_commission_rule_save(
  p_barber uuid, p_service uuid, p_kind text, p_percent_bp int, p_fixed_cents int, p_valid_from date, p_note text default ''
) returns uuid
language plpgsql volatile security definer set search_path = public, extensions as $$
declare v_id uuid; v_old uuid;
begin
  perform app_private.require_owner();
  perform 1 from public.barbers where id = p_barber for update;  -- serializa alterações do mesmo profissional
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Profissional não encontrado.'); end if;
  if p_service is not null and not exists (select 1 from public.services where id = p_service) then
    perform app_private.err('SERVICO_INDISPONIVEL', 'Serviço não encontrado.');
  end if;
  if p_kind not in ('percentual', 'fixo') then perform app_private.err('DADOS', 'Modalidade inválida.'); end if;
  if p_kind = 'percentual' and (p_percent_bp is null or p_percent_bp < 0 or p_percent_bp > 10000) then
    perform app_private.err('PERCENTUAL_INVALIDO', 'Percentual entre 0 e 100.');
  end if;
  if p_kind = 'fixo' and (p_fixed_cents is null or p_fixed_cents < 0 or p_fixed_cents > 10000000) then
    perform app_private.err('VALOR_INVALIDO', 'Informe um valor válido.');
  end if;
  if p_valid_from is null or p_valid_from < date '2000-01-01' then perform app_private.err('DATA_INVALIDA', 'Informe o início da vigência.'); end if;
  -- mesma vigência para o mesmo alcance: a nova versão substitui a anterior (que fica no histórico)
  select id into v_old from public.commission_rules
   where barber_id = p_barber and service_id is not distinct from p_service and valid_from = p_valid_from and revoked_at is null;
  if v_old is not null then
    update public.commission_rules set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = 'Substituída por nova versão'
     where id = v_old;
  end if;
  insert into public.commission_rules (barber_id, service_id, kind, percent_bp, fixed_cents, valid_from, note)
  values (p_barber, p_service, p_kind,
          case when p_kind = 'percentual' then p_percent_bp end,
          case when p_kind = 'fixo' then p_fixed_cents end,
          p_valid_from, left(coalesce(p_note, ''), 300))
  returning id into v_id;
  perform app_private.audit('regra_remuneracao', 'commission_rule', v_id, jsonb_build_object(
    'profissional', p_barber, 'servico', p_service, 'modalidade', p_kind, 'percent_bp', p_percent_bp,
    'fixo_cents', p_fixed_cents, 'vigencia', p_valid_from, 'substituiu', v_old));
  return v_id;
end $$;

create function public.owner_commission_rule_revoke(p_id uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app_private.err('MOTIVO_OBRIGATORIO', 'Informe o motivo.'); end if;
  update public.commission_rules set revoked_at = now(), revoked_by = auth.uid(), revoke_reason = left(btrim(p_reason), 300)
   where id = p_id and revoked_at is null;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Regra não encontrada ou já revogada.'); end if;
  perform app_private.audit('regra_remuneracao_revogada', 'commission_rule', p_id, jsonb_build_object('motivo', p_reason));
end $$;

-- aprova (congela) a remuneração de atendimentos concluídos; repetir é seguro
create function public.owner_commission_approve(p_appointments uuid[]) returns json
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  v_mode text; v_id uuid; a public.appointments; r public.commission_rules; v_paid int; v_base int; v_amount int;
  v_day date; v_service text; v_ok int := 0; v_skip json[] := '{}'; v_entry uuid;
begin
  perform app_private.require_owner();
  if p_appointments is null or cardinality(p_appointments) = 0 then perform app_private.err('DADOS', 'Selecione atendimentos.'); end if;
  if cardinality(p_appointments) > 500 then perform app_private.err('DADOS', 'Aprove no máximo 500 de uma vez.'); end if;
  select comissao_base into v_mode from public.settings limit 1;
  if v_mode is null then perform app_private.err('BASE_INDEFINIDA', 'Defina a base de cálculo antes de aprovar.'); end if;
  -- ordem fixa de travas: evita impasse entre duas aprovações simultâneas
  for v_id in select distinct x from unnest(p_appointments) x order by 1 loop
    select * into a from public.appointments where id = v_id for update;
    if a.id is null then v_skip := v_skip || json_build_object('id', v_id, 'motivo', 'NAO_ENCONTRADO'); continue; end if;
    if a.status <> 'concluido' then v_skip := v_skip || json_build_object('id', v_id, 'motivo', 'NAO_CONCLUIDO'); continue; end if;
    if exists (select 1 from public.commission_entries where appointment_id = v_id and kind = 'apuracao' and reversed_at is null) then
      v_skip := v_skip || json_build_object('id', v_id, 'motivo', 'JA_APROVADO'); continue;
    end if;
    v_day := (a.starts_at at time zone app_private.tz())::date;
    r := app_private.commission_rule_for(a.barber_id, a.service_id, v_day);
    if r.id is null then v_skip := v_skip || json_build_object('id', v_id, 'motivo', 'SEM_REGRA'); continue; end if;
    select coalesce(sum(amount_cents), 0) into v_paid from public.payments where appointment_id = v_id and voided_at is null;
    v_base := app_private.commission_base(v_mode, a.price_cents, v_paid);
    v_amount := app_private.commission_amount(r.kind, r.percent_bp, r.fixed_cents, v_base);
    select name into v_service from public.services where id = a.service_id;
    insert into public.commission_entries (barber_id, kind, appointment_id, appointment_day, service_id, service_name,
      price_cents, paid_cents, base_mode, base_cents, rule_id, rule_kind, percent_bp, fixed_cents, amount_cents)
    values (a.barber_id, 'apuracao', a.id, v_day, a.service_id, v_service, a.price_cents, v_paid, v_mode, v_base,
      r.id, r.kind, r.percent_bp, r.fixed_cents, v_amount)
    returning id into v_entry;
    perform app_private.audit('remuneracao_aprovada', 'commission_entry', v_entry,
      jsonb_build_object('agendamento', a.id, 'valor', v_amount, 'base', v_base, 'regra', r.id));
    v_ok := v_ok + 1;
  end loop;
  return json_build_object('aprovados', v_ok, 'ignorados', to_json(v_skip));
end $$;

create function public.owner_commission_reverse(p_entry uuid, p_reason text) returns uuid
language plpgsql volatile security definer set search_path = public, extensions as $$
declare e public.commission_entries; v_id uuid;
begin
  perform app_private.require_owner();
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app_private.err('MOTIVO_OBRIGATORIO', 'Informe o motivo do estorno.'); end if;
  select * into e from public.commission_entries where id = p_entry for update;
  if e.id is null or e.kind <> 'apuracao' then perform app_private.err('NAO_ENCONTRADO', 'Apuração não encontrada.'); end if;
  if e.reversed_at is not null then perform app_private.err('JA_ESTORNADO', 'Esta apuração já foi estornada.'); end if;
  update public.commission_entries set reversed_at = now() where id = e.id;
  insert into public.commission_entries (barber_id, kind, appointment_id, appointment_day, service_id, service_name,
    amount_cents, reverses_id, reason)
  values (e.barber_id, 'reversao', e.appointment_id, e.appointment_day, e.service_id, e.service_name,
    -e.amount_cents, e.id, left(btrim(p_reason), 300))
  returning id into v_id;
  perform app_private.audit('remuneracao_estornada', 'commission_entry', v_id, jsonb_build_object('apuracao', e.id, 'valor', -e.amount_cents, 'motivo', p_reason));
  return v_id;
end $$;

create function public.owner_commission_adjust(p_barber uuid, p_amount_cents int, p_reason text, p_request_key uuid) returns uuid
language plpgsql volatile security definer set search_path = public, extensions as $$
declare v_id uuid; x public.commission_entries;
begin
  perform app_private.require_owner();
  if p_request_key is null then perform app_private.err('DADOS', 'Operação sem identificador.'); end if;
  perform 1 from public.barbers where id = p_barber for update;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Profissional não encontrado.'); end if;
  select * into x from public.commission_entries where request_key = p_request_key;
  if x.id is not null then
    if x.barber_id <> p_barber or x.amount_cents <> p_amount_cents or x.kind <> 'ajuste' then
      perform app_private.err('CHAVE_REPETIDA', 'Operação repetida com dados diferentes.');
    end if;
    return x.id;  -- mesma operação enviada de novo: não duplica
  end if;
  if p_amount_cents is null or p_amount_cents = 0 or abs(p_amount_cents) > 10000000 then perform app_private.err('VALOR_INVALIDO', 'Informe um valor diferente de zero.'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app_private.err('MOTIVO_OBRIGATORIO', 'Informe o motivo do ajuste.'); end if;
  insert into public.commission_entries (barber_id, kind, amount_cents, reason, request_key)
  values (p_barber, 'ajuste', p_amount_cents, left(btrim(p_reason), 300), p_request_key)
  returning id into v_id;
  perform app_private.audit('remuneracao_ajuste', 'commission_entry', v_id, jsonb_build_object('profissional', p_barber, 'valor', p_amount_cents, 'motivo', p_reason));
  return v_id;
end $$;

create function public.owner_payout_create(
  p_barber uuid, p_amount_cents int, p_paid_on date, p_period_from date, p_period_to date,
  p_reference text, p_method public.pay_method, p_note text, p_request_key uuid
) returns uuid
language plpgsql volatile security definer set search_path = public, extensions as $$
declare v_id uuid; x public.commission_payouts; v_saldo bigint;
begin
  perform app_private.require_owner();
  if p_request_key is null then perform app_private.err('DADOS', 'Operação sem identificador.'); end if;
  -- trava o profissional: dois repasses ao mesmo tempo não consomem o mesmo saldo
  perform 1 from public.barbers where id = p_barber for update;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Profissional não encontrado.'); end if;
  select * into x from public.commission_payouts where request_key = p_request_key;
  if x.id is not null then
    if x.barber_id <> p_barber or x.amount_cents <> p_amount_cents then
      perform app_private.err('CHAVE_REPETIDA', 'Operação repetida com dados diferentes.');
    end if;
    return x.id;  -- clique duplo ou reenvio: devolve o mesmo repasse
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 10000000 then perform app_private.err('VALOR_INVALIDO', 'Informe um valor maior que zero.'); end if;
  if p_paid_on is null or p_paid_on > (now() at time zone app_private.tz())::date then
    perform app_private.err('DATA_INVALIDA', 'A data do repasse não pode ser futura.');
  end if;
  if p_period_from is not null and p_period_to is not null and p_period_from > p_period_to then
    perform app_private.err('PERIODO_INVALIDO', 'Período de referência inválido.');
  end if;
  select coalesce((select sum(amount_cents) from public.commission_entries where barber_id = p_barber), 0)
       - coalesce((select sum(amount_cents) from public.commission_payouts where barber_id = p_barber and voided_at is null), 0)
    into v_saldo;
  if p_amount_cents > v_saldo then
    perform app_private.err('SALDO_INSUFICIENTE', 'O valor é maior que o saldo aprovado a repassar.');
  end if;
  insert into public.commission_payouts (barber_id, amount_cents, paid_on, period_from, period_to, method, reference, note, request_key)
  values (p_barber, p_amount_cents, p_paid_on, p_period_from, p_period_to, p_method,
          left(coalesce(p_reference, ''), 120), left(coalesce(p_note, ''), 300), p_request_key)
  returning id into v_id;
  perform app_private.audit('repasse', 'commission_payout', v_id, jsonb_build_object('profissional', p_barber, 'valor', p_amount_cents, 'data', p_paid_on));
  return v_id;
end $$;

create function public.owner_payout_void(p_id uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
begin
  perform app_private.require_owner();
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then perform app_private.err('MOTIVO_OBRIGATORIO', 'Informe o motivo.'); end if;
  update public.commission_payouts set voided_at = now(), voided_by = auth.uid(), void_reason = left(btrim(p_reason), 300)
   where id = p_id and voided_at is null;
  if not found then perform app_private.err('NAO_ENCONTRADO', 'Repasse não encontrado ou já cancelado.'); end if;
  perform app_private.audit('repasse_cancelado', 'commission_payout', p_id, jsonb_build_object('motivo', p_reason));
end $$;

-- ---------------------------------------------------------------------
-- 9. Acesso: leitura por RLS (dono tudo; barbeiro só o próprio); escrita só pelas funções
-- ---------------------------------------------------------------------
alter table public.commission_rules enable row level security;
alter table public.commission_entries enable row level security;
alter table public.commission_payouts enable row level security;
revoke all on public.commission_rules, public.commission_entries, public.commission_payouts from anon, authenticated;
grant select on public.commission_rules, public.commission_entries, public.commission_payouts to authenticated;
create policy own_or_self_rules on public.commission_rules for select to authenticated
  using (public.is_owner() or (public.my_barber_id() is not null and barber_id = public.my_barber_id()));
create policy own_or_self_entries on public.commission_entries for select to authenticated
  using (public.is_owner() or (public.my_barber_id() is not null and barber_id = public.my_barber_id()));
create policy own_or_self_payouts on public.commission_payouts for select to authenticated
  using (public.is_owner() or (public.my_barber_id() is not null and barber_id = public.my_barber_id()));

revoke execute on all functions in schema app_private from public, anon, authenticated;
revoke execute on function
  public.commission_statement(date, date, uuid),
  public.owner_commission_rule_save(uuid, uuid, text, int, int, date, text),
  public.owner_commission_rule_revoke(uuid, text),
  public.owner_commission_approve(uuid[]),
  public.owner_commission_reverse(uuid, text),
  public.owner_commission_adjust(uuid, int, text, uuid),
  public.owner_payout_create(uuid, int, date, date, date, text, public.pay_method, text, uuid),
  public.owner_payout_void(uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.commission_statement(date, date, uuid),
  public.owner_commission_rule_save(uuid, uuid, text, int, int, date, text),
  public.owner_commission_rule_revoke(uuid, text),
  public.owner_commission_approve(uuid[]),
  public.owner_commission_reverse(uuid, text),
  public.owner_commission_adjust(uuid, int, text, uuid),
  public.owner_payout_create(uuid, int, date, date, date, text, public.pay_method, text, uuid),
  public.owner_payout_void(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 10. Aproveita o percentual que o proprietário já tinha cadastrado
--     (barbers.commission_pct > 0 vira uma regra geral percentual, vigente desde sempre).
--     Base de cálculo NÃO é escolhida aqui: continua indefinida até o proprietário decidir.
-- ---------------------------------------------------------------------
insert into public.commission_rules (barber_id, service_id, kind, percent_bp, valid_from, note, created_by)
select b.id, null, 'percentual', round(b.commission_pct * 100)::int, date '2000-01-01',
       'Migrada do percentual cadastrado em Serviços e equipe', null
from public.barbers b
where b.commission_pct > 0
  and not exists (select 1 from public.commission_rules r where r.barber_id = b.id);
