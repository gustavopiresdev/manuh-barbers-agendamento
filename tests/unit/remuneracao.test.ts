import { describe, expect, it } from "vitest";
import casos from "../fixtures/remuneracao-casos.json";
import {
  allocate,
  balance,
  baseCents,
  bpFromInput,
  commissionCents,
  resolveRule,
  simulate,
  type CommissionRule,
  type LedgerEntry,
} from "../../src/lib/sys/remuneracao";

const rule = (p: Partial<CommissionRule> & Pick<CommissionRule, "id">): CommissionRule => ({
  barber_id: "leo",
  service_id: null,
  kind: "percentual",
  percent_bp: 4000,
  fixed_cents: null,
  valid_from: "2026-01-01",
  created_at: "2026-01-01T10:00:00Z",
  revoked_at: null,
  ...p,
});

describe("cálculo da comissão (mesmos casos do teste do banco)", () => {
  for (const c of casos.comissao) {
    it(c.caso, () => {
      expect(
        commissionCents(
          {
            kind: c.kind as "percentual" | "fixo",
            percent_bp: c.percent_bp,
            fixed_cents: c.fixed_cents,
          },
          c.base,
        ),
      ).toBe(c.esperado);
    });
  }
  it("simulação separa profissional e casa (exemplo R$ 50,00 a 60%)", () => {
    expect(simulate({ kind: "percentual", percent_bp: 6000, fixed_cents: null }, 5000)).toEqual({
      base: 5000,
      profissional: 3000,
      casa: 2000,
    });
  });
});

describe("base de cálculo", () => {
  it("valor do serviço ignora quanto foi pago", () =>
    expect(baseCents("preco_servico", 5000, 2500)).toBe(5000));
  it("valor recebido usa só os pagamentos ativos (pagamento parcial reduz a base)", () =>
    expect(baseCents("valor_recebido", 5000, 2500)).toBe(2500));
  it("nunca negativa", () => expect(baseCents("valor_recebido", 5000, -10)).toBe(0));
});

describe("precedência das regras", () => {
  const regras = [
    rule({ id: "geral-jan", valid_from: "2026-01-01", percent_bp: 4000 }),
    rule({ id: "geral-mar", valid_from: "2026-03-01", percent_bp: 5000 }),
    rule({
      id: "barba-fev",
      service_id: "barba",
      valid_from: "2026-02-01",
      kind: "fixo",
      percent_bp: null,
      fixed_cents: 1000,
    }),
    rule({
      id: "revogada",
      valid_from: "2026-04-01",
      percent_bp: 9000,
      revoked_at: "2026-04-02T00:00:00Z",
    }),
    rule({ id: "rafa", barber_id: "rafa", valid_from: "2025-01-01", percent_bp: 7000 }),
  ];
  it("vale a vigência iniciada até o dia do atendimento", () => {
    expect(resolveRule(regras, "leo", "corte", "2026-02-15")?.id).toBe("geral-jan");
    expect(resolveRule(regras, "leo", "corte", "2026-03-01")?.id).toBe("geral-mar");
  });
  it("regra do serviço vence a geral, mesmo mais antiga", () =>
    expect(resolveRule(regras, "leo", "barba", "2026-03-10")?.id).toBe("barba-fev"));
  it("regra revogada nunca vale", () =>
    expect(resolveRule(regras, "leo", "corte", "2026-05-01")?.id).toBe("geral-mar"));
  it("antes da primeira vigência não há regra", () =>
    expect(resolveRule(regras, "leo", "corte", "2025-12-31")).toBeNull());
  it("regra de outro profissional não se aplica", () =>
    expect(resolveRule(regras, "leo", "corte", "2025-06-01")).toBeNull());
});

describe("livro: saldo e situação de cada lançamento (FIFO)", () => {
  const e = (
    id: string,
    amount: number,
    at: string,
    kind: LedgerEntry["kind"] = "apuracao",
    reversed: string | null = null,
  ): LedgerEntry => ({
    id,
    kind,
    amount_cents: amount,
    created_at: at,
    reversed_at: reversed,
  });
  const livro = [
    e("a1", 3000, "2026-03-01T10:00:00Z"),
    e("a2", 2000, "2026-03-02T10:00:00Z"),
    e("a3", 1000, "2026-03-03T10:00:00Z"),
  ];
  it("pagamento parcial cobre o mais antigo primeiro", () => {
    const m = allocate(livro, 4000);
    expect(m.get("a1")).toEqual({ state: "pago", covered_cents: 3000 });
    expect(m.get("a2")).toEqual({ state: "parcial", covered_cents: 1000 });
    expect(m.get("a3")).toEqual({ state: "pendente", covered_cents: 0 });
    expect(balance(livro, 4000)).toBe(2000);
  });
  it("pagamento integral zera o saldo", () => {
    expect([...allocate(livro, 6000).values()].every((x) => x.state === "pago")).toBe(true);
    expect(balance(livro, 6000)).toBe(0);
  });
  it("estorno anula a apuração original e sai do saldo", () => {
    const l = [
      ...livro.slice(0, 2),
      e("a3", 1000, "2026-03-03T10:00:00Z", "apuracao", "2026-03-04T10:00:00Z"),
      e("r3", -1000, "2026-03-04T10:00:00Z", "reversao"),
    ];
    const m = allocate(l, 0);
    expect(m.get("a3")?.state).toBe("estornado");
    expect(m.get("r3")?.state).toBe("estorno");
    expect(balance(l, 0)).toBe(5000);
  });
  it("ajuste negativo abate antes dos repasses", () => {
    const l = [...livro, e("aj", -500, "2026-03-05T10:00:00Z", "ajuste")];
    const m = allocate(l, 0);
    expect(m.get("a1")).toEqual({ state: "parcial", covered_cents: 500 });
    expect(balance(l, 0)).toBe(5500);
  });
});

describe("entrada de percentual", () => {
  it("aceita vírgula e até 2 casas", () => {
    expect(bpFromInput("60")).toBe(6000);
    expect(bpFromInput("12,5")).toBe(1250);
    expect(bpFromInput("33.33")).toBe(3333);
  });
  it("recusa acima de 100%, negativo e mais de 2 casas", () => {
    expect(bpFromInput("100,01")).toBeNull();
    expect(bpFromInput("-5")).toBeNull();
    expect(bpFromInput("1,234")).toBeNull();
  });
});
