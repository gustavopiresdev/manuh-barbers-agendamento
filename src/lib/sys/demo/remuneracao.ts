/* MODO DEMONSTRAÇÃO — remuneração no banco simulado do navegador.
   Usa as mesmas fórmulas de src/lib/sys/remuneracao.ts e imita as regras do banco real
   (supabase/migrations/20261017000000_remuneracao.sql). Não é barreira de segurança:
   a proteção real está no banco. Só entra no build de demonstração (VITE_DEMO=1). */
import {
  allocate,
  baseCents,
  commissionCents,
  resolveRule,
  type BaseMode,
  type CommissionRule,
  type LedgerEntry,
} from "../remuneracao";
import type { Row } from "./seed";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = any;
interface Ctx {
  T: (name: string) => Row[];
  S: () => Row;
  byId: (table: string, id: unknown) => Row | undefined;
  requireStaff: () => Row;
  requireOwner: () => Row;
  fail: (code: string) => never;
  audit: (action: string, entity: string, details?: Record<string, unknown>) => void;
  uid: (p?: string) => string;
  localDay: (iso: string | number | Date) => string;
}

export function commissionRpc(c: Ctx): Record<string, (a: Args) => unknown> {
  const { T, S, byId, requireStaff, requireOwner, fail, audit, uid, localDay } = c;
  const nowIso = () => new Date().toISOString();
  const today = () => localDay(Date.now());
  const rules = () => T("commission_rules") as CommissionRule[];
  const paidOf = (ap: string) =>
    T("payments")
      .filter((p) => p.appointment_id === ap && !p.voided_at)
      .reduce((m, p) => m + (p.amount_cents as number), 0);
  const activeEntry = (ap: string) =>
    T("commission_entries").find(
      (e) => e.appointment_id === ap && e.kind === "apuracao" && !e.reversed_at,
    );
  const sumEntries = (b: string) =>
    T("commission_entries")
      .filter((e) => e.barber_id === b)
      .reduce((m, e) => m + (e.amount_cents as number), 0);
  const sumPaid = (b: string) =>
    T("commission_payouts")
      .filter((p) => p.barber_id === b && !p.voided_at)
      .reduce((m, p) => m + (p.amount_cents as number), 0);
  const reason = (r: unknown) => {
    const s = String(r ?? "").trim();
    if (s.length < 3) fail("MOTIVO_OBRIGATORIO");
    return s.slice(0, 300);
  };
  const barberOrFail = (id: unknown) => byId("barbers", id) ?? fail("NAO_ENCONTRADO");

  function lines(from: string, to: string, barber: string | null) {
    const mode = (S().comissao_base ?? null) as BaseMode | null;
    return T("appointments")
      .filter((a) => {
        const d = localDay(a.starts_at as string);
        return d >= from && d <= to && (!barber || a.barber_id === barber);
      })
      .map((a) => {
        const day = localDay(a.starts_at as string);
        const paid = paidOf(a.id as string);
        const e = activeEntry(a.id as string);
        const r = resolveRule(rules(), a.barber_id as string, a.service_id as string, day);
        const future = ["pendente", "confirmado"].includes(a.status as string);
        const off = ["cancelado", "falta"].includes(a.status as string);
        let state: string, amount: number | null, base: number | null;
        if (e) {
          state = "aprovado";
          amount = e.amount_cents as number;
          base = e.base_cents as number;
        } else if (off) {
          state = "nao_elegivel";
          amount = 0;
          base = null;
        } else if (!r) {
          state = "sem_regra";
          amount = null;
          base = future
            ? (a.price_cents as number)
            : mode
              ? baseCents(mode, a.price_cents as number, paid)
              : null;
        } else if (future) {
          state = "estimado";
          base = a.price_cents as number;
          amount = commissionCents(r, base);
        } else if (!mode) {
          state = "indefinido";
          amount = null;
          base = null;
        } else {
          state = "calculado";
          base = baseCents(mode, a.price_cents as number, paid);
          amount = commissionCents(r, base);
        }
        const divergente =
          !!e &&
          (a.status !== "concluido" ||
            commissionCents(
              { kind: e.rule_kind, percent_bp: e.percent_bp, fixed_cents: e.fixed_cents },
              baseCents(e.base_mode as BaseMode, a.price_cents as number, paid),
            ) !== e.amount_cents);
        const cust = byId("customers", a.customer_id);
        return {
          appointment_id: a.id,
          starts_at: a.starts_at,
          day,
          barber_id: a.barber_id,
          barber_name: byId("barbers", a.barber_id)?.name ?? "",
          service_id: a.service_id,
          service_name: byId("services", a.service_id)?.name ?? "",
          customer_name: cust?.name ?? "",
          status: a.status,
          price_cents: a.price_cents,
          paid_cents: paid,
          base_mode: e ? e.base_mode : future ? "preco_servico" : mode,
          base_cents: base,
          rule_id: e ? e.rule_id : (r?.id ?? null),
          rule_kind: e ? e.rule_kind : (r?.kind ?? null),
          percent_bp: e ? e.percent_bp : (r?.percent_bp ?? null),
          fixed_cents: e ? e.fixed_cents : (r?.fixed_cents ?? null),
          amount_cents: amount,
          state,
          entry_id: e?.id ?? null,
          divergente,
        };
      });
  }

  function ledger(barber: string | null) {
    const out: Row[] = [];
    const ids = barber
      ? [barber]
      : [...new Set(T("commission_entries").map((e) => e.barber_id as string))];
    for (const b of ids) {
      const es = T("commission_entries").filter((e) => e.barber_id === b);
      const st = allocate(es as LedgerEntry[], sumPaid(b));
      for (const e of es) {
        const s = st.get(e.id as string)!;
        out.push({
          ...e,
          pay_state: s.state,
          covered_cents: s.covered_cents,
          dia: e.kind === "apuracao" ? e.appointment_day : localDay(e.created_at as string),
        });
      }
    }
    return out;
  }

  return {
    commission_statement: (a) => {
      const st = requireStaff();
      const owner = st.role === "dono";
      const barber = owner ? ((a.p_barber as string) ?? null) : (st.barber_id as string | null);
      if (!owner && !barber) fail("SEM_PROFISSIONAL");
      const from = a.p_from as string;
      const to = a.p_to as string;
      if (!from || !to || to < from) fail("PERIODO_INVALIDO");
      const ln = lines(from, to, barber);
      const lg = ledger(barber);
      const po = T("commission_payouts").filter((p) => !barber || p.barber_id === barber);
      const brs = T("barbers").filter((b) =>
        barber ? b.id === barber : b.active || lg.some((e) => e.barber_id === b.id),
      );
      const sum = (xs: Row[], k = "amount_cents") =>
        xs.reduce((m, x) => m + ((x[k] as number) ?? 0), 0);
      const profissionais = brs
        .map((b) => {
          const mine = ln.filter((l) => l.barber_id === b.id);
          const myLg = lg.filter((e) => e.barber_id === b.id);
          const myPo = po.filter((p) => p.barber_id === b.id && !p.voided_at);
          return {
            id: b.id,
            nome: b.name,
            ativo: b.active,
            concluidos: mine.filter((l) => l.status === "concluido").length,
            servicos_cents: sum(
              mine.filter((l) => l.status === "concluido"),
              "price_cents",
            ),
            estimado_cents: sum(mine.filter((l) => l.state === "estimado")),
            calculado_cents: sum(mine.filter((l) => l.state === "calculado")),
            a_aprovar: mine.filter((l) => l.state === "calculado").length,
            pendentes_definicao: mine.filter(
              (l) => l.status === "concluido" && ["sem_regra", "indefinido"].includes(l.state),
            ).length,
            aprovado_periodo_cents: sum(myLg.filter((e) => e.dia >= from && e.dia <= to)),
            pago_periodo_cents: sum(myPo.filter((p) => p.paid_on >= from && p.paid_on <= to)),
            aprovado_total_cents: sum(myLg),
            pago_total_cents: sum(myPo),
            saldo_cents: sum(myLg) - sum(myPo),
          };
        })
        .sort((x, y) => String(x.nome).localeCompare(String(y.nome)));
      const count = (f: (l: Row) => boolean) => ln.filter(f).length;
      const alertas = owner
        ? [
            { tipo: "base_indefinida", n: count((l) => l.state === "indefinido") },
            {
              tipo: "sem_regra",
              n: count((l) => l.state === "sem_regra" && l.status === "concluido"),
            },
            { tipo: "a_aprovar", n: count((l) => l.state === "calculado") },
            { tipo: "divergente", n: count((l) => l.divergente) },
            {
              tipo: "pagamento_incompleto",
              n: count((l) => l.status === "concluido" && l.paid_cents < l.price_cents),
            },
            {
              tipo: "pago_acima_do_preco",
              n: count((l) => l.status === "concluido" && l.paid_cents > l.price_cents),
            },
            { tipo: "saldo_negativo", n: profissionais.filter((p) => p.saldo_cents < 0).length },
          ].filter((x) => x.n > 0)
        : [];
      const svc = (id: unknown) => (id ? (byId("services", id)?.name ?? null) : null);
      return {
        base_mode: S().comissao_base ?? null,
        periodo: { de: from, ate: to },
        profissionais,
        linhas: ln.sort((x, y) => (x.starts_at < y.starts_at ? 1 : -1)),
        lancamentos: lg
          .filter((e) => e.dia >= from && e.dia <= to)
          .sort((x, y) => (x.created_at < y.created_at ? 1 : -1)),
        repasses: po
          .filter((p) => p.paid_on >= from && p.paid_on <= to)
          .sort((x, y) => (x.paid_on < y.paid_on ? 1 : -1)),
        regras: rules()
          .filter((r) => !barber || r.barber_id === barber)
          .map((r) => ({ ...r, service_name: svc(r.service_id) })),
        alertas,
      };
    },

    owner_commission_rule_save: (a) => {
      requireOwner();
      barberOrFail(a.p_barber);
      if (a.p_service && !byId("services", a.p_service)) fail("SERVICO_INDISPONIVEL");
      const kind = a.p_kind as string;
      if (!["percentual", "fixo"].includes(kind)) fail("DADOS");
      if (kind === "percentual" && !(a.p_percent_bp >= 0 && a.p_percent_bp <= 10000))
        fail("PERCENTUAL_INVALIDO");
      if (kind === "fixo" && !(a.p_fixed_cents >= 0 && a.p_fixed_cents <= 10000000))
        fail("VALOR_INVALIDO");
      if (!a.p_valid_from) fail("DATA_INVALIDA");
      const old = rules().find(
        (r) =>
          !r.revoked_at &&
          r.barber_id === a.p_barber &&
          (r.service_id ?? null) === (a.p_service ?? null) &&
          r.valid_from === a.p_valid_from,
      );
      if (old)
        Object.assign(old, { revoked_at: nowIso(), revoke_reason: "Substituída por nova versão" });
      const id = uid("cr");
      T("commission_rules").push({
        id,
        barber_id: a.p_barber,
        service_id: a.p_service ?? null,
        kind,
        percent_bp: kind === "percentual" ? a.p_percent_bp : null,
        fixed_cents: kind === "fixo" ? a.p_fixed_cents : null,
        valid_from: a.p_valid_from,
        note: String(a.p_note ?? "").slice(0, 300),
        created_at: nowIso(),
        revoked_at: null,
        revoke_reason: "",
      });
      audit("regra_remuneracao", "commission_rule", { profissional: a.p_barber });
      return id;
    },

    owner_commission_rule_revoke: (a) => {
      requireOwner();
      const why = reason(a.p_reason);
      const r = rules().find((x) => x.id === a.p_id && !x.revoked_at) ?? fail("NAO_ENCONTRADO");
      Object.assign(r, { revoked_at: nowIso(), revoke_reason: why });
      return null;
    },

    owner_commission_approve: (a) => {
      requireOwner();
      const mode = (S().comissao_base ?? null) as BaseMode | null;
      if (!mode) fail("BASE_INDEFINIDA");
      let ok = 0;
      const ignorados: { id: string; motivo: string }[] = [];
      for (const id of [...new Set((a.p_appointments ?? []) as string[])].sort()) {
        const ap = byId("appointments", id);
        if (!ap) {
          ignorados.push({ id, motivo: "NAO_ENCONTRADO" });
          continue;
        }
        if (ap.status !== "concluido") {
          ignorados.push({ id, motivo: "NAO_CONCLUIDO" });
          continue;
        }
        if (activeEntry(id)) {
          ignorados.push({ id, motivo: "JA_APROVADO" });
          continue;
        }
        const day = localDay(ap.starts_at as string);
        const r = resolveRule(rules(), ap.barber_id as string, ap.service_id as string, day);
        if (!r) {
          ignorados.push({ id, motivo: "SEM_REGRA" });
          continue;
        }
        const paid = paidOf(id);
        const base = baseCents(mode!, ap.price_cents as number, paid);
        T("commission_entries").push({
          id: uid("ce"),
          barber_id: ap.barber_id,
          kind: "apuracao",
          appointment_id: id,
          appointment_day: day,
          service_id: ap.service_id,
          service_name: byId("services", ap.service_id)?.name ?? "",
          price_cents: ap.price_cents,
          paid_cents: paid,
          base_mode: mode,
          base_cents: base,
          rule_id: r.id,
          rule_kind: r.kind,
          percent_bp: r.percent_bp,
          fixed_cents: r.fixed_cents,
          amount_cents: commissionCents(r, base),
          reverses_id: null,
          reversed_at: null,
          reason: "",
          created_at: nowIso(),
        });
        ok++;
      }
      return { aprovados: ok, ignorados };
    },

    owner_commission_reverse: (a) => {
      requireOwner();
      const why = reason(a.p_reason);
      const e = byId("commission_entries", a.p_entry);
      if (!e || e.kind !== "apuracao") fail("NAO_ENCONTRADO");
      if (e!.reversed_at) fail("JA_ESTORNADO");
      e!.reversed_at = nowIso();
      const id = uid("ce");
      T("commission_entries").push({
        id,
        barber_id: e!.barber_id,
        kind: "reversao",
        appointment_id: e!.appointment_id,
        appointment_day: e!.appointment_day,
        service_id: e!.service_id,
        service_name: e!.service_name,
        amount_cents: -(e!.amount_cents as number),
        reverses_id: e!.id,
        reversed_at: null,
        reason: why,
        created_at: nowIso(),
      });
      return id;
    },

    owner_commission_adjust: (a) => {
      requireOwner();
      barberOrFail(a.p_barber);
      const prev = T("commission_entries").find(
        (e) => e.request_key && e.request_key === a.p_request_key,
      );
      if (prev) {
        if (prev.barber_id !== a.p_barber || prev.amount_cents !== a.p_amount_cents)
          fail("CHAVE_REPETIDA");
        return prev.id;
      }
      const v = a.p_amount_cents as number;
      if (!v || Math.abs(v) > 10000000) fail("VALOR_INVALIDO");
      const why = reason(a.p_reason);
      const id = uid("ce");
      T("commission_entries").push({
        id,
        barber_id: a.p_barber,
        kind: "ajuste",
        appointment_id: null,
        appointment_day: null,
        amount_cents: v,
        reversed_at: null,
        reason: why,
        request_key: a.p_request_key,
        created_at: nowIso(),
      });
      return id;
    },

    owner_payout_create: (a) => {
      requireOwner();
      barberOrFail(a.p_barber);
      const prev = T("commission_payouts").find((p) => p.request_key === a.p_request_key);
      if (prev) {
        if (prev.barber_id !== a.p_barber || prev.amount_cents !== a.p_amount_cents)
          fail("CHAVE_REPETIDA");
        return prev.id;
      }
      const v = a.p_amount_cents as number;
      if (!v || v <= 0) fail("VALOR_INVALIDO");
      if (!a.p_paid_on || a.p_paid_on > today()) fail("DATA_INVALIDA");
      if (a.p_period_from && a.p_period_to && a.p_period_from > a.p_period_to)
        fail("PERIODO_INVALIDO");
      if (v > sumEntries(a.p_barber) - sumPaid(a.p_barber)) fail("SALDO_INSUFICIENTE");
      const id = uid("po");
      T("commission_payouts").push({
        id,
        barber_id: a.p_barber,
        amount_cents: v,
        paid_on: a.p_paid_on,
        period_from: a.p_period_from ?? null,
        period_to: a.p_period_to ?? null,
        method: a.p_method ?? null,
        reference: String(a.p_reference ?? "").slice(0, 120),
        note: String(a.p_note ?? "").slice(0, 300),
        request_key: a.p_request_key,
        created_at: nowIso(),
        voided_at: null,
        void_reason: "",
      });
      audit("repasse", "commission_payout", { valor: v });
      return id;
    },

    owner_payout_void: (a) => {
      requireOwner();
      const why = reason(a.p_reason);
      const p =
        T("commission_payouts").find((x) => x.id === a.p_id && !x.voided_at) ??
        fail("NAO_ENCONTRADO");
      Object.assign(p, { voided_at: nowIso(), void_reason: why });
      return null;
    },
  };
}
