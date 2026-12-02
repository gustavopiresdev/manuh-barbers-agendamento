export type Status = "pendente" | "confirmado" | "concluido" | "cancelado" | "falta";
export type Role = "dono" | "barbeiro";
export type BlockKind = "bloqueio" | "intervalo" | "folga" | "ferias" | "feriado";
export type PayMethod = "dinheiro" | "pix" | "debito" | "credito" | "outro";

export interface Settings {
  nome: string;
  whatsapp: string;
  endereco: string;
  instagram: string;
  email: string;
  logo_url: string;
  timezone: string;
  slot_step_min: number;
  /** minutos de limpeza depois de cada atendimento, antes do próximo cliente */
  buffer_min: number;
  /** sinal (%) pago para garantir o horário; 0 = sem sinal */
  deposit_pct: number;
  min_advance_min: number;
  max_days_ahead: number;
  cancel_min_hours: number;
  max_active_per_phone: number;
  auto_confirm: boolean;
  booking_enabled: boolean;
  politica_cancelamento: string;
  notif_whatsapp_confirmacao: boolean;
  notif_whatsapp_lembrete: boolean;
  notif_lembrete_horas: number;
  fidelidade_ativa: boolean;
  fidelidade_meta: number;
  fidelidade_premio: string;
  retorno_ativo: boolean;
  retorno_dias: number;
  notif_whatsapp_retorno: boolean;
  clube_ativo: boolean;
  /** Base da comissão; null = o proprietário ainda não definiu. */
  comissao_base: "preco_servico" | "valor_recebido" | null;
  updated_at: string;
}
export interface BusinessHour {
  weekday: number;
  closed: boolean;
  opens: string | null;
  closes: string | null;
}
export interface Barber {
  id: string;
  name: string;
  bio: string;
  photo_url: string;
  active: boolean;
  sort: number;
}
export interface Service {
  id: string;
  name: string;
  description: string;
  price_cents: number | null;
  duration_min: number;
  active: boolean;
  sort: number;
}
export interface BarberService {
  barber_id: string;
  service_id: string;
  /** preço deste profissional; nulo = preço padrão do serviço */
  price_cents: number | null;
}
export interface Coupon {
  code: string;
  kind: "percent" | "amount";
  value: number;
  active: boolean;
  valid_until: string | null;
  max_uses: number | null;
  uses: number;
}
export interface BarberHour {
  id: string;
  barber_id: string;
  weekday: number;
  starts: string;
  ends: string;
}
export interface TimeBlock {
  id: string;
  barber_id: string | null;
  kind: BlockKind;
  starts_at: string;
  ends_at: string;
  note: string;
}
export interface Staff {
  user_id: string;
  role: Role;
  barber_id: string | null;
  display_name: string;
  disabled_at?: string | null;
  ended_at?: string | null;
  perm_perfil?: boolean;
  perm_horarios?: boolean;
  perm_ganhos?: boolean;
}
export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string;
  created_at: string;
  anonymized_at: string | null;
}
export interface Appointment {
  id: string;
  customer_id: string;
  barber_id: string;
  service_id: string;
  starts_at: string;
  ends_at: string;
  status: Status;
  price_cents: number;
  duration_min: number;
  source: "site" | "equipe";
  customer_note: string;
  internal_note: string;
  created_at: string;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancel_reason: string;
  customer?: { name: string; phone: string | null } | null;
  /** cada serviço da reserva (uma reserva pode ter mais de um) */
  items?: { name: string; ordem: number; price_cents: number; duration_min: number }[];
  discount_cents?: number;
  deposit_cents?: number;
  deposit_paid?: boolean;
  payment_due_at?: string | null;
  coupon_code?: string | null;
}
export interface Payment {
  id: string;
  appointment_id: string | null;
  barber_id: string | null;
  amount_cents: number;
  method: PayMethod;
  paid_at: string;
  note: string;
  voided_at: string | null;
  void_reason: string;
}
export interface Expense {
  id: string;
  amount_cents: number;
  category: string;
  description: string;
  spent_on: string;
  voided_at: string | null;
  void_reason: string;
}
export interface Slot {
  starts_at: string;
  barber_ids: string[];
}
export interface PublicBooking {
  status: Status;
  starts_at: string;
  ends_at: string;
  price_cents: number;
  discount_cents: number;
  deposit_cents: number;
  deposit_paid: boolean;
  payment_due_at: string | null;
  duration_min: number;
  service_id: string;
  service_ids: string[];
  service: string;
  services: { name: string; price_cents: number; duration_min: number }[];
  barber_id: string;
  barber: string;
  customer_first_name: string;
  can_change: boolean;
  cancel_min_hours: number;
  politica: string;
  shop: { nome: string; whatsapp: string; endereco: string };
}
export interface Dashboard {
  periodo: { de: string; ate: string };
  agendamentos: number;
  por_status: Partial<Record<Status, number>>;
  cancelamentos: number;
  faltas: number;
  ocupacao: number | null;
  minutos_ocupados: number;
  minutos_disponiveis: number;
  clientes_total: number;
  clientes_novos: number;
  servicos_top: { nome: string; n: number }[];
  serie: { dia: string; atendimentos: number; recebido_cents: number | null }[];
  financeiro: null | {
    recebido_cents: number;
    agendado_cents: number;
    pendente_cents: number;
    despesas_cents: number;
    por_metodo: Partial<Record<PayMethod, number>>;
  };
  por_barbeiro: { id: string; nome: string; atendimentos: number; recebido_cents: number | null }[];
}

export const STATUS_LABEL: Record<Status, string> = {
  pendente: "Pendente",
  confirmado: "Confirmado",
  concluido: "Concluído",
  cancelado: "Cancelado",
  falta: "Faltou",
};
export const BLOCK_LABEL: Record<BlockKind, string> = {
  bloqueio: "Bloqueio",
  intervalo: "Intervalo",
  folga: "Folga",
  ferias: "Férias",
  feriado: "Feriado",
};
export const METHOD_LABEL: Record<PayMethod, string> = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  debito: "Débito",
  credito: "Crédito",
  outro: "Outro",
};

/* ---------------- crescimento ---------------- */
export interface Plan {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  cuts_per_month: number | null;
  perks: string[];
  highlight: boolean;
  active: boolean;
  sort: number;
}
export type SubStatus = "ativa" | "pausada" | "cancelada";
export interface Subscription {
  id: string;
  customer_id: string;
  plan_id: string;
  status: SubStatus;
  price_cents: number;
  started_on: string;
  next_due_on: string;
  note: string;
  created_at: string;
  cancelled_at: string | null;
  customer?: { name: string; phone: string | null } | null;
  plan?: { name: string } | null;
}
export interface Loyalty {
  ativo: boolean;
  meta: number;
  premio: string;
  selos: number;
  pode_resgatar?: boolean;
  resgates?: number;
}
export interface ReturnItem {
  id: string;
  nome: string;
  telefone: string;
  ultima_visita: string;
  dias: number;
  ultimo_servico: string;
  profissional: string;
  visitas: number;
}
export type WaitStatus = "aguardando" | "avisado" | "agendado" | "removido";
export type Period = "manha" | "tarde" | "noite" | "qualquer";
export interface WaitEntry {
  id: string;
  name: string;
  phone: string;
  service_id: string | null;
  barber_id: string | null;
  day: string;
  period: Period;
  note: string;
  status: WaitStatus;
  created_at: string;
  service?: { name: string } | null;
  barber?: { name: string } | null;
}
export interface Product {
  id: string;
  name: string;
  price_cents: number;
  cost_cents: number;
  qty: number;
  min_qty: number;
  active: boolean;
  sort: number;
}
export type MoveKind = "entrada" | "venda" | "perda" | "ajuste";
export interface StockMove {
  id: string;
  product_id: string;
  kind: MoveKind;
  delta: number;
  unit_cents: number | null;
  payment_id: string | null;
  note: string;
  at: string;
  product?: { name: string } | null;
}
export const PERIOD_LABEL: Record<Period, string> = {
  manha: "Manhã",
  tarde: "Tarde",
  noite: "Noite",
  qualquer: "Qualquer horário",
};

/* ---------------- remuneração ---------------- */
export interface CommissionLine {
  appointment_id: string;
  starts_at: string;
  day: string;
  barber_id: string;
  barber_name: string;
  service_id: string;
  service_name: string;
  customer_name: string;
  status: Status;
  price_cents: number;
  paid_cents: number;
  base_mode: "preco_servico" | "valor_recebido" | null;
  base_cents: number | null;
  rule_id: string | null;
  rule_kind: "percentual" | "fixo" | null;
  percent_bp: number | null;
  fixed_cents: number | null;
  amount_cents: number | null;
  state: "estimado" | "calculado" | "aprovado" | "sem_regra" | "indefinido" | "nao_elegivel";
  entry_id: string | null;
  divergente: boolean;
}
export interface CommissionEntryRow {
  id: string;
  barber_id: string;
  kind: "apuracao" | "ajuste" | "reversao";
  appointment_id: string | null;
  appointment_day: string | null;
  service_name: string | null;
  base_mode: string | null;
  base_cents: number | null;
  rule_kind: "percentual" | "fixo" | null;
  percent_bp: number | null;
  fixed_cents: number | null;
  amount_cents: number;
  reverses_id: string | null;
  reversed_at: string | null;
  reason: string;
  created_at: string;
  pay_state: "pago" | "parcial" | "pendente" | "estornado" | "estorno" | "abatimento";
  covered_cents: number;
  dia: string;
}
export interface CommissionPayout {
  id: string;
  barber_id: string;
  amount_cents: number;
  paid_on: string;
  period_from: string | null;
  period_to: string | null;
  method: PayMethod | null;
  reference: string;
  note: string;
  created_at: string;
  voided_at: string | null;
  void_reason: string;
}
export interface CommissionRuleRow {
  id: string;
  barber_id: string;
  service_id: string | null;
  service_name: string | null;
  kind: "percentual" | "fixo";
  percent_bp: number | null;
  fixed_cents: number | null;
  valid_from: string;
  note: string;
  created_at: string;
  revoked_at: string | null;
  revoke_reason: string;
}
export interface CommissionBarberSummary {
  id: string;
  nome: string;
  ativo: boolean;
  concluidos: number;
  servicos_cents: number;
  estimado_cents: number;
  calculado_cents: number;
  a_aprovar: number;
  pendentes_definicao: number;
  aprovado_periodo_cents: number;
  pago_periodo_cents: number;
  aprovado_total_cents: number;
  pago_total_cents: number;
  saldo_cents: number;
}
export type CommissionAlertKind =
  | "base_indefinida"
  | "sem_regra"
  | "a_aprovar"
  | "divergente"
  | "pagamento_incompleto"
  | "pago_acima_do_preco"
  | "saldo_negativo"
  | "pagamento_cliente_divergente";
export interface CommissionStatement {
  base_mode: "preco_servico" | "valor_recebido" | null;
  periodo: { de: string; ate: string };
  profissionais: CommissionBarberSummary[];
  linhas: CommissionLine[];
  lancamentos: CommissionEntryRow[];
  repasses: CommissionPayout[];
  regras: CommissionRuleRow[];
  alertas: { tipo: CommissionAlertKind; n: number }[];
}

/* ---------------- equipe ---------------- */
export type MemberStatus = "convite_pendente" | "ativo" | "desativado" | "encerrado";
export interface Perms {
  perfil: boolean;
  horarios: boolean;
  ganhos: boolean;
}
export interface TeamMember {
  user_id: string;
  email: string | null;
  nome: string;
  barber_id: string | null;
  barber_name: string | null;
  photo_url: string | null;
  no_site: boolean | null;
  status: MemberStatus;
  convidado_em: string;
  ultimo_acesso: string | null;
  disabled_at: string | null;
  disabled_reason: string;
  ended_at: string | null;
  ended_reason: string;
  perms: Perms;
  servicos: number;
  turnos: number;
  passos: number;
  futuros: number;
  proximo: { starts_at: string; servico: string } | null;
}
export interface TeamOverview {
  limite: number;
  usados: number;
  membros: TeamMember[];
}
export interface HourRow {
  weekday: number;
  starts: string;
  ends: string;
}
export interface Conflict {
  id: string;
  starts_at: string;
  servico: string;
  cliente: string;
}
export type ChecklistItem =
  "perfil" | "dias" | "horarios" | "servicos" | "disponibilidade" | "agenda";
export interface MyProfile {
  user_id: string;
  role: Role;
  display_name: string;
  email: string | null;
  barber: { id: string; name: string; bio: string; photo_url: string; active: boolean };
  perms: Perms;
  checklist: { item: ChecklistItem; feito: boolean }[];
  segue_barbearia: boolean;
  horarios: HourRow[];
  loja: { weekday: number; closed: boolean; opens: string | null; closes: string | null }[];
  servicos: {
    id: string;
    name: string;
    price_cents: number | null;
    duration_min: number;
    autorizado: boolean;
  }[];
  bloqueios: {
    id: string;
    kind: BlockKind;
    starts_at: string;
    ends_at: string;
    note: string;
    geral: boolean;
  }[];
  proximos: { id: string; starts_at: string; status: Status; servico: string; cliente: string }[];
}
export interface InviteInput {
  nome: string;
  email: string;
  bio: string;
  modo: "email" | "link";
  servicos: string[];
  horarios: HourRow[];
  permissoes: Perms;
}
export interface InviteResult {
  ok: boolean;
  status: "convite_enviado" | "link_gerado" | "cadastrado_sem_link" | "cadastrado_sem_email";
  link?: string;
  barber_id?: string;
  demo?: boolean;
}
