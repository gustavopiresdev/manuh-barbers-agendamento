/* MODO DEMONSTRAÇÃO — imita o cliente do Supabase dentro do navegador.
   Consultas (.from), funções (.rpc) e login (.auth) funcionam sobre os dados de exemplo,
   guardados no próprio navegador. Só entra no build de demonstração (VITE_DEMO=1). */
import {
  addDaysStr,
  atLocal,
  buildSeed,
  localDay,
  uid,
  weekdayOf,
  type DB,
  type Row,
} from "./seed";
import { commissionRpc } from "./remuneracao";
import { equipeRpc } from "./equipe";

const KEY = "manuh-demo-db-v5"; // v5: equipe autônoma (convites, permissões, área individual)
const SKEY = "manuh-demo-sessao";

/* ---------------- armazenamento ---------------- */
function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as DB;
  } catch {
    /* sem armazenamento: só memória */
  }
  return buildSeed();
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* ignora */
  }
}
export function resetDemo() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(SKEY);
  } catch {
    /* ignora */
  }
}
const db: DB = load();
const T = (name: string) => (db[name] ??= []);
const S = () => T("settings")[0] as Row;

/* ---------------- erros ---------------- */
class DemoErr extends Error {
  code: string | undefined;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}
const fail = (code: string): never => {
  throw new DemoErr(code);
};

/* ---------------- sessão ---------------- */
type Session = { user: { id: string; email: string }; access_token: string };
let session: Session | null = (() => {
  try {
    const raw = localStorage.getItem(SKEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
})();
const listeners = new Set<(e: string, s: Session | null) => void>();
const setSession = (s: Session | null) => {
  session = s;
  try {
    if (s) localStorage.setItem(SKEY, JSON.stringify(s));
    else localStorage.removeItem(SKEY);
  } catch {
    /* ignora */
  }
  listeners.forEach((l) => l(s ? "SIGNED_IN" : "SIGNED_OUT", s));
};
const me = () => (session ? T("staff").find((s) => s.user_id === session!.user.id) : undefined);
/** como no banco: desativado ou encerrado perde todo acesso, mesmo com a sessão aberta */
const requireStaff = () => {
  const s = me();
  if (!s || s.disabled_at || s.ended_at) fail("SEM_PERMISSAO");
  return s!;
};
const requireOwner = () => {
  const s = requireStaff();
  if (s.role !== "dono") fail("SEM_PERMISSAO");
  return s;
};
const isOwner = () => {
  const s = me();
  return s?.role === "dono" && !s.disabled_at && !s.ended_at;
};

/* ---------------- utilidades ---------------- */
const now = () => Date.now();
const t = (iso: unknown) => new Date(String(iso)).getTime();
const normPhone = (p: unknown) => {
  let d = String(p ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return /^[0-9]{12,15}$/.test(d) ? d : null;
};
const byId = (table: string, id: unknown) => T(table).find((r) => r.id === id);
const audit = (action: string, entity: string, details: Record<string, unknown> = {}) => {
  const log = T("audit_log");
  const next = (log.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) || 0) + 1;
  log.unshift({
    id: next,
    at: new Date().toISOString(),
    actor_kind: session ? "equipe" : "cliente",
    action,
    entity,
    details,
  });
};
const ACTIVE = ["pendente", "confirmado", "concluido"];

/* ---------------- disponibilidade ---------------- */
function workRanges(barber: string, day: string): [number, number][] {
  const bh = T("business_hours").find((h) => h.weekday === weekdayOf(day));
  if (!bh || bh.closed) return [];
  // como no banco (20261018): sem nenhum turno cadastrado segue a loja; com turnos, dia sem turno = folga
  const any = T("barber_hours").some((h) => h.barber_id === barber);
  const own = T("barber_hours").filter(
    (h) => h.barber_id === barber && h.weekday === weekdayOf(day),
  );
  const open = t(atLocal(day, String(bh.opens)));
  const close = t(atLocal(day, String(bh.closes)));
  if (!any) return [[open, close]];
  return own
    .map(
      (h) =>
        [
          Math.max(open, t(atLocal(day, String(h.starts)))),
          Math.min(close, t(atLocal(day, String(h.ends)))),
        ] as [number, number],
    )
    .filter(([a, b]) => a < b);
}
function svcList(services: string | string[]): string[] {
  return Array.isArray(services) ? services : [services];
}
/** duração total e preço de cada serviço para este profissional (igual ao banco) */
function cartPricing(ids: string[], barber: string | null) {
  let sub = 0;
  let dur = 0;
  const items: Row[] = [];
  ids.forEach((id, i) => {
    const sv = byId("services", id)!;
    const bs = barber
      ? T("barber_services").find((x) => x.barber_id === barber && x.service_id === id)
      : undefined;
    const preco = (bs?.price_cents ?? sv.price_cents ?? 0) as number;
    sub += preco;
    dur += sv.duration_min as number;
    items.push({
      service_id: id,
      ordem: i + 1,
      name: sv.name,
      price_cents: preco,
      duration_min: sv.duration_min,
    });
  });
  return { sub, dur, items };
}
/** cupom: mesma regra do banco (ativo, dentro da validade e com uso disponível) */
function couponCheck(code: unknown, subtotal: number) {
  const c = String(code ?? "")
    .trim()
    .toUpperCase();
  if (!c) return { code: null as string | null, discount: 0, row: undefined as Row | undefined };
  const row = T("coupons").find((x) => x.code === c);
  if (!row || !row.active) return { error: "CUPOM_INVALIDO", detail: "Cupom inválido." };
  if (row.valid_until && t(row.valid_until) < now())
    return { error: "CUPOM_EXPIRADO", detail: "Este cupom expirou." };
  if (row.max_uses != null && Number(row.uses) >= Number(row.max_uses))
    return { error: "CUPOM_ESGOTADO", detail: "Este cupom já atingiu o limite de uso." };
  const discount =
    row.kind === "percent"
      ? Math.floor((subtotal * Number(row.value)) / 100)
      : Math.min(Number(row.value), subtotal);
  return { code: c, discount, row };
}
function slotProblem(
  barber: string,
  serviceIds: string[],
  start: number,
  ignore: string | null,
  pub: boolean,
  force: boolean,
) {
  const s = S();
  const ids = [...new Set(serviceIds)];
  if (!ids.length || ids.length !== serviceIds.length || ids.length > 5)
    return "SERVICO_INDISPONIVEL";
  const svcs = ids.map((id) => byId("services", id));
  if (svcs.some((x) => !x || (pub && !x.active))) return "SERVICO_INDISPONIVEL";
  const b = byId("barbers", barber);
  if (!b || !b.active) return "BARBEIRO_INDISPONIVEL";
  if (
    ids.some(
      (id) => !T("barber_services").some((x) => x.barber_id === barber && x.service_id === id),
    )
  )
    return "BARBEIRO_NAO_FAZ_SERVICO";
  const dur = svcs.reduce((acc, x) => acc + (x!.duration_min as number), 0);
  const end = start + dur * 60_000;
  // intervalo de limpeza depois de cada atendimento (igual ao banco)
  const buf = ((s.buffer_min as number | undefined) ?? 15) * 60_000;
  if (pub) {
    if (start < now() + (s.min_advance_min as number) * 60_000) return "ANTECEDENCIA_MINIMA";
    if (start > now() + (s.max_days_ahead as number) * 86400_000) return "FORA_DA_JANELA";
  }
  if (!force) {
    const day = localDay(start);
    if (!workRanges(barber, day).some(([a, b2]) => a <= start && b2 >= end))
      return "FORA_DO_EXPEDIENTE";
    if (
      T("time_blocks").some(
        (x) =>
          (x.barber_id === barber || x.barber_id == null) &&
          t(x.starts_at) < end &&
          t(x.ends_at) > start,
      )
    )
      return "HORARIO_BLOQUEADO";
  }
  if (
    T("appointments").some(
      (a) =>
        a.barber_id === barber &&
        ACTIVE.includes(a.status as string) &&
        a.id !== ignore &&
        // sinal não pago no prazo não segura o horário
        (a.deposit_paid !== false || !a.payment_due_at || t(a.payment_due_at) > now()) &&
        t(a.starts_at) < end + buf &&
        t(a.ends_at) + buf > start,
    )
  )
    return "HORARIO_INDISPONIVEL";
  return null;
}
function availableSlots(services: string | string[], day: string, barber: string | null) {
  const s = S();
  if (!s.booking_enabled) return [];
  const ids = svcList(services);
  const svcs = ids.map((id) => byId("services", id));
  if (!ids.length || svcs.some((x) => !x || !x.active)) return [];
  const dur = svcs.reduce((acc, x) => acc + (x!.duration_min as number), 0);
  const today = localDay(now());
  if (day < today || day > addDaysStr(today, s.max_days_ahead as number)) return [];
  const map = new Map<number, string[]>();
  for (const b of T("barbers").filter((x) => x.active && (!barber || x.id === barber))) {
    if (
      ids.some(
        (id) => !T("barber_services").some((x) => x.barber_id === b.id && x.service_id === id),
      )
    )
      continue;
    for (const [a, z] of workRanges(b.id as string, day)) {
      for (let st = a; st + dur * 60_000 <= z; st += (s.slot_step_min as number) * 60_000) {
        if (!slotProblem(b.id as string, ids, st, null, true, false))
          map.set(st, [...(map.get(st) ?? []), b.id as string]);
      }
    }
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([st, bids]) => ({ starts_at: new Date(st).toISOString(), barber_ids: bids }));
}
function availableDaysFor(services: string[], barber: string | null) {
  const s = S();
  const today = localDay(now());
  const out: { day: string; slots: number }[] = [];
  for (let i = 0; i <= (s.max_days_ahead as number); i++) {
    const d = addDaysStr(today, i);
    const n = availableSlots(services, d, barber).length;
    if (n) out.push({ day: d, slots: n });
  }
  return out;
}
function pickBarber(services: string[], start: number, barber: string | null) {
  const cands = T("barbers").filter((b) => b.active && (!barber || b.id === barber));
  for (const b of cands)
    if (!slotProblem(b.id as string, services, start, null, true, false)) return b.id as string;
  return null;
}

/* ---------------- reserva pública ---------------- */
function customerFor(name: string, phone: string, email?: string | null) {
  const cs = T("customers");
  let c = cs.find((x) => x.phone === phone);
  if (!c) {
    c = {
      id: uid("c"),
      name,
      phone,
      email: email || null,
      notes: "",
      created_at: new Date().toISOString(),
      anonymized_at: null,
    };
    cs.push(c);
  } else if (!c.anonymized_at) c.name = name;
  return c;
}
function itemsOf(a: Row): Row[] {
  return (
    (a._items as Row[] | undefined) ?? [
      {
        service_id: a.service_id,
        ordem: 1,
        name: byId("services", a.service_id)?.name,
        price_cents: a.price_cents,
        duration_min: a.duration_min,
      },
    ]
  );
}
function publicBooking(a: Row) {
  const s = S();
  const c = byId("customers", a.customer_id);
  const items = itemsOf(a);
  return {
    status: a.status,
    starts_at: a.starts_at,
    ends_at: a.ends_at,
    price_cents: a.price_cents,
    discount_cents: a.discount_cents ?? 0,
    deposit_cents: a.deposit_cents ?? 0,
    deposit_paid: a.deposit_paid !== false,
    payment_due_at: a.payment_due_at ?? null,
    duration_min: a.duration_min,
    service_id: a.service_id,
    service_ids: items.map((i) => i.service_id),
    service: items.map((i) => i.name).join(" + "),
    services: items.map((i) => ({
      name: i.name,
      price_cents: i.price_cents,
      duration_min: i.duration_min,
    })),
    barber_id: a.barber_id,
    barber: byId("barbers", a.barber_id)?.name,
    customer_first_name: String(c?.name ?? "").split(" ")[0],
    can_change:
      ["pendente", "confirmado"].includes(a.status as string) &&
      t(a.starts_at) - now() >= (s.cancel_min_hours as number) * 3600_000,
    cancel_min_hours: s.cancel_min_hours,
    politica: s.politica_cancelamento,
    shop: { nome: s.nome, whatsapp: s.whatsapp, endereco: s.endereco },
  };
}

const byToken = (tok: unknown) =>
  T("appointments").find((a) => a._token && a._token === tok) ?? fail("RESERVA_NAO_ENCONTRADA");

/* ---------------- fidelidade ---------------- */
function stamps(customer: unknown) {
  const last = T("loyalty_redemptions")
    .filter((r) => r.customer_id === customer)
    .reduce((m, r) => Math.max(m, t(r.redeemed_at)), -Infinity);
  return T("appointments").filter(
    (a) => a.customer_id === customer && a.status === "concluido" && t(a.starts_at) > last,
  ).length;
}

/* ---------------- painel ---------------- */
function dashboard(from: string, to: string, barberArg: string | null) {
  const st = requireStaff();
  const owner = st.role === "dono";
  const barber = owner ? barberArg : (st.barber_id as string);
  const t0 = t(atLocal(from, "00:00"));
  const t1 = t(atLocal(addDaysStr(to, 1), "00:00"));
  const ap = T("appointments").filter(
    (a) => t(a.starts_at) >= t0 && t(a.starts_at) < t1 && (!barber || a.barber_id === barber),
  );
  const pay = T("payments").filter(
    (p) =>
      !p.voided_at &&
      t(p.paid_at) >= t0 &&
      t(p.paid_at) < t1 &&
      (!barber || p.barber_id === barber),
  );
  let cap = 0;
  for (const b of T("barbers").filter((x) => x.active && (!barber || x.id === barber)))
    for (let d = from; d <= to; d = addDaysStr(d, 1))
      for (const [a, z] of workRanges(b.id as string, d)) {
        const blocked = T("time_blocks")
          .filter(
            (x) =>
              (x.barber_id === b.id || x.barber_id == null) &&
              t(x.starts_at) < z &&
              t(x.ends_at) > a,
          )
          .reduce(
            (m, x) => m + (Math.min(t(x.ends_at), z) - Math.max(t(x.starts_at), a)) / 60000,
            0,
          );
        cap += Math.max((z - a) / 60000 - blocked, 0);
      }
  const act = ap.filter((a) => ACTIVE.includes(a.status as string));
  const used = act.reduce((m, a) => m + (a.duration_min as number), 0);
  const porStatus: Record<string, number> = {};
  ap.forEach((a) => (porStatus[a.status as string] = (porStatus[a.status as string] ?? 0) + 1));
  const top: Record<string, number> = {};
  act.forEach((a) => {
    const n = byId("services", a.service_id)?.name as string;
    top[n] = (top[n] ?? 0) + 1;
  });
  const paidBy: Record<string, number> = {};
  T("payments").forEach((p) => {
    if (!p.voided_at && p.appointment_id)
      paidBy[p.appointment_id as string] =
        (paidBy[p.appointment_id as string] ?? 0) + (p.amount_cents as number);
  });
  const serie = [];
  for (let d = from; d <= to; d = addDaysStr(d, 1))
    serie.push({
      dia: d,
      atendimentos: act.filter((a) => localDay(a.starts_at as string) === d).length,
      recebido_cents: owner
        ? pay
            .filter((p) => localDay(p.paid_at as string) === d)
            .reduce((m, p) => m + (p.amount_cents as number), 0)
        : null,
    });
  const porMetodo: Record<string, number> = {};
  pay.forEach(
    (p) =>
      (porMetodo[p.method as string] =
        (porMetodo[p.method as string] ?? 0) + (p.amount_cents as number)),
  );
  const cust = T("customers").filter((c) => !c.anonymized_at);
  return {
    periodo: { de: from, ate: to },
    agendamentos: ap.length,
    por_status: porStatus,
    cancelamentos: porStatus["cancelado"] ?? 0,
    faltas: porStatus["falta"] ?? 0,
    ocupacao: cap > 0 ? Math.round((used / cap) * 10000) / 10000 : null,
    minutos_ocupados: used,
    minutos_disponiveis: cap,
    clientes_total: cust.length,
    clientes_novos: cust.filter((c) => t(c.created_at) >= t0 && t(c.created_at) < t1).length,
    servicos_top: Object.entries(top)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([nome, n]) => ({ nome, n })),
    serie,
    financeiro: owner
      ? {
          recebido_cents: pay.reduce((m, p) => m + (p.amount_cents as number), 0),
          agendado_cents: act.reduce((m, a) => m + (a.price_cents as number), 0),
          pendente_cents: ap
            .filter((a) => a.status === "concluido")
            .reduce(
              (m, a) => m + Math.max((a.price_cents as number) - (paidBy[a.id as string] ?? 0), 0),
              0,
            ),
          despesas_cents: T("expenses")
            .filter((e) => !e.voided_at && String(e.spent_on) >= from && String(e.spent_on) <= to)
            .reduce((m, e) => m + (e.amount_cents as number), 0),
          por_metodo: porMetodo,
        }
      : null,
    por_barbeiro: T("barbers")
      .filter((b) => !barber || b.id === barber)
      .sort((a, b) => (a.sort as number) - (b.sort as number))
      .map((b) => ({
        id: b.id,
        nome: b.name,
        atendimentos: act.filter((a) => a.barber_id === b.id).length,
        recebido_cents: owner
          ? pay
              .filter((p) => p.barber_id === b.id)
              .reduce((m, p) => m + (p.amount_cents as number), 0)
          : null,
      })),
  };
}

/* ---------------- funções (rpc) ---------------- */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = any;
const RPC: Record<string, (a: Args) => unknown> = {
  available_slots_v2: (a) =>
    availableSlots(a.p_services as string[], a.p_day as string, (a.p_barber as string) ?? null),
  available_slots: (a) =>
    availableSlots([a.p_service as string], a.p_day as string, (a.p_barber as string) ?? null),
  available_days_v2: (a) =>
    availableDaysFor(svcList(a.p_services as string[]), (a.p_barber as string) ?? null),
  available_days: (a) => availableDaysFor([a.p_service as string], (a.p_barber as string) ?? null),
  quote_booking: (a) => {
    const s = S();
    const ids = svcList(a.p_services as string[]);
    if (!ids.length || ids.length > 5 || ids.some((id) => !byId("services", id)))
      return { error: "SERVICO_INDISPONIVEL", detail: "Escolha ao menos um serviço." };
    const pr = cartPricing(ids, (a.p_barber as string) ?? null);
    const cp = couponCheck(a.p_coupon, pr.sub);
    if ("error" in cp) return { error: cp.error, detail: cp.detail };
    const total = pr.sub - cp.discount;
    return {
      subtotal_cents: pr.sub,
      discount_cents: cp.discount,
      total_cents: total,
      deposit_cents: Math.round((total * (s.deposit_pct as number)) / 100),
      duration_min: pr.dur,
      coupon_code: cp.code,
    };
  },
  book_appointment_v2: (a) => {
    const s = S();
    if (!s.booking_enabled) return { error: "AGENDA_FECHADA" };
    const name = String(a.p_name ?? "").trim();
    const phone = normPhone(a.p_phone);
    if (name.length < 2) return { error: "NOME_INVALIDO" };
    if (!phone) return { error: "TELEFONE_INVALIDO" };
    const ids = svcList(a.p_services as string[]);
    if (!ids.length || ids.length > 5 || new Set(ids).size !== ids.length)
      return { error: "SERVICO_INDISPONIVEL" };
    if (ids.some((id) => !byId("services", id)?.active)) return { error: "SERVICO_INDISPONIVEL" };
    const start = t(a.p_starts_at);
    const barber = pickBarber(ids, start, (a.p_barber as string) ?? null);
    if (!barber) {
      const p = a.p_barber
        ? slotProblem(a.p_barber as string, ids, start, null, true, false)
        : "HORARIO_INDISPONIVEL";
      return { error: p ?? "HORARIO_INDISPONIVEL" };
    }
    const pr = cartPricing(ids, barber);
    const cp = couponCheck(a.p_coupon, pr.sub);
    if ("error" in cp) return { error: cp.error, detail: cp.detail };
    const total = pr.sub - cp.discount;
    const dep = Math.round((total * (s.deposit_pct as number)) / 100);
    // sinal não pago no prazo sai da agenda (igual ao banco)
    for (const x of T("appointments"))
      if (
        x.deposit_paid === false &&
        x.payment_due_at &&
        t(x.payment_due_at) < now() &&
        ["pendente", "confirmado"].includes(x.status as string)
      )
        Object.assign(x, {
          status: "cancelado",
          cancelled_at: new Date().toISOString(),
          cancel_reason: "Sinal não pago no prazo",
        });
    const c = customerFor(name, phone, a.p_email as string | null);
    const active = T("appointments").filter(
      (x) =>
        x.customer_id === c.id &&
        ["pendente", "confirmado"].includes(x.status as string) &&
        t(x.starts_at) > now(),
    );
    if (active.length >= (s.max_active_per_phone as number)) return { error: "LIMITE_RESERVAS" };
    const token = uid("tok").replace(/-/g, "");
    const row: Row = {
      id: uid("a"),
      customer_id: c.id,
      barber_id: barber,
      service_id: ids[0],
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(start + pr.dur * 60_000).toISOString(),
      status: s.auto_confirm ? "confirmado" : "pendente",
      price_cents: total,
      duration_min: pr.dur,
      discount_cents: cp.discount,
      coupon_code: cp.code,
      deposit_cents: dep,
      deposit_paid: dep === 0,
      payment_due_at: dep > 0 ? new Date(now() + 30 * 60_000).toISOString() : null,
      _items: pr.items,
      source: "site",
      customer_note: String(a.p_note ?? "").slice(0, 300),
      internal_note: "",
      created_at: new Date().toISOString(),
      cancelled_at: null,
      cancelled_by: null,
      cancel_reason: "",
      _token: token,
    };
    T("appointments").push(row);
    if (cp.code && cp.row) cp.row.uses = Number(cp.row.uses) + 1;
    audit("reserva", "appointment");
    return {
      id: row.id,
      token,
      status: row.status,
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      barber: byId("barbers", barber)?.name,
      service: pr.items.map((i) => i.name).join(" + "),
      price_cents: total,
      discount_cents: cp.discount,
      deposit_cents: dep,
      payment_due_at: row.payment_due_at,
    };
  },
  book_appointment: (a) => RPC["book_appointment_v2"]!({ ...a, p_services: [a.p_service] }),
  staff_set_deposit: (a) => {
    requireStaff();
    const ap = T("appointments").find((x) => x.id === a.p_id);
    if (!ap) fail("NAO_ENCONTRADO");
    if (!Number(ap.deposit_cents)) fail("SEM_SINAL");
    ap.deposit_paid = !!a.p_paid;
    if (a.p_paid) ap.payment_due_at = null;
    save();
    return null;
  },
  get_booking: (a) => publicBooking(byToken(a.p_token)),

  cancel_booking: (a) => {
    const ap = byToken(a.p_token);
    if (!publicBooking(ap).can_change) fail("PRAZO_ENCERRADO");
    Object.assign(ap, {
      status: "cancelado",
      cancelled_at: new Date().toISOString(),
      cancelled_by: "cliente",
      cancel_reason: String(a.p_reason ?? ""),
    });
    return publicBooking(ap);
  },
  reschedule_booking: (a) => {
    const ap = byToken(a.p_token);
    if (!publicBooking(ap).can_change) fail("PRAZO_ENCERRADO");
    const start = t(a.p_starts_at);
    const old = ap.status;
    ap.status = "cancelado";
    const barber = pickBarber(
      itemsOf(ap).map((i) => i.service_id as string),
      start,
      (a.p_barber as string) ?? null,
    );
    ap.status = old;
    if (!barber) fail("HORARIO_INDISPONIVEL");
    Object.assign(ap, {
      barber_id: barber,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(start + (ap.duration_min as number) * 60_000).toISOString(),
    });
    return publicBooking(ap);
  },
  get_loyalty: (a) => {
    const ap = byToken(a.p_token);
    const s = S();
    if (!s.fidelidade_ativa) return { ativo: false };
    return {
      ativo: true,
      meta: s.fidelidade_meta,
      premio: s.fidelidade_premio,
      selos: Math.min(stamps(ap.customer_id), s.fidelidade_meta as number),
    };
  },
  join_waitlist: (a) => {
    const s = S();
    const name = String(a.p_name ?? "").trim();
    const phone = normPhone(a.p_phone);
    const today = localDay(now());
    const day = String(a.p_day ?? "");
    if (name.length < 2) return { error: "NOME_INVALIDO" };
    if (!phone) return { error: "TELEFONE_INVALIDO" };
    if (!day || day < today || day > addDaysStr(today, s.max_days_ahead as number))
      return { error: "DATA_INVALIDA" };
    const w = T("waitlist");
    const ex = w.find((x) => x.phone === phone && x.day === day && x.status === "aguardando");
    const data = {
      name,
      period: a.p_period ?? "qualquer",
      service_id: a.p_service ?? null,
      barber_id: a.p_barber ?? null,
      note: String(a.p_note ?? "").slice(0, 300),
      updated_at: new Date().toISOString(),
    };
    if (ex) {
      Object.assign(ex, data);
      return { ok: true, id: ex.id };
    }
    if (
      w.filter((x) => x.phone === phone && x.status === "aguardando" && String(x.day) >= today)
        .length >= 3
    )
      return { error: "LIMITE_ESPERA" };
    const row = {
      id: uid("w"),
      phone,
      day,
      status: "aguardando",
      created_at: new Date().toISOString(),
      ...data,
    };
    w.push(row);
    return { ok: true, id: row.id };
  },

  staff_create_appointment: (a) => {
    const st = requireStaff();
    if (st.role !== "dono" && st.barber_id !== a.p_barber) fail("SEM_PERMISSAO");
    const svc = byId("services", a.p_service) ?? fail("SERVICO_INDISPONIVEL");
    const start = t(a.p_starts_at);
    const p = slotProblem(
      a.p_barber as string,
      [svc.id as string],
      start,
      null,
      false,
      Boolean(a.p_force),
    );
    if (p) fail(p);
    let cid = a.p_customer as string | null;
    if (!cid) {
      const ph = a.p_phone ? normPhone(a.p_phone) : null;
      if (a.p_phone && !ph) fail("TELEFONE_INVALIDO");
      const name = String(a.p_name ?? "").trim();
      if (name.length < 2) fail("NOME_INVALIDO");
      cid = ph
        ? (customerFor(name, ph).id as string)
        : (() => {
            const c = {
              id: uid("c"),
              name,
              phone: null,
              email: null,
              notes: "",
              created_at: new Date().toISOString(),
              anonymized_at: null,
            };
            T("customers").push(c);
            return c.id;
          })();
    }
    const id = uid("a");
    T("appointments").push({
      id,
      customer_id: cid,
      barber_id: a.p_barber,
      service_id: svc.id,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(start + (svc.duration_min as number) * 60_000).toISOString(),
      status: a.p_status ?? "confirmado",
      price_cents: svc.price_cents ?? 0,
      duration_min: svc.duration_min,
      source: "equipe",
      customer_note: "",
      internal_note: String(a.p_note ?? ""),
      created_at: new Date().toISOString(),
      cancelled_at: null,
      cancelled_by: null,
      cancel_reason: "",
      _token: uid("tok").replace(/-/g, ""),
    });
    return id;
  },
  staff_set_status: (a) => {
    const st = requireStaff();
    const ap = byId("appointments", a.p_id) ?? fail("NAO_ENCONTRADO");
    if (st.role !== "dono" && st.barber_id !== ap.barber_id) fail("SEM_PERMISSAO");
    if (["concluido", "falta"].includes(a.p_status as string) && t(ap.starts_at) > now())
      fail("AINDA_NAO_ACONTECEU");
    if (a.p_status === "cancelado" && !String(a.p_reason ?? "").trim()) fail("MOTIVO_OBRIGATORIO");
    ap.status = a.p_status;
    if (a.p_status === "cancelado")
      Object.assign(ap, {
        cancelled_at: new Date().toISOString(),
        cancelled_by: "equipe",
        cancel_reason: a.p_reason,
      });
    return null;
  },
  staff_reschedule: (a) => {
    requireStaff();
    const ap = byId("appointments", a.p_id) ?? fail("NAO_ENCONTRADO");
    const services = a.p_service
      ? [a.p_service as string]
      : itemsOf(ap).map((i) => i.service_id as string);
    const barber = (a.p_barber as string) ?? (ap.barber_id as string);
    const start = t(a.p_starts_at);
    const p = slotProblem(barber, services, start, ap.id as string, false, Boolean(a.p_force));
    if (p) fail(p);
    const pr = cartPricing(services, barber);
    if (a.p_service) ap._items = pr.items;
    Object.assign(ap, {
      barber_id: barber,
      service_id: services[0],
      duration_min: pr.dur,
      price_cents: a.p_service ? pr.sub : ap.price_cents,
      starts_at: new Date(start).toISOString(),
      ends_at: new Date(start + pr.dur * 60_000).toISOString(),
    });
    return null;
  },
  staff_update_note: (a) => {
    requireStaff();
    const ap = byId("appointments", a.p_id) ?? fail("NAO_ENCONTRADO");
    ap.internal_note = String(a.p_note ?? "");
    return null;
  },
  owner_delete_appointment: (a) => {
    requireOwner();
    const ap = byId("appointments", a.p_id) ?? fail("NAO_ENCONTRADO");
    if (T("payments").some((p) => p.appointment_id === ap.id && !p.voided_at))
      fail("TEM_PAGAMENTO");
    if (T("commission_entries").some((c) => c.appointment_id === ap.id)) fail("TEM_REMUNERACAO");
    db["appointments"] = T("appointments").filter((x) => x.id !== ap.id);
    return null;
  },
  owner_record_payment: (a) => {
    requireOwner();
    if (!a.p_amount_cents || (a.p_amount_cents as number) <= 0) fail("VALOR_INVALIDO");
    const ap = a.p_appointment
      ? (byId("appointments", a.p_appointment) ?? fail("NAO_ENCONTRADO"))
      : null;
    if (ap?.status === "cancelado") fail("CANCELADO");
    const id = uid("p");
    T("payments").push({
      id,
      appointment_id: ap?.id ?? null,
      barber_id: ap?.barber_id ?? null,
      amount_cents: a.p_amount_cents,
      method: a.p_method,
      paid_at: a.p_paid_at ?? new Date().toISOString(),
      note: String(a.p_note ?? ""),
      voided_at: null,
      void_reason: "",
    });
    audit("pagamento", "payment");
    return id;
  },
  owner_void_payment: (a) => {
    requireOwner();
    if (!String(a.p_reason ?? "").trim()) fail("MOTIVO_OBRIGATORIO");
    const p = byId("payments", a.p_id) ?? fail("NAO_ENCONTRADO");
    Object.assign(p, { voided_at: new Date().toISOString(), void_reason: a.p_reason });
    return null;
  },
  owner_void_expense: (a) => {
    requireOwner();
    if (!String(a.p_reason ?? "").trim()) fail("MOTIVO_OBRIGATORIO");
    const e = byId("expenses", a.p_id) ?? fail("NAO_ENCONTRADO");
    Object.assign(e, { voided_at: new Date().toISOString(), void_reason: a.p_reason });
    return null;
  },
  owner_anonymize_customer: (a) => {
    requireOwner();
    const c = byId("customers", a.p_id) ?? fail("CLIENTE_INVALIDO");
    if (
      T("appointments").some(
        (x) =>
          x.customer_id === c.id &&
          ["pendente", "confirmado"].includes(x.status as string) &&
          t(x.starts_at) > now(),
      )
    )
      fail("TEM_RESERVA_FUTURA");
    Object.assign(c, {
      name: "Cliente anonimizado",
      phone: null,
      email: null,
      notes: "",
      anonymized_at: new Date().toISOString(),
    });
    return null;
  },
  owner_set_staff: (a) => {
    requireOwner();
    if (a.p_role === "barbeiro" && !a.p_barber) fail("BARBEIRO_OBRIGATORIO");
    const user = `u-${String(a.p_email).replace(/\W/g, "")}`;
    const ex = T("staff").find((s) => s.user_id === user);
    const row = {
      user_id: user,
      role: a.p_role,
      barber_id: a.p_barber ?? null,
      display_name: a.p_name ?? "",
      created_at: new Date().toISOString(),
    };
    if (ex) Object.assign(ex, row);
    else T("staff").push(row);
    return user;
  },
  owner_remove_staff: (a) => {
    const st = requireOwner();
    if (st.user_id === a.p_user) fail("NAO_REMOVA_A_SI");
    db["staff"] = T("staff").filter((s) => s.user_id !== a.p_user);
    return null;
  },
  dashboard_stats: (a) =>
    dashboard(a.p_from as string, a.p_to as string, (a.p_barber as string) ?? null),

  /* ---- crescimento ---- */
  owner_subscribe: (a) => {
    requireOwner();
    const pl = T("plans").find((p) => p.id === a.p_plan && p.active) ?? fail("PLANO_INDISPONIVEL");
    if (T("subscriptions").some((s) => s.customer_id === a.p_customer && s.status !== "cancelada"))
      fail("JA_ASSINANTE");
    const today = localDay(now());
    const id = uid("sub");
    T("subscriptions").push({
      id,
      customer_id: a.p_customer,
      plan_id: pl.id,
      status: "ativa",
      price_cents: pl.price_cents,
      started_on: today,
      next_due_on: addDaysStr(today, 30),
      note: String(a.p_note ?? ""),
      created_at: new Date().toISOString(),
      cancelled_at: null,
    });
    return id;
  },
  owner_subscription_charge: (a) => {
    requireOwner();
    const su = byId("subscriptions", a.p_id) ?? fail("NAO_ENCONTRADO");
    if (su.status === "cancelada") fail("CANCELADO");
    const pl = byId("plans", su.plan_id);
    const id = uid("p");
    T("payments").push({
      id,
      appointment_id: null,
      barber_id: null,
      amount_cents: su.price_cents,
      method: a.p_method,
      paid_at: new Date().toISOString(),
      note: `Clube: ${pl?.name ?? ""}`,
      voided_at: null,
      void_reason: "",
    });
    const base =
      String(su.next_due_on) < addDaysStr(localDay(now()), -31)
        ? addDaysStr(localDay(now()), -31)
        : String(su.next_due_on);
    const d = new Date(`${base}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    Object.assign(su, { next_due_on: d.toISOString().slice(0, 10), status: "ativa" });
    return id;
  },
  owner_subscription_status: (a) => {
    requireOwner();
    const su =
      T("subscriptions").find((s) => s.id === a.p_id && s.status !== "cancelada") ??
      fail("NAO_ENCONTRADO");
    Object.assign(su, {
      status: a.p_status,
      cancelled_at: a.p_status === "cancelada" ? new Date().toISOString() : null,
    });
    return null;
  },
  staff_loyalty: (a) => {
    requireStaff();
    const s = S();
    const v = stamps(a.p_customer);
    return {
      ativo: s.fidelidade_ativa,
      meta: s.fidelidade_meta,
      premio: s.fidelidade_premio,
      selos: v,
      pode_resgatar: Boolean(s.fidelidade_ativa) && v >= (s.fidelidade_meta as number),
      resgates: T("loyalty_redemptions").filter((r) => r.customer_id === a.p_customer).length,
    };
  },
  staff_loyalty_redeem: (a) => {
    requireStaff();
    const s = S();
    if (!s.fidelidade_ativa) fail("FIDELIDADE_DESATIVADA");
    if (stamps(a.p_customer) < (s.fidelidade_meta as number)) fail("SELOS_INSUFICIENTES");
    T("loyalty_redemptions").push({
      id: uid("lr"),
      customer_id: a.p_customer,
      redeemed_at: new Date().toISOString(),
      note: String(a.p_note ?? ""),
      created_by: session?.user.id,
    });
    return null;
  },
  owner_return_list: (a) => {
    requireOwner();
    const s = S();
    const days = Math.max(7, Math.min(Number(a.p_days ?? s.retorno_dias), 365));
    const out = [];
    for (const c of T("customers").filter((x) => !x.anonymized_at && x.phone)) {
      const mine = T("appointments").filter((x) => x.customer_id === c.id);
      const done = mine
        .filter((x) => x.status === "concluido")
        .sort((x, y) => t(y.starts_at) - t(x.starts_at));
      const last = done[0];
      if (!last || t(last.starts_at) >= now() - days * 86400_000) continue;
      if (
        mine.some(
          (x) => ["pendente", "confirmado"].includes(x.status as string) && t(x.starts_at) > now(),
        )
      )
        continue;
      out.push({
        id: c.id,
        nome: c.name,
        telefone: c.phone,
        ultima_visita: last.starts_at,
        dias: Math.round(
          (t(atLocal(localDay(now()), "00:00")) -
            t(atLocal(localDay(last.starts_at as string), "00:00"))) /
            86400_000,
        ),
        ultimo_servico: byId("services", last.service_id)?.name,
        profissional: byId("barbers", last.barber_id)?.name,
        visitas: done.length,
      });
    }
    return out.sort((x, y) => t(x.ultima_visita) - t(y.ultima_visita));
  },
  staff_waitlist_status: (a) => {
    requireStaff();
    const w = byId("waitlist", a.p_id) ?? fail("NAO_ENCONTRADO");
    Object.assign(w, { status: a.p_status, updated_at: new Date().toISOString() });
    return null;
  },
  owner_stock_move: (a) => {
    requireOwner();
    const pr = byId("products", a.p_product) ?? fail("NAO_ENCONTRADO");
    const qty = Number(a.p_qty);
    if (!Number.isInteger(qty) || qty < 0 || (a.p_kind !== "ajuste" && qty === 0))
      fail("QUANTIDADE_INVALIDA");
    const k = a.p_kind as string;
    const delta =
      k === "entrada" ? qty : k === "venda" || k === "perda" ? -qty : qty - (pr.qty as number);
    if ((pr.qty as number) + delta < 0) fail("ESTOQUE_INSUFICIENTE");
    if (k === "ajuste" && delta === 0) return { qty: pr.qty };
    const unit = (a.p_unit_cents as number) ?? (k === "venda" ? pr.price_cents : pr.cost_cents);
    let payId: string | null = null;
    if (k === "venda" && a.p_method && unit * qty > 0) {
      payId = uid("p");
      T("payments").push({
        id: payId,
        appointment_id: null,
        barber_id: null,
        amount_cents: unit * qty,
        method: a.p_method,
        paid_at: new Date().toISOString(),
        note: `Produto: ${qty}x ${pr.name}`,
        voided_at: null,
        void_reason: "",
      });
    }
    pr.qty = (pr.qty as number) + delta;
    T("stock_moves").push({
      id: uid("mv"),
      product_id: pr.id,
      kind: k,
      delta,
      unit_cents: unit,
      payment_id: payId,
      note: String(a.p_note ?? ""),
      at: new Date().toISOString(),
    });
    return { qty: pr.qty, payment_id: payId };
  },
};

/* ---------------- consultas (.from) ---------------- */
type Filter = (r: Row) => boolean;
Object.assign(
  RPC,
  commissionRpc({ T, S, byId, requireStaff, requireOwner, fail, audit, uid, localDay }),
);
const equipe = equipeRpc({
  T,
  byId,
  me,
  requireStaff,
  requireOwner,
  fail,
  audit,
  uid,
  localDay,
  atLocal,
  addDaysStr,
  weekdayOf,
  workRanges,
});
Object.assign(RPC, equipe.rpc);
{
  // ganhos respeitam a permissão delegada, como no banco
  const statement = RPC["commission_statement"]!;
  RPC["commission_statement"] = (a) => {
    const st = requireStaff();
    if (st.role !== "dono" && st.perm_ganhos === false) fail("SEM_PERMISSAO");
    return statement(a);
  };
}

function likeRe(p: string) {
  return new RegExp("^" + p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", "i");
}
function splitTop(s: string) {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function project(table: string, row: Row, sel: string): Row {
  const parts = splitTop(sel || "*");
  let out: Row = {};
  for (const p of parts) {
    const m = /^(?:(\w+):)?(\w+)\(([^)]*)\)$/.exec(p);
    if (m) {
      const alias = m[1] ?? m[2]!;
      if (m[2] === "appointment_items") {
        // itens da reserva: vários por linha, do mesmo jeito que o PostgREST devolve
        out[alias] = T("appointment_items")
          .filter((i) => i.appointment_id === row.id)
          .sort((x, y) => Number(x.ordem) - Number(y.ordem))
          .map((i) => project(m[2]!, i, m[3]!));
        continue;
      }
      const singular = alias.replace(/s$/, "");
      const ref = byId(m[2]!, row[`${singular}_id`]);
      out[alias] = ref ? project(m[2]!, ref, m[3]!) : null;
    } else if (p === "*") {
      out = { ...out, ...row };
    } else out[p] = row[p];
  }
  for (const k of Object.keys(out)) if (k.startsWith("_")) delete out[k];
  void table;
  return out;
}

class Query implements PromiseLike<{ data: unknown; error: unknown; count: number | null }> {
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private conflict = "id";
  private payload: Row | Row[] | null = null;
  private filters: Filter[] = [];
  private orders: [string, boolean][] = [];
  private from_: number | null = null;
  private to_: number | null = null;
  private lim: number | null = null;
  private one = false;
  private sel = "*";
  private returning = false;
  private wantCount = false;
  constructor(private table: string) {}
  select(cols = "*", opts?: { count?: string }) {
    if (this.op === "select") this.sel = cols;
    else this.returning = true;
    this.sel = cols;
    if (opts?.count) this.wantCount = true;
    return this;
  }
  upsert(rows: Row | Row[], opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = rows;
    this.conflict = opts?.onConflict ?? "id";
    return this;
  }
  insert(rows: Row | Row[]) {
    this.op = "insert";
    this.payload = rows;
    return this;
  }
  update(v: Row) {
    this.op = "update";
    this.payload = v;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(c: string, v: unknown) {
    this.filters.push((r) => r[c] === v);
    return this;
  }
  neq(c: string, v: unknown) {
    this.filters.push((r) => r[c] !== v);
    return this;
  }
  gt(c: string, v: unknown) {
    this.filters.push((r) => cmp(r[c], v) > 0);
    return this;
  }
  gte(c: string, v: unknown) {
    this.filters.push((r) => cmp(r[c], v) >= 0);
    return this;
  }
  lt(c: string, v: unknown) {
    this.filters.push((r) => cmp(r[c], v) < 0);
    return this;
  }
  lte(c: string, v: unknown) {
    this.filters.push((r) => cmp(r[c], v) <= 0);
    return this;
  }
  in(c: string, vs: unknown[]) {
    this.filters.push((r) => vs.includes(r[c]));
    return this;
  }
  is(c: string, v: unknown) {
    this.filters.push((r) => (v === null ? r[c] == null : r[c] === v));
    return this;
  }
  ilike(c: string, p: string) {
    const re = likeRe(p);
    this.filters.push((r) => re.test(String(r[c] ?? "")));
    return this;
  }
  or(expr: string) {
    const conds = expr.split(",").map((x) => {
      const [c, op, ...rest] = x.split(".");
      const v = rest.join(".");
      if (op === "ilike") {
        const re = likeRe(v);
        return (r: Row) => re.test(String(r[c!] ?? ""));
      }
      return (r: Row) => String(r[c!]) === v;
    });
    this.filters.push((r) => conds.some((f) => f(r)));
    return this;
  }
  order(c: string, o?: { ascending?: boolean }) {
    this.orders.push([c, o?.ascending !== false]);
    return this;
  }
  range(a: number, b: number) {
    this.from_ = a;
    this.to_ = b;
    return this;
  }
  limit(n: number) {
    this.lim = n;
    return this;
  }
  single() {
    this.one = true;
    return this;
  }
  maybeSingle() {
    this.one = true;
    return this;
  }
  private exec() {
    const rows = T(this.table);
    if (this.op !== "select") {
      // mesmas regras do banco real: equipe escreve clientes e bloqueios; o resto é só do dono
      requireStaff();
      if (!["customers", "time_blocks"].includes(this.table) && !isOwner()) fail("SEM_PERMISSAO");
    }
    const match = (r: Row) => this.filters.every((f) => f(r));
    if (this.op === "upsert") {
      for (const r of Array.isArray(this.payload) ? this.payload : [this.payload!]) {
        const hit = rows.find((x) => x[this.conflict] === r[this.conflict]);
        if (hit) Object.assign(hit, r);
        else rows.push(withDefaults(this.table, r));
      }
      save();
      return { data: null, count: null };
    }
    if (this.op === "insert") {
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((r) =>
        withDefaults(this.table, r),
      );
      if (this.table === "customers")
        for (const r of list)
          if (r.phone && rows.some((x) => x.phone === r.phone))
            throw new DemoErr("duplicado", "23505");
      rows.push(...list);
      save();
      const data = this.returning ? list.map((r) => project(this.table, r, this.sel)) : null;
      return { data: this.one ? (data?.[0] ?? null) : data, count: null };
    }
    if (this.op === "update") {
      const hit = rows.filter(match);
      hit.forEach((r) => Object.assign(r, this.payload));
      save();
      const data = this.returning ? hit.map((r) => project(this.table, r, this.sel)) : null;
      return { data: this.one ? (data?.[0] ?? null) : data, count: null };
    }
    if (this.op === "delete") {
      db[this.table] = rows.filter((r) => !match(r));
      save();
      return { data: null, count: null };
    }
    let out = rows.filter(match);
    if (this.table === "plans" && !session) out = out.filter((p) => p.active);
    for (const [c, asc] of [...this.orders].reverse())
      out = [...out].sort((a, b) => cmp(a[c], b[c]) * (asc ? 1 : -1));
    const total = out.length;
    if (this.from_ != null) out = out.slice(this.from_, (this.to_ ?? out.length - 1) + 1);
    if (this.lim != null) out = out.slice(0, this.lim);
    const data = out.map((r) => project(this.table, r, this.sel));
    if (this.one) {
      if (!data.length) throw new DemoErr("NAO_ENCONTRADO");
      return { data: data[0], count: null };
    }
    return { data, count: this.wantCount ? total : null };
  }
  then<A, B>(
    ok?:
      ((v: { data: unknown; error: unknown; count: number | null }) => A | PromiseLike<A>) | null,
    ko?: ((e: unknown) => B | PromiseLike<B>) | null,
  ) {
    return delay()
      .then(() => {
        try {
          const r = this.exec();
          return { ...r, error: null };
        } catch (e) {
          const err = e as DemoErr;
          return { data: null, error: { message: err.message, code: err.code }, count: null };
        }
      })
      .then(ok, ko);
  }
}
function cmp(a: unknown, b: unknown) {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const sa = String(a);
  const sb = String(b);
  // datas ISO com fuso diferentes: compara como tempo
  if (/^\d{4}-\d{2}-\d{2}T/.test(sa) && /^\d{4}-\d{2}-\d{2}T/.test(sb)) return t(sa) - t(sb);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function withDefaults(table: string, r: Row): Row {
  const nowIso = new Date().toISOString();
  const base: Row = { ...r };
  if (!["barber_services", "staff", "business_hours", "settings"].includes(table) && !base.id)
    base.id = uid(table.slice(0, 2));
  if (["customers", "plans", "products", "subscriptions", "waitlist"].includes(table))
    base.created_at ??= nowIso;
  if (table === "customers")
    Object.assign(base, {
      notes: base.notes ?? "",
      anonymized_at: null,
      email: base.email ?? null,
    });
  if (table === "expenses") Object.assign(base, { voided_at: null, void_reason: "" });
  if (table === "products")
    Object.assign(base, {
      qty: 0,
      active: base.active ?? true,
      sort: base.sort ?? 0,
      min_qty: base.min_qty ?? 0,
      cost_cents: base.cost_cents ?? 0,
    });
  if (table === "plans")
    Object.assign(base, {
      active: base.active ?? true,
      sort: base.sort ?? 0,
      perks: base.perks ?? [],
      highlight: base.highlight ?? false,
      description: base.description ?? "",
    });
  if (table === "barbers")
    Object.assign(base, {
      bio: base.bio ?? "",
      photo_url: base.photo_url ?? "",
      active: base.active ?? true,
      sort: base.sort ?? 0,
      commission_pct: base.commission_pct ?? 0,
    });
  if (table === "services")
    Object.assign(base, {
      description: base.description ?? "",
      active: base.active ?? false,
      sort: base.sort ?? 0,
    });
  return base;
}
const delay = () => new Promise<void>((r) => setTimeout(r, 120 + Math.random() * 160));

/* ---------------- cliente ---------------- */
export function createDemoClient() {
  return {
    from: (table: string) => new Query(table),
    rpc: (fn: string, args: Args = {}) => ({
      then<A, B>(
        ok?: ((v: { data: unknown; error: unknown }) => A | PromiseLike<A>) | null,
        ko?: ((e: unknown) => B | PromiseLike<B>) | null,
      ) {
        return delay()
          .then(() => {
            const f = RPC[fn];
            if (!f) return { data: null, error: { message: `função ${fn} não simulada` } };
            try {
              const data = f(args);
              save();
              return { data, error: null };
            } catch (e) {
              return {
                data: null,
                error: { message: (e as Error).message, code: (e as DemoErr).code },
              };
            }
          })
          .then(ok, ko);
      },
    }),
    functions: {
      invoke: async (name: string, opts: { body?: unknown } = {}) => {
        await delay();
        if (name !== "team-invite")
          return { data: null, error: { message: `função ${name} não simulada` } };
        try {
          const data = equipe.invite(opts.body);
          save();
          return { data, error: null };
        } catch (e) {
          const codigo = (e as Error).message;
          return {
            data: null,
            error: { message: codigo, context: { json: async () => ({ ok: false, codigo }) } },
          };
        }
      },
    },
    auth: {
      getSession: async () => ({ data: { session } }),
      resetPasswordForEmail: async () => {
        await delay();
        return { data: {}, error: null };
      },
      updateUser: async () => {
        await delay();
        return { data: { user: session?.user ?? null }, error: null };
      },
      onAuthStateChange: (cb: (e: string, s: Session | null) => void) => {
        listeners.add(cb);
        return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
      },
      signInWithPassword: async ({ email }: { email: string; password: string }) => {
        await delay();
        // colaborador cadastrado na demonstração entra com o e-mail do cadastro (qualquer senha)
        const known = T("staff").find(
          (x) => x.email && String(x.email).toLowerCase() === email.trim().toLowerCase(),
        );
        const isBarber = /barbeiro|lucas/i.test(email);
        const s: Session = {
          user: { id: known ? known.user_id : isBarber ? "u-barbeiro" : "u-dono", email },
          access_token: "demo",
        };
        if (known && !known.last_sign_in_at) known.last_sign_in_at = new Date().toISOString();
        save();
        setSession(s);
        return { data: { session: s, user: s.user }, error: null };
      },
      signOut: async () => {
        setSession(null);
        return { error: null };
      },
    },
  };
}
