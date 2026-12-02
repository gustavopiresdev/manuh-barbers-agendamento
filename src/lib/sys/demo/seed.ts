/* MODO DEMONSTRAÇÃO — dados de EXEMPLO gerados a partir da data de hoje.
   Nada aqui é real: nomes, telefones, preços e movimentos existem só para mostrar o sistema funcionando.
   Este arquivo só entra no build de demonstração (VITE_DEMO=1). */
import { barbearia } from "@/config/barbearia";

// Linhas genéricas do banco simulado (cada tabela tem colunas diferentes).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = any;
export type DB = Record<string, Row[]>;

const TZ_OFFSET_H = 3; // America/Sao_Paulo (sem horário de verão)

let seedN = 20261015;
const rnd = () => {
  seedN = (seedN * 1664525 + 1013904223) % 4294967296;
  return seedN / 4294967296;
};
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
let idN = 0;
let seeding = false;
/** IDs da demonstração. Durante a geração dos dados de exemplo são determinísticos; depois, aleatórios.
 *  (Antes, a sequência recomeçava ao recarregar a página e repetia IDs já usados.) */
export const uid = (p = "d") => {
  if (seeding)
    return `${p}${(++idN).toString(16).padStart(7, "0")}-0000-4000-8000-${Math.floor(rnd() * 1e12)
      .toString(16)
      .padStart(12, "0")}`;
  const r =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? (crypto as Crypto).randomUUID().replace(/-/g, "")
      : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
  return `${p}${r.slice(0, 7)}-${r.slice(7, 11)}-4${r.slice(12, 15)}-8${r.slice(16, 19)}-${r.slice(19, 31)}`;
};

export const localDay = (iso: string | number | Date) =>
  new Date(new Date(iso).getTime() - TZ_OFFSET_H * 3600_000).toISOString().slice(0, 10);
export const atLocal = (day: string, hhmm: string) =>
  new Date(`${day}T${hhmm.slice(0, 5)}:00-03:00`).toISOString();
export const addDaysStr = (day: string, n: number) =>
  new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86400_000).toISOString().slice(0, 10);
export const weekdayOf = (day: string) => new Date(`${day}T15:00:00Z`).getUTCDay();

const NOMES = [
  "Rafael Costa",
  "Lucas Almeida",
  "Matheus Silva",
  "João Pedro Sousa",
  "Gabriel Lima",
  "Pedro Henrique",
  "Thiago Ribeiro",
  "Bruno Carvalho",
  "Felipe Araújo",
  "Diego Martins",
  "Caio Ferreira",
  "Vinícius Rocha",
  "André Santos",
  "Leonardo Gomes",
  "Gustavo Pereira",
  "Rodrigo Barbosa",
  "Marcos Oliveira",
  "Daniel Moura",
  "Eduardo Nunes",
  "Samuel Teixeira",
  "Igor Mendes",
  "Renan Cardoso",
  "Wesley Dias",
  "Hugo Freitas",
  "Arthur Batista",
  "Davi Correia",
  "Enzo Monteiro",
  "Otávio Pinto",
];
const PRECOS = [3500, 4000, 2500, 5500, 1500];
const DURS = [40, 45, 30, 70, 20];

export function buildSeed(): DB {
  seeding = true;
  try {
    return buildSeedInner();
  } finally {
    seeding = false;
  }
}
function buildSeedInner(): DB {
  seedN = 20261015;
  idN = 0;
  const now = Date.now();
  const today = localDay(now);
  const iso = (t: number) => new Date(t).toISOString();

  const settings: Row = {
    id: true as unknown as string,
    nome: barbearia.nome,
    whatsapp: barbearia.whatsapp,
    endereco: "Barreirinhas - MA",
    instagram: "",
    email: "",
    logo_url: "",
    timezone: "America/Sao_Paulo",
    slot_step_min: 15,
    buffer_min: 15,
    deposit_pct: 0,
    min_advance_min: 60,
    max_days_ahead: 30,
    cancel_min_hours: 2,
    max_active_per_phone: 2,
    auto_confirm: true,
    booking_enabled: true,
    politica_cancelamento:
      "Cancelamentos e remarcações pelo link da reserva até 2 horas antes do horário.",
    notif_whatsapp_confirmacao: false,
    notif_whatsapp_lembrete: false,
    notif_lembrete_horas: 24,
    fidelidade_ativa: true,
    fidelidade_meta: 10,
    fidelidade_premio: "Um corte por nossa conta",
    retorno_ativo: true,
    retorno_dias: 21,
    notif_whatsapp_retorno: false,
    clube_ativo: true,
    comissao_base: null, // decisão do proprietário: a demonstração começa sem escolher
    updated_at: iso(now),
  };

  const business_hours: Row[] = [0, 1, 2, 3, 4, 5, 6].map((w) => ({
    weekday: w,
    closed: w === 0,
    opens: w === 0 ? null : w === 6 ? "08:00:00" : "09:00:00",
    closes: w === 0 ? null : w === 6 ? "17:00:00" : "19:00:00",
  }));

  const barbers: Row[] = [
    {
      id: uid("b"),
      name: "Emanuel",
      bio: "Fundador da casa.",
      photo_url: "",
      active: true,
      sort: 0,
      commission_pct: 0,
    },
    {
      id: uid("b"),
      name: "Lucas",
      bio: "",
      photo_url: "",
      active: true,
      sort: 1,
      commission_pct: 40,
    },
  ];
  const services: Row[] = barbearia.servicos.map((s, i) => ({
    id: uid("s"),
    name: s.nome,
    description: s.descricao,
    price_cents: PRECOS[i] ?? 3000,
    duration_min: DURS[i] ?? 30,
    active: true,
    sort: i,
  }));
  const barber_services: Row[] = barbers.flatMap((b) =>
    services.map((s) => ({ barber_id: b.id, service_id: s.id })),
  );
  const staff: Row[] = [
    {
      user_id: "u-dono",
      role: "dono",
      barber_id: barbers[0]!.id,
      display_name: "Emanuel",
      email: "dono@demo.local",
      last_sign_in_at: iso(now - 3600_000),
      created_at: iso(now - 200 * 86400_000),
    },
    {
      user_id: "u-barbeiro",
      role: "barbeiro",
      barber_id: barbers[1]!.id,
      display_name: "Lucas",
      email: "barbeiro@demo.local",
      last_sign_in_at: iso(now - 86400_000),
      invited_at: iso(now - 150 * 86400_000),
      perm_perfil: true,
      perm_horarios: true,
      perm_ganhos: true,
      onboarding: {},
      created_at: iso(now - 150 * 86400_000),
    },
  ];

  // clientes: alguns pararam de vir (aparecem no "Retorno")
  const customers: Row[] = NOMES.map((name, i) => ({
    id: uid("c"),
    name,
    phone: `5598988${String(100000 + i * 7919).slice(-6)}`,
    email: null,
    notes: i === 2 ? "Prefere degradê baixo." : "",
    created_at: iso(now - (120 - i * 3) * 86400_000),
    anonymized_at: null,
    _stop: i % 4 === 1 ? 24 + ((i * 7) % 30) : 0, // dias atrás em que parou de vir
    _w: i < 6 ? 3 : i < 16 ? 2 : 1,
  }));
  const weighted = customers.flatMap((c) => Array(c._w as number).fill(c) as Row[]);

  const appointments: Row[] = [];
  const payments: Row[] = [];
  const methods = ["pix", "pix", "pix", "pix", "dinheiro", "dinheiro", "debito", "credito"];
  for (let d = -75; d <= 12; d++) {
    const day = addDaysStr(today, d);
    const bh = business_hours[weekdayOf(day)]!;
    if (bh.closed) continue;
    for (const b of barbers) {
      const open = parseInt(String(bh.opens));
      const close = parseInt(String(bh.closes));
      let t = open * 60 + Math.floor(rnd() * 4) * 15;
      const target =
        d < 0
          ? 4 + Math.floor(rnd() * 4)
          : d < 4
            ? 3 + Math.floor(rnd() * 3)
            : Math.floor(rnd() * 3);
      let made = 0;
      while (t < close * 60 - 45 && made < target) {
        const si = Math.floor(rnd() * services.length);
        const sv = services[si]!;
        const dur = sv.duration_min as number;
        let c = pick(weighted);
        let guard = 0;
        while ((c._stop as number) > 0 && d > -(c._stop as number) && guard++ < 10)
          c = pick(weighted);
        if ((c._stop as number) > 0 && d > -(c._stop as number)) {
          t += 30;
          continue;
        }
        const hh = String(Math.floor(t / 60)).padStart(2, "0");
        const mm = String(t % 60).padStart(2, "0");
        const starts = atLocal(day, `${hh}:${mm}`);
        const ends = new Date(new Date(starts).getTime() + dur * 60_000).toISOString();
        const past = new Date(ends).getTime() < now;
        const r = rnd();
        const status = past
          ? r < 0.86
            ? "concluido"
            : r < 0.93
              ? "cancelado"
              : "falta"
          : r < 0.12
            ? "pendente"
            : "confirmado";
        const id = uid("a");
        appointments.push({
          id,
          customer_id: c.id,
          barber_id: b.id,
          service_id: sv.id,
          starts_at: starts,
          ends_at: ends,
          status,
          price_cents: sv.price_cents,
          duration_min: dur,
          source: rnd() < 0.7 ? "site" : "equipe",
          customer_note: "",
          internal_note: "",
          created_at: iso(new Date(starts).getTime() - (1 + Math.floor(rnd() * 5)) * 86400_000),
          cancelled_at: status === "cancelado" ? starts : null,
          cancelled_by: status === "cancelado" ? "cliente" : null,
          cancel_reason: "",
          _token: null,
        });
        if (status === "concluido" && rnd() < 0.94) {
          payments.push({
            id: uid("p"),
            appointment_id: id,
            barber_id: b.id,
            amount_cents: sv.price_cents,
            method: pick(methods),
            paid_at: ends,
            note: "",
            voided_at: null,
            void_reason: "",
          });
        }
        made++;
        t += dur + Math.floor(rnd() * 3) * 15;
      }
    }
  }

  const expenses: Row[] = [];
  for (let m = 0; m < 3; m++) {
    const d = addDaysStr(today, -m * 30 - 3);
    expenses.push(
      {
        id: uid("e"),
        amount_cents: 80000,
        category: "aluguel",
        description: "Aluguel do ponto",
        spent_on: d,
        voided_at: null,
        void_reason: "",
      },
      {
        id: uid("e"),
        amount_cents: 17500 + m * 900,
        category: "energia",
        description: "Conta de energia",
        spent_on: addDaysStr(d, 2),
        voided_at: null,
        void_reason: "",
      },
      {
        id: uid("e"),
        amount_cents: 32000,
        category: "produtos",
        description: "Reposição de produtos",
        spent_on: addDaysStr(d, 6),
        voided_at: null,
        void_reason: "",
      },
    );
  }

  const plans: Row[] = [
    {
      id: uid("pl"),
      name: "Clube Corte",
      description: "Para quem mantém o corte sempre em dia.",
      price_cents: 8900,
      cuts_per_month: 2,
      perks: ["2 cortes por mês", "Agendamento prioritário", "10% em produtos"],
      highlight: false,
      active: true,
      sort: 0,
      created_at: iso(now - 90 * 86400_000),
    },
    {
      id: uid("pl"),
      name: "Clube Completo",
      description: "Cabelo e barba sempre alinhados, sem contar visitas.",
      price_cents: 13900,
      cuts_per_month: null,
      perks: [
        "Cabelo + barba ilimitados",
        "Acabamento entre cortes",
        "Agendamento prioritário",
        "15% em produtos",
      ],
      highlight: true,
      active: true,
      sort: 1,
      created_at: iso(now - 90 * 86400_000),
    },
    {
      id: uid("pl"),
      name: "Clube Barba",
      description: "Barba desenhada toda semana.",
      price_cents: 5900,
      cuts_per_month: 4,
      perks: ["4 barbas por mês", "Toalha quente", "10% em produtos"],
      highlight: false,
      active: true,
      sort: 2,
      created_at: iso(now - 90 * 86400_000),
    },
  ];
  const subscriptions: Row[] = [0, 3, 5, 8, 11].map((ci, k) => ({
    id: uid("sub"),
    customer_id: customers[ci]!.id,
    plan_id: plans[k % 3]!.id,
    status: k === 4 ? "pausada" : "ativa",
    price_cents: plans[k % 3]!.price_cents,
    started_on: addDaysStr(today, -60 - k * 10),
    next_due_on: addDaysStr(today, [-2, 3, 9, 16, 22][k]!),
    note: "",
    created_at: iso(now - (60 + k * 10) * 86400_000),
    cancelled_at: null,
  }));
  const loyalty_redemptions: Row[] = [
    {
      id: uid("lr"),
      customer_id: customers[0]!.id,
      redeemed_at: iso(now - 40 * 86400_000),
      note: "",
      created_by: "u-dono",
    },
  ];

  const products: Row[] = [
    {
      id: uid("pr"),
      name: "Pomada modeladora",
      price_cents: 4500,
      cost_cents: 2200,
      qty: 12,
      min_qty: 4,
      active: true,
      sort: 0,
      created_at: iso(now - 80 * 86400_000),
    },
    {
      id: uid("pr"),
      name: "Óleo para barba",
      price_cents: 3900,
      cost_cents: 1800,
      qty: 3,
      min_qty: 4,
      active: true,
      sort: 1,
      created_at: iso(now - 80 * 86400_000),
    },
    {
      id: uid("pr"),
      name: "Shampoo para barba",
      price_cents: 3200,
      cost_cents: 1500,
      qty: 9,
      min_qty: 3,
      active: true,
      sort: 2,
      created_at: iso(now - 80 * 86400_000),
    },
    {
      id: uid("pr"),
      name: "Balm pós-barba",
      price_cents: 4200,
      cost_cents: 2000,
      qty: 0,
      min_qty: 2,
      active: true,
      sort: 3,
      created_at: iso(now - 80 * 86400_000),
    },
    {
      id: uid("pr"),
      name: "Pente de madeira",
      price_cents: 2000,
      cost_cents: 700,
      qty: 15,
      min_qty: 5,
      active: true,
      sort: 4,
      created_at: iso(now - 80 * 86400_000),
    },
  ];
  const stock_moves: Row[] = [];
  for (let k = 0; k < 14; k++) {
    const pr = products[k % products.length]!;
    const at = iso(now - (2 + k * 4) * 86400_000);
    const q = 1 + (k % 2);
    const payId = uid("p");
    payments.push({
      id: payId,
      appointment_id: null,
      barber_id: null,
      amount_cents: (pr.price_cents as number) * q,
      method: pick(methods),
      paid_at: at,
      note: `Produto: ${q}x ${pr.name}`,
      voided_at: null,
      void_reason: "",
    });
    stock_moves.push({
      id: uid("mv"),
      product_id: pr.id,
      kind: "venda",
      delta: -q,
      unit_cents: pr.price_cents,
      payment_id: payId,
      note: "",
      at,
    });
  }
  for (const pr of products)
    stock_moves.push({
      id: uid("mv"),
      product_id: pr.id,
      kind: "entrada",
      delta: 20,
      unit_cents: pr.cost_cents,
      payment_id: null,
      note: "Compra inicial",
      at: iso(now - 80 * 86400_000),
    });
  // mensalidades já pagas
  for (const su of subscriptions)
    payments.push({
      id: uid("p"),
      appointment_id: null,
      barber_id: null,
      amount_cents: su.price_cents,
      method: "pix",
      paid_at: iso(new Date(atLocal(addDaysStr(su.next_due_on as string, -30), "10:00")).getTime()),
      note: "Clube: assinatura",
      voided_at: null,
      void_reason: "",
    });

  const waitlist: Row[] = [
    {
      id: uid("w"),
      name: "Caio Ferreira",
      phone: customers[10]!.phone,
      service_id: services[1]!.id,
      barber_id: null,
      day: addDaysStr(today, 1),
      period: "tarde",
      note: "Qualquer horário depois das 15h",
      status: "aguardando",
      created_at: iso(now - 3600_000 * 5),
      updated_at: iso(now - 3600_000 * 5),
    },
    {
      id: uid("w"),
      name: "Novo cliente (exemplo)",
      phone: "5598987654321",
      service_id: services[0]!.id,
      barber_id: barbers[0]!.id,
      day: addDaysStr(today, 2),
      period: "manha",
      note: "",
      status: "aguardando",
      created_at: iso(now - 3600_000 * 20),
      updated_at: iso(now - 3600_000 * 20),
    },
    {
      id: uid("w"),
      name: "Hugo Freitas",
      phone: customers[23]!.phone,
      service_id: services[3]!.id,
      barber_id: null,
      day: addDaysStr(today, 3),
      period: "qualquer",
      note: "",
      status: "avisado",
      created_at: iso(now - 3600_000 * 30),
      updated_at: iso(now - 3600_000 * 2),
    },
  ];

  const audit_log: Row[] = [
    {
      id: 3,
      at: iso(now - 3600_000),
      actor_kind: "equipe",
      action: "pagamento",
      entity: "payment",
      details: {},
    },
    {
      id: 2,
      at: iso(now - 7200_000),
      actor_kind: "cliente",
      action: "reserva",
      entity: "appointment",
      details: {},
    },
    {
      id: 1,
      at: iso(now - 86400_000),
      actor_kind: "equipe",
      action: "update",
      entity: "services",
      details: {},
    },
  ];

  for (const c of customers) {
    delete c._stop;
    delete c._w;
  }
  return {
    settings: [settings],
    coupons: [
      {
        code: "INSTA10",
        kind: "percent",
        value: 10,
        active: true,
        valid_until: null,
        max_uses: null,
        uses: 0,
        created_at: iso(now),
      },
    ],
    business_hours,
    barbers,
    services,
    barber_services,
    barber_hours: [],
    time_blocks: [],
    staff,
    customers,
    appointments,
    payments,
    expenses,
    audit_log,
    notifications: [],
    plans,
    subscriptions,
    loyalty_redemptions,
    waitlist,
    products,
    stock_moves,
    // mesmo efeito da migração 20261017: o percentual que já existia vira regra geral
    commission_rules: barbers
      .filter((b) => b.commission_pct > 0)
      .map((b) => ({
        id: uid("cr"),
        barber_id: b.id,
        service_id: null,
        kind: "percentual",
        percent_bp: Math.round(b.commission_pct * 100),
        fixed_cents: null,
        valid_from: "2000-01-01",
        note: "Migrada do percentual cadastrado em Serviços e equipe",
        created_at: iso(now - 30 * 86400_000),
        revoked_at: null,
        revoke_reason: "",
      })),
    commission_entries: [],
    commission_payouts: [],
  };
}
