/* Regras de remuneração — o mesmo cálculo do banco (supabase/migrations/20261017000000_remuneracao.sql).
   O banco é a fonte oficial: estas funções servem para a simulação na tela, para o modo demonstração
   e para os testes que conferem as fórmulas. Todo valor é inteiro em centavos; percentual em
   pontos-base (1% = 100). Nada aqui usa ponto flutuante para dinheiro. */

export type RuleKind = "percentual" | "fixo";
/** De onde sai a base da comissão. null = o proprietário ainda não definiu. */
export type BaseMode = "preco_servico" | "valor_recebido";

export interface CommissionRule {
  id: string;
  barber_id: string;
  service_id: string | null;
  kind: RuleKind;
  percent_bp: number | null;
  fixed_cents: number | null;
  valid_from: string; // AAAA-MM-DD, dia local da barbearia
  note?: string;
  created_at: string;
  revoked_at: string | null;
  revoke_reason?: string;
}

export const BASE_LABEL: Record<BaseMode, string> = {
  preco_servico: "Valor do serviço",
  valor_recebido: "Valor recebido do cliente",
};
export const BASE_HELP: Record<BaseMode, string> = {
  preco_servico:
    "Usa o preço registrado no agendamento, mesmo que o cliente ainda não tenha pago tudo.",
  valor_recebido:
    "Usa a soma dos pagamentos ativos do atendimento (sinal e restante). Estornos saem da base.",
};
export const KIND_LABEL: Record<RuleKind, string> = {
  percentual: "Percentual do serviço",
  fixo: "Valor fixo por atendimento",
};

/**
 * Precedência (documentada e igual no banco):
 * 1. só regras do profissional, não revogadas e com vigência iniciada até o dia do atendimento;
 * 2. regra do serviço específico vence a regra geral (todos os serviços);
 * 3. entre regras do mesmo alcance, vale a de vigência mais recente;
 * 4. empate de vigência é impossível (o banco proíbe duas regras ativas iguais); por segurança, a mais nova.
 */
export function resolveRule(
  rules: CommissionRule[],
  barber: string,
  service: string,
  day: string,
): CommissionRule | null {
  let best: CommissionRule | null = null;
  for (const r of rules) {
    if (r.barber_id !== barber || r.revoked_at || r.valid_from > day) continue;
    if (r.service_id !== null && r.service_id !== service) continue;
    if (!best || better(r, best)) best = r;
  }
  return best;
}
function better(a: CommissionRule, b: CommissionRule) {
  const sa = a.service_id ? 1 : 0;
  const sb = b.service_id ? 1 : 0;
  if (sa !== sb) return sa > sb;
  if (a.valid_from !== b.valid_from) return a.valid_from > b.valid_from;
  if (a.created_at !== b.created_at) return a.created_at > b.created_at;
  return a.id > b.id;
}

/** Base em centavos. Pagamentos acima do preço contam inteiros (o banco sinaliza para revisão). */
export function baseCents(mode: BaseMode, priceCents: number, paidCents: number) {
  return Math.max(0, mode === "preco_servico" ? priceCents : paidCents);
}

/** Percentual: arredonda meio centavo para cima (inteiros, sem ponto flutuante). Fixo: o valor da regra. */
export function commissionCents(
  rule: Pick<CommissionRule, "kind" | "percent_bp" | "fixed_cents">,
  base: number,
) {
  if (rule.kind === "fixo") return rule.fixed_cents ?? 0;
  const bp = rule.percent_bp ?? 0;
  return Math.floor((base * bp + 5000) / 10000);
}

export function simulate(
  rule: Pick<CommissionRule, "kind" | "percent_bp" | "fixed_cents">,
  base: number,
) {
  const profissional = commissionCents(rule, base);
  return { base, profissional, casa: base - profissional };
}

export const pctFromBp = (bp: number) =>
  (bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
/** "12,5" → 1250 pontos-base. Aceita no máximo 2 casas. */
export function bpFromInput(v: string): number | null {
  const s = v.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const [i, d = ""] = s.split(".");
  const bp = Number(i) * 100 + Number((d + "00").slice(0, 2));
  return bp <= 10000 ? bp : null;
}

/* ---------------- livro e repasses ---------------- */
export type EntryKind = "apuracao" | "ajuste" | "reversao";
export interface LedgerEntry {
  id: string;
  kind: EntryKind;
  amount_cents: number;
  created_at: string;
  reversed_at: string | null;
}
export type EntryPayState =
  "pago" | "parcial" | "pendente" | "estornado" | "estorno" | "abatimento";

/**
 * Situação de cada lançamento diante do total repassado (ordem de chegada — FIFO):
 * - apuração estornada e o seu estorno se anulam ("estornado"/"estorno");
 * - ajustes negativos abatem antes dos repasses ("abatimento");
 * - os demais lançamentos positivos são cobertos em ordem cronológica pelos repasses.
 */
export function allocate(entries: LedgerEntry[], paidCents: number) {
  const sorted = [...entries].sort((a, b) =>
    a.created_at === b.created_at ? a.id.localeCompare(b.id) : a.created_at < b.created_at ? -1 : 1,
  );
  const out = new Map<string, { state: EntryPayState; covered_cents: number }>();
  let pool =
    paidCents +
    sorted
      .filter((e) => e.kind === "ajuste" && e.amount_cents < 0)
      .reduce((m, e) => m - e.amount_cents, 0);
  for (const e of sorted) {
    if (e.kind === "reversao") {
      out.set(e.id, { state: "estorno", covered_cents: 0 });
      continue;
    }
    if (e.kind === "apuracao" && e.reversed_at) {
      out.set(e.id, { state: "estornado", covered_cents: 0 });
      continue;
    }
    if (e.amount_cents < 0) {
      out.set(e.id, { state: "abatimento", covered_cents: 0 });
      continue;
    }
    const c = Math.max(0, Math.min(pool, e.amount_cents));
    pool -= c;
    out.set(e.id, {
      state: c === e.amount_cents ? "pago" : c > 0 ? "parcial" : "pendente",
      covered_cents: c,
    });
  }
  return out;
}

/** Saldo = tudo o que foi aprovado (apurações, ajustes e estornos) − repasses ativos. */
export const balance = (entries: Pick<LedgerEntry, "amount_cents">[], paidCents: number) =>
  entries.reduce((m, e) => m + e.amount_cents, 0) - paidCents;

/* ---------------- situação de cada atendimento ---------------- */
export type LineState =
  | "estimado" // agendado: valor previsto, ainda não aconteceu
  | "calculado" // concluído: valor calculado, aguardando aprovação do proprietário
  | "aprovado" // apurado e congelado no livro
  | "sem_regra" // não há regra de remuneração vigente para o profissional/serviço
  | "indefinido" // falta definir a base de cálculo
  | "nao_elegivel"; // cancelado ou falta: não gera remuneração

export const LINE_LABEL: Record<LineState, string> = {
  estimado: "Estimado",
  calculado: "A aprovar",
  aprovado: "Aprovado",
  sem_regra: "Sem regra",
  indefinido: "Base indefinida",
  nao_elegivel: "Não gera",
};

export const ruleText = (r: Pick<CommissionRule, "kind" | "percent_bp" | "fixed_cents">) =>
  r.kind === "fixo"
    ? `${((r.fixed_cents ?? 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} por atendimento`
    : `${pctFromBp(r.percent_bp ?? 0)}% da base`;
