import { sb } from "./supabase";
import { AppError, toAppError } from "./errors";
import type {
  Appointment,
  Barber,
  BarberHour,
  CommissionStatement,
  Conflict,
  HourRow,
  InviteInput,
  InviteResult,
  MyProfile,
  TeamOverview,
  BarberService,
  Coupon,
  BlockKind,
  BusinessHour,
  Customer,
  Dashboard,
  Expense,
  Loyalty,
  MoveKind,
  PayMethod,
  Period,
  Plan,
  Product,
  ReturnItem,
  StockMove,
  SubStatus,
  Subscription,
  WaitEntry,
  WaitStatus,
  Payment,
  PublicBooking,
  Role,
  Service,
  Settings,
  Slot,
  Staff,
  Status,
  TimeBlock,
} from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run<T>(p: PromiseLike<{ data: any; error: any }>): Promise<T> {
  let r;
  try {
    r = await p;
  } catch (e) {
    throw toAppError(e);
  }
  if (r.error) throw toAppError(r.error);
  return r.data as T;
}
const rpc = <T>(fn: string, args?: Record<string, unknown>) => run<T>(sb().rpc(fn, args));

/* ---------------- público ---------------- */
export const getSettings = () => run<Settings>(sb().from("settings").select("*").single());
export const getHours = () =>
  run<BusinessHour[]>(sb().from("business_hours").select("*").order("weekday"));
export const getServices = () =>
  run<Service[]>(sb().from("services").select("*").order("sort").order("name"));
/* Colunas públicas de barbers (o banco não libera mais as demais para o navegador). */
const BARBER_COLS = "id, name, bio, photo_url, active, sort";
export const getBarbers = () =>
  run<Barber[]>(sb().from("barbers").select(BARBER_COLS).order("sort").order("name"));
export const getBarberServices = () =>
  run<BarberService[]>(sb().from("barber_services").select("*"));
/* Aceita um serviço ou uma lista de serviços (o cliente pode combinar vários no mesmo horário). */
const ids = (services: string | string[]) => (Array.isArray(services) ? services : [services]);
export const availableDays = (services: string | string[], barber: string | null) =>
  rpc<{ day: string; slots: number }[]>("available_days_v2", {
    p_services: ids(services),
    p_barber: barber,
  });
export const availableSlots = (services: string | string[], day: string, barber: string | null) =>
  rpc<Slot[]>("available_slots_v2", { p_services: ids(services), p_day: day, p_barber: barber });

/** Preço, desconto e sinal antes de confirmar. Se o cupom for inválido, vem com "error". */
export interface Quote {
  subtotal_cents?: number;
  discount_cents?: number;
  total_cents?: number;
  deposit_cents?: number;
  duration_min?: number;
  coupon_code?: string | null;
  error?: string;
  detail?: string;
}
export const quoteBooking = (services: string[], barber: string | null, coupon: string | null) =>
  rpc<Quote>("quote_booking", { p_services: services, p_barber: barber, p_coupon: coupon || null });

export interface BookInput {
  services: string[];
  barber: string | null;
  starts_at: string;
  name: string;
  phone: string;
  email?: string;
  note?: string;
  coupon?: string | undefined;
}
export interface BookResult {
  id: string;
  token: string;
  status: Status;
  starts_at: string;
  ends_at: string;
  barber: string;
  service: string;
  price_cents: number;
  discount_cents: number;
  deposit_cents: number;
  payment_due_at: string | null;
}
export async function book(i: BookInput): Promise<BookResult> {
  const r = await rpc<BookResult & { error?: string; detail?: string }>("book_appointment_v2", {
    p_services: i.services,
    p_barber: i.barber,
    p_starts_at: i.starts_at,
    p_name: i.name,
    p_phone: i.phone,
    p_email: i.email || null,
    p_note: i.note || null,
    p_coupon: i.coupon || null,
  });
  if (r?.error) throw new AppError(r.error);
  return r;
}

/* ---------------- cupons (dono) ---------------- */
export const listCoupons = () =>
  run<Coupon[]>(sb().from("coupons").select("*").order("created_at", { ascending: false }));
export const saveCoupon = (c: Coupon) =>
  run(sb().from("coupons").upsert(c, { onConflict: "code" }));
export const deleteCoupon = (code: string) => run(sb().from("coupons").delete().eq("code", code));

/** Preço de um profissional em um serviço (vazio = volta ao preço padrão do serviço). */
export const saveBarberPrice = (barber: string, service: string, price_cents: number | null) =>
  run(
    sb()
      .from("barber_services")
      .update({ price_cents })
      .eq("barber_id", barber)
      .eq("service_id", service),
  );

/** Sinal recebido ou desfeito pelo dono ou barbeiro da agenda. */
export const setDeposit = (id: string, paid: boolean) =>
  rpc("staff_set_deposit", { p_id: id, p_paid: paid });
export const getBooking = (token: string) => rpc<PublicBooking>("get_booking", { p_token: token });
export const cancelBooking = (token: string, reason: string) =>
  rpc<PublicBooking>("cancel_booking", { p_token: token, p_reason: reason });
export const rescheduleBooking = (token: string, starts_at: string, barber: string | null) =>
  rpc<PublicBooking>("reschedule_booking", {
    p_token: token,
    p_starts_at: starts_at,
    p_barber: barber,
  });

/* ---------------- autenticação ---------------- */
export async function signIn(email: string, password: string) {
  return run(sb().auth.signInWithPassword({ email, password }));
}
export const signOut = () => sb().auth.signOut();
/** "Esqueci minha senha": o Supabase envia o e-mail (exige e-mail configurado no projeto). */
export const requestPasswordReset = (email: string) =>
  run(sb().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/senha` }));
/** Define a senha de quem chegou por convite ou recuperação (sessão criada pelo link). */
export const setPassword = (password: string) => run(sb().auth.updateUser({ password }));
export async function getMe(): Promise<Staff | null> {
  const { data } = await sb().auth.getSession();
  if (!data.session) return null;
  const rows = await run<Staff[]>(
    sb().from("staff").select("*").eq("user_id", data.session.user.id),
  );
  return rows[0] ?? null;
}

/* ---------------- equipe: agenda ---------------- */
const APPT_SELECT =
  "*, customer:customers(name, phone), items:appointment_items(name, ordem, price_cents, duration_min)";
export type { Appointment } from "./types";
export const listAppointments = (fromIso: string, toIso: string) =>
  run<Appointment[]>(
    sb()
      .from("appointments")
      .select(APPT_SELECT)
      .gte("starts_at", fromIso)
      .lt("starts_at", toIso)
      .order("starts_at"),
  );
export const customerAppointments = (customerId: string) =>
  run<Appointment[]>(
    sb()
      .from("appointments")
      .select(APPT_SELECT)
      .eq("customer_id", customerId)
      .order("starts_at", { ascending: false })
      .limit(200),
  );
export const staffCreate = (a: {
  service: string;
  barber: string;
  starts_at: string;
  customer?: string | null;
  name?: string;
  phone?: string;
  note?: string;
  force?: boolean;
  status?: Status;
}) =>
  rpc<string>("staff_create_appointment", {
    p_service: a.service,
    p_barber: a.barber,
    p_starts_at: a.starts_at,
    p_customer: a.customer ?? null,
    p_name: a.name ?? null,
    p_phone: a.phone ?? null,
    p_note: a.note ?? "",
    p_force: a.force ?? false,
    p_status: a.status ?? "confirmado",
  });
export const setStatus = (id: string, status: Status, reason = "") =>
  rpc<void>("staff_set_status", { p_id: id, p_status: status, p_reason: reason });
export const staffReschedule = (
  id: string,
  starts_at: string,
  barber: string | null,
  service: string | null,
  force: boolean,
) =>
  rpc<void>("staff_reschedule", {
    p_id: id,
    p_starts_at: starts_at,
    p_barber: barber,
    p_service: service,
    p_force: force,
  });
export const updateNote = (id: string, note: string) =>
  rpc<void>("staff_update_note", { p_id: id, p_note: note });
export const deleteAppointment = (id: string) =>
  rpc<void>("owner_delete_appointment", { p_id: id });

export const listBlocks = (fromIso: string, toIso: string) =>
  run<TimeBlock[]>(
    sb()
      .from("time_blocks")
      .select("*")
      .lt("starts_at", toIso)
      .gt("ends_at", fromIso)
      .order("starts_at"),
  );
export const createBlock = (b: {
  barber_id: string | null;
  kind: BlockKind;
  starts_at: string;
  ends_at: string;
  note: string;
}) => run(sb().from("time_blocks").insert(b));
export const deleteBlock = (id: string) => run(sb().from("time_blocks").delete().eq("id", id));

/* ---------------- clientes ---------------- */
export async function searchCustomers(q: string, page = 0, size = 30) {
  let query = sb()
    .from("customers")
    .select("*", { count: "exact" })
    .is("anonymized_at", null)
    .order("name")
    .range(page * size, page * size + size - 1);
  const t = q.trim();
  if (t) {
    const digits = t.replace(/\D/g, "");
    const safe = t.replace(/[%,()]/g, " ");
    query =
      digits.length >= 3
        ? query.or(`name.ilike.%${safe}%,phone.ilike.%${digits}%`)
        : query.ilike("name", `%${safe}%`);
  }
  let r;
  try {
    r = await query;
  } catch (e) {
    throw toAppError(e);
  }
  if (r.error) throw toAppError(r.error);
  return { rows: (r.data ?? []) as Customer[], total: r.count ?? 0 };
}
export const createCustomer = (c: {
  name: string;
  phone: string | null;
  email: string | null;
  notes: string;
}) => run<Customer>(sb().from("customers").insert(c).select().single());
export const updateCustomer = (
  id: string,
  c: Partial<Pick<Customer, "name" | "phone" | "email" | "notes">>,
) => run(sb().from("customers").update(c).eq("id", id));
export const anonymizeCustomer = (id: string) =>
  rpc<void>("owner_anonymize_customer", { p_id: id });

/* ---------------- cadastro (dono) ---------------- */
export const saveSettings = (s: Partial<Settings>) =>
  run(sb().from("settings").update(s).eq("id", true));
export const saveHour = (h: BusinessHour) =>
  run(
    sb()
      .from("business_hours")
      .update({
        closed: h.closed,
        opens: h.closed ? null : h.opens,
        closes: h.closed ? null : h.closes,
      })
      .eq("weekday", h.weekday),
  );
export const upsertBarber = (b: Partial<Barber>) =>
  b.id
    ? run<Barber>(sb().from("barbers").update(b).eq("id", b.id).select(BARBER_COLS).single())
    : run<Barber>(sb().from("barbers").insert(b).select(BARBER_COLS).single());
export const upsertService = (s: Partial<Service>) =>
  s.id ? run(sb().from("services").update(s).eq("id", s.id)) : run(sb().from("services").insert(s));
export const deleteService = (id: string) => run(sb().from("services").delete().eq("id", id));
/* Só mexe nos vínculos que mudaram: quem continua marcado mantém o preço próprio. */
export async function setBarberServices(barber: string, services: string[]) {
  const atuais = await run<{ service_id: string }[]>(
    sb().from("barber_services").select("service_id").eq("barber_id", barber),
  );
  const antes = new Set(atuais.map((x) => x.service_id));
  const sair = [...antes].filter((x) => !services.includes(x));
  const entrar = services.filter((x) => !antes.has(x));
  if (sair.length)
    await run(sb().from("barber_services").delete().eq("barber_id", barber).in("service_id", sair));
  if (entrar.length)
    await run(
      sb()
        .from("barber_services")
        .insert(entrar.map((service_id) => ({ barber_id: barber, service_id }))),
    );
}
export const getBarberHours = () =>
  run<BarberHour[]>(sb().from("barber_hours").select("*").order("weekday").order("starts"));
/** Horários passam por uma função do banco: valida, é atômica e avisa agendamentos afetados.
 *  Sem confirmar, nada é gravado se algum agendamento futuro ficar fora do novo expediente. */
export const setHours = (barber: string, rows: HourRow[], confirm = false) =>
  rpc<{ salvo: boolean; conflitos: Conflict[] }>("staff_set_hours", {
    p_barber: barber,
    p_rows: rows.map((r) => ({
      weekday: r.weekday,
      starts: r.starts.slice(0, 5),
      ends: r.ends.slice(0, 5),
    })),
    p_confirm: confirm,
  });
/** Usado na ficha do profissional (proprietário): confirma direto e devolve os conflitos para avisar. */
export const setBarberHours = (barber: string, rows: Omit<BarberHour, "id" | "barber_id">[]) =>
  setHours(barber, rows, true);
export const listStaff = () => run<Staff[]>(sb().from("staff").select("*").order("created_at"));
export const setStaff = (email: string, role: Role, barber: string | null, name: string) =>
  rpc<string>("owner_set_staff", { p_email: email, p_role: role, p_barber: barber, p_name: name });
export const removeStaff = (user: string) => rpc<void>("owner_remove_staff", { p_user: user });

/* ---------------- financeiro ---------------- */
export const listPayments = (fromIso: string, toIso: string) =>
  run<Payment[]>(
    sb()
      .from("payments")
      .select("*")
      .gte("paid_at", fromIso)
      .lt("paid_at", toIso)
      .order("paid_at", { ascending: false }),
  );
export const paymentsFor = (appointmentIds: string[]) =>
  appointmentIds.length
    ? run<Payment[]>(sb().from("payments").select("*").in("appointment_id", appointmentIds))
    : Promise.resolve([] as Payment[]);
export const recordPayment = (
  appointment: string | null,
  cents: number,
  method: PayMethod,
  note: string,
  paidAt?: string,
) =>
  rpc<string>("owner_record_payment", {
    p_appointment: appointment,
    p_amount_cents: cents,
    p_method: method,
    p_note: note,
    p_paid_at: paidAt ?? new Date().toISOString(),
  });
export const voidPayment = (id: string, reason: string) =>
  rpc<void>("owner_void_payment", { p_id: id, p_reason: reason });
export const listExpenses = (from: string, to: string) =>
  run<Expense[]>(
    sb()
      .from("expenses")
      .select("*")
      .gte("spent_on", from)
      .lte("spent_on", to)
      .order("spent_on", { ascending: false }),
  );
export const addExpense = (e: {
  amount_cents: number;
  category: string;
  description: string;
  spent_on: string;
}) => run(sb().from("expenses").insert(e));
export const voidExpense = (id: string, reason: string) =>
  rpc<void>("owner_void_expense", { p_id: id, p_reason: reason });

export const dashboard = (from: string, to: string, barber: string | null) =>
  rpc<Dashboard>("dashboard_stats", { p_from: from, p_to: to, p_barber: barber });
export const listAudit = () =>
  run<
    {
      id: number;
      at: string;
      actor_kind: string;
      action: string;
      entity: string;
      details: Record<string, unknown>;
    }[]
  >(
    sb()
      .from("audit_log")
      .select("id, at, actor_kind, action, entity, details")
      .order("at", { ascending: false })
      .limit(100),
  );

export interface Notification {
  id: string;
  kind: string;
  status: "pendente" | "processando" | "enviado" | "falhou";
  created_at: string;
  sent_at: string | null;
  last_error: string;
  attempts: number;
}
export const listNotifications = () =>
  run<Notification[]>(
    sb()
      .from("notifications")
      .select("id, kind, status, created_at, sent_at, last_error, attempts")
      .order("created_at", { ascending: false })
      .limit(15),
  );

/* ---------------- clube de assinatura ---------------- */
export const listPlans = () =>
  run<Plan[]>(sb().from("plans").select("*").order("sort").order("name"));
export const upsertPlan = (p: Partial<Plan>) =>
  p.id ? run(sb().from("plans").update(p).eq("id", p.id)) : run(sb().from("plans").insert(p));
export const listSubscriptions = () =>
  run<Subscription[]>(
    sb()
      .from("subscriptions")
      .select("*, customer:customers(name, phone), plan:plans(name)")
      .neq("status", "cancelada")
      .order("next_due_on"),
  );
export const subscribe = (customer: string, plan: string, note = "") =>
  rpc<string>("owner_subscribe", { p_customer: customer, p_plan: plan, p_note: note });
export const chargeSubscription = (id: string, method: PayMethod) =>
  rpc<string>("owner_subscription_charge", { p_id: id, p_method: method });
export const setSubscriptionStatus = (id: string, status: SubStatus) =>
  rpc<void>("owner_subscription_status", { p_id: id, p_status: status });

/* ---------------- fidelidade ---------------- */
export const staffLoyalty = (customer: string) =>
  rpc<Loyalty>("staff_loyalty", { p_customer: customer });
export const redeemLoyalty = (customer: string, note = "") =>
  rpc<void>("staff_loyalty_redeem", { p_customer: customer, p_note: note });
export const getLoyalty = (token: string) => rpc<Loyalty>("get_loyalty", { p_token: token });

/* ---------------- retorno ---------------- */
export const returnList = (days: number | null) =>
  rpc<ReturnItem[]>("owner_return_list", { p_days: days });

/* ---------------- lista de espera ---------------- */
export async function joinWaitlist(w: {
  name: string;
  phone: string;
  day: string;
  period: Period;
  service: string | null;
  barber: string | null;
  note?: string;
}) {
  const r = await rpc<{ ok?: boolean; error?: string }>("join_waitlist", {
    p_name: w.name,
    p_phone: w.phone,
    p_day: w.day,
    p_period: w.period,
    p_service: w.service,
    p_barber: w.barber,
    p_note: w.note ?? null,
  });
  if (r?.error) throw new AppError(r.error);
  return r;
}
export const listWaitlist = (fromDay: string) =>
  run<WaitEntry[]>(
    sb()
      .from("waitlist")
      .select("*, service:services(name), barber:barbers(name)")
      .gte("day", fromDay)
      .neq("status", "removido")
      .order("day")
      .order("created_at"),
  );
export const setWaitStatus = (id: string, status: WaitStatus) =>
  rpc<void>("staff_waitlist_status", { p_id: id, p_status: status });

/* ---------------- estoque ---------------- */
export const listProducts = () =>
  run<Product[]>(sb().from("products").select("*").order("sort").order("name"));
export const upsertProduct = (p: Partial<Product>) => {
  const { id, name, price_cents, cost_cents, min_qty, active, sort } = p;
  const row = { name, price_cents, cost_cents, min_qty, active, sort };
  return id
    ? run(sb().from("products").update(row).eq("id", id))
    : run(sb().from("products").insert(row));
};
export const stockMove = (m: {
  product: string;
  kind: MoveKind;
  qty: number;
  note?: string;
  method?: PayMethod | null;
  unit_cents?: number | null;
}) =>
  rpc<{ qty: number; payment_id: string | null }>("owner_stock_move", {
    p_product: m.product,
    p_kind: m.kind,
    p_qty: m.qty,
    p_note: m.note ?? "",
    p_method: m.method ?? null,
    p_unit_cents: m.unit_cents ?? null,
  });
export const listStockMoves = (fromIso: string, toIso: string) =>
  run<StockMove[]>(
    sb()
      .from("stock_moves")
      .select("*, product:products(name)")
      .gte("at", fromIso)
      .lt("at", toIso)
      .order("at", { ascending: false }),
  );

/* ---------------- remuneração ---------------- */
/** Extrato: o dono vê todos (ou filtra); o barbeiro recebe SEMPRE só o próprio, decidido pelo banco. */
export const commissionStatement = (from: string, to: string, barber: string | null) =>
  rpc<CommissionStatement>("commission_statement", { p_from: from, p_to: to, p_barber: barber });
export const saveCommissionRule = (r: {
  barber: string;
  service: string | null;
  kind: "percentual" | "fixo";
  percent_bp: number | null;
  fixed_cents: number | null;
  valid_from: string;
  note: string;
}) =>
  rpc<string>("owner_commission_rule_save", {
    p_barber: r.barber,
    p_service: r.service,
    p_kind: r.kind,
    p_percent_bp: r.kind === "percentual" ? r.percent_bp : null,
    p_fixed_cents: r.kind === "fixo" ? r.fixed_cents : null,
    p_valid_from: r.valid_from,
    p_note: r.note,
  });
export const revokeCommissionRule = (id: string, reason: string) =>
  rpc<void>("owner_commission_rule_revoke", { p_id: id, p_reason: reason });
export const approveCommissions = (appointments: string[]) =>
  rpc<{ aprovados: number; ignorados: { id: string; motivo: string }[] }>(
    "owner_commission_approve",
    { p_appointments: appointments },
  );
export const reverseCommission = (entry: string, reason: string) =>
  rpc<string>("owner_commission_reverse", { p_entry: entry, p_reason: reason });
export const adjustCommission = (barber: string, cents: number, reason: string, key: string) =>
  rpc<string>("owner_commission_adjust", {
    p_barber: barber,
    p_amount_cents: cents,
    p_reason: reason,
    p_request_key: key,
  });
export const createPayout = (p: {
  barber: string;
  cents: number;
  paid_on: string;
  period_from: string | null;
  period_to: string | null;
  reference: string;
  method: PayMethod | null;
  note: string;
  key: string;
}) =>
  rpc<string>("owner_payout_create", {
    p_barber: p.barber,
    p_amount_cents: p.cents,
    p_paid_on: p.paid_on,
    p_period_from: p.period_from,
    p_period_to: p.period_to,
    p_reference: p.reference,
    p_method: p.method,
    p_note: p.note,
    p_request_key: p.key,
  });
export const voidPayout = (id: string, reason: string) =>
  rpc<void>("owner_payout_void", { p_id: id, p_reason: reason });

/* ---------------- equipe (proprietário) ---------------- */
export const teamOverview = () => rpc<TeamOverview>("owner_team_overview");
/** Convite pelo servidor (Edge Function team-invite): a chave de administrador nunca vem ao navegador. */
export async function inviteMember(i: InviteInput): Promise<InviteResult> {
  return invokeTeam({ acao: "convidar", ...i });
}
export const resendInvite = (user: string, modo: "email" | "link") =>
  invokeTeam({ acao: "reenviar", user_id: user, modo });
async function invokeTeam(body: Record<string, unknown>): Promise<InviteResult> {
  let r;
  try {
    r = await sb().functions.invoke("team-invite", { body });
  } catch (e) {
    throw toAppError(e);
  }
  if (r.error) {
    // corpo de erro da função: { ok:false, codigo }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = (r.error as any).context;
    let code = "CONVITE_FALHOU";
    try {
      const j = ctx && typeof ctx.json === "function" ? await ctx.json() : null;
      if (j?.codigo) code = j.codigo;
    } catch {
      /* mantém o código genérico */
    }
    if (/Failed to send a request|FunctionsFetchError/i.test(String(r.error.message)))
      code = "FUNCAO_INDISPONIVEL";
    throw new AppError(code);
  }
  return r.data as InviteResult;
}
export const setMemberPerms = (
  user: string,
  p: { perfil: boolean; horarios: boolean; ganhos: boolean },
) =>
  rpc<void>("owner_team_set_perms", {
    p_user: user,
    p_perfil: p.perfil,
    p_horarios: p.horarios,
    p_ganhos: p.ganhos,
  });
export const disableMember = (user: string, reason: string) =>
  rpc<void>("owner_team_disable", { p_user: user, p_reason: reason });
export const enableMember = (user: string) => rpc<void>("owner_team_enable", { p_user: user });
export const endMember = (user: string, reason: string) =>
  rpc<void>("owner_team_end", { p_user: user, p_reason: reason });

/* ---------------- área individual ---------------- */
export const myProfile = () => rpc<MyProfile>("staff_my_profile");
export const updateMyProfile = (name: string, bio: string, photo: string) =>
  rpc<void>("staff_update_my_profile", { p_display_name: name, p_bio: bio, p_photo_url: photo });
export const markOnboarding = (item: "servicos" | "agenda") =>
  rpc<void>("staff_onboarding_mark", { p_item: item });
export const addBlock = (b: {
  barber: string | null;
  kind: BlockKind;
  starts_at: string;
  ends_at: string;
  note: string;
  confirm?: boolean;
}) =>
  rpc<{ salvo: boolean; id?: string; conflitos: Conflict[] }>("staff_add_block", {
    p_barber: b.barber,
    p_kind: b.kind,
    p_starts: b.starts_at,
    p_ends: b.ends_at,
    p_note: b.note,
    p_confirm: b.confirm ?? false,
  });
export const removeBlock = (id: string) => rpc<void>("staff_remove_block", { p_id: id });
