import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Crown, MessageCircle, Pause, Pencil, Play, Plus, Search, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import * as api from "@/lib/sys/api";
import { useIsOwner } from "@/lib/sys/auth";
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, addDays, fmtDayShort, todayKey } from "@/lib/sys/time";
import { centsToInput, money, parseMoney } from "@/lib/sys/format";
import { waCliente } from "@/lib/whatsapp";
import { METHOD_LABEL, type PayMethod, type Plan, type Subscription } from "@/lib/sys/types";
import {
  AnimatedNumber,
  Confirm,
  EmptyState,
  ErrorState,
  Field,
  Skeleton,
} from "@/components/sys/ui";
import {
  Btn,
  Card,
  PageHeader,
  Segmented,
  selectCls,
  smallInputCls,
  useAction,
} from "@/components/sys/admin/common";

export const Route = createFileRoute("/admin/clube")({ component: Clube });

const KEYS = [["subscriptions"], ["plans"]];

function dueLabel(due: string, today: string) {
  const diff = Math.round(
    (new Date(`${due}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86400000,
  );
  if (diff < 0) return { text: `Atrasada ${-diff} dia${diff === -1 ? "" : "s"}`, tone: "late" };
  if (diff === 0) return { text: "Vence hoje", tone: "soon" };
  if (diff <= 7) return { text: `Vence em ${diff} dia${diff === 1 ? "" : "s"}`, tone: "soon" };
  return { text: `Vence ${fmtDayShort(due)}`, tone: "ok" };
}

function Clube() {
  const owner = useIsOwner();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const today = todayKey(tz);
  const [tab, setTab] = useState<"assinantes" | "planos">("assinantes");
  const [charging, setCharging] = useState<Subscription | null>(null);
  const [cancel, setCancel] = useState<Subscription | null>(null);
  const [adding, setAdding] = useState(false);
  const [editPlan, setEditPlan] = useState<Partial<Plan> | null>(null);
  const subs = useQuery({
    queryKey: ["subscriptions"],
    queryFn: api.listSubscriptions,
    enabled: owner,
  });
  const plans = useQuery({ queryKey: ["plans"], queryFn: api.listPlans, enabled: owner });
  const setStatus = useAction(
    (a: { id: string; s: "ativa" | "pausada" | "cancelada" }) =>
      api.setSubscriptionStatus(a.id, a.s),
    (_r, a) =>
      a.s === "pausada"
        ? "Assinatura pausada."
        : a.s === "ativa"
          ? "Assinatura reativada."
          : "Assinatura cancelada.",
    KEYS,
  );

  const rows = subs.data ?? [];
  const active = rows.filter((s) => s.status === "ativa");
  const mrr = active.reduce((m, s) => m + s.price_cents, 0);
  const late = active.filter((s) => s.next_due_on < today).length;
  const soon = active.filter(
    (s) => s.next_due_on >= today && s.next_due_on <= addDays(today, 7),
  ).length;

  if (!owner)
    return (
      <EmptyState title="Área do proprietário" text="Somente o proprietário gerencia o clube." />
    );

  return (
    <div>
      <PageHeader
        eyebrow="Crescimento"
        title="Clube de assinatura"
        text={
          settings.data?.clube_ativo
            ? "Receita fixa todo mês: o cliente paga o plano e volta sempre."
            : "O clube está oculto no site. Ative em Configurações."
        }
        actions={
          <>
            <Segmented
              label="Seção"
              value={tab}
              onChange={setTab}
              options={[
                { value: "assinantes", label: "Assinantes" },
                { value: "planos", label: "Planos" },
              ]}
            />
            {tab === "assinantes" ? (
              <Btn onClick={() => setAdding(true)}>
                <Plus /> Nova assinatura
              </Btn>
            ) : (
              <Btn
                onClick={() =>
                  setEditPlan({ active: true, perks: [], sort: plans.data?.length ?? 0 })
                }
              >
                <Plus /> Novo plano
              </Btn>
            )}
          </>
        }
      />

      <div className="app-page mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Receita recorrente / mês"
          value={<AnimatedNumber value={mrr} format={(n) => money(Math.round(n))} />}
          hint="Soma das assinaturas ativas"
          gold
        />
        <Stat
          label="Assinantes ativos"
          value={<AnimatedNumber value={active.length} />}
          hint={`${rows.length - active.length} pausada(s)`}
        />
        <Stat
          label="Vencem em 7 dias"
          value={<AnimatedNumber value={soon} />}
          hint="Hora de lembrar"
        />
        <Stat
          label="Em atraso"
          value={<AnimatedNumber value={late} />}
          hint={late ? "Cobre pelo WhatsApp" : "Tudo em dia"}
          warn={late > 0}
        />
      </div>

      {tab === "assinantes" ? (
        subs.isLoading ? (
          <Skeleton className="h-64" />
        ) : subs.error ? (
          <ErrorState error={subs.error} onRetry={() => subs.refetch()} />
        ) : !rows.length ? (
          <EmptyState
            icon={<Crown className="h-5 w-5" />}
            title="Nenhum assinante ainda"
            text="Cadastre os planos e ofereça no balcão e no site."
          />
        ) : (
          <div className="app-page panel divide-y divide-border">
            {rows.map((s) => {
              const d = dueLabel(s.next_due_on, today);
              const first = (s.customer?.name ?? "").split(" ")[0];
              const wa = waCliente(
                s.customer?.phone,
                d.tone === "late"
                  ? `Oi ${first}! Tudo certo? A mensalidade do ${s.plan?.name} venceu em ${fmtDayShort(s.next_due_on)} (${money(s.price_cents)}). Posso te mandar o Pix?`
                  : `Oi ${first}! Passando para lembrar que a mensalidade do ${s.plan?.name} vence em ${fmtDayShort(s.next_due_on)} (${money(s.price_cents)}).`,
              );
              return (
                <div key={s.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--gold-soft)] text-gold">
                      <Crown className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{s.customer?.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {s.plan?.name} · <span className="num">{money(s.price_cents)}</span>/mês
                        {s.status === "pausada" && " · pausada"}
                      </p>
                    </div>
                  </div>
                  <span className={`due-chip due-${s.status === "pausada" ? "ok" : d.tone}`}>
                    {s.status === "pausada" ? "Pausada" : d.text}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {s.status === "ativa" && (
                      <Btn onClick={() => setCharging(s)} className="h-9">
                        Receber
                      </Btn>
                    )}
                    {wa && (
                      <a
                        href={wa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-9 items-center gap-2 rounded-md border border-border px-3 text-sm hover:border-gold/50"
                        aria-label={`WhatsApp de ${s.customer?.name}`}
                      >
                        <MessageCircle className="h-4 w-4" />
                      </a>
                    )}
                    <Btn
                      variant="outline"
                      className="h-9"
                      aria-label={s.status === "ativa" ? "Pausar" : "Reativar"}
                      onClick={() =>
                        setStatus.mutate({
                          id: s.id,
                          s: s.status === "ativa" ? "pausada" : "ativa",
                        })
                      }
                    >
                      {s.status === "ativa" ? <Pause /> : <Play />}
                    </Btn>
                    <Btn
                      variant="danger"
                      className="h-9"
                      aria-label="Cancelar assinatura"
                      onClick={() => setCancel(s)}
                    >
                      <X />
                    </Btn>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : plans.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="app-page grid gap-4 md:grid-cols-3">
          {(plans.data ?? []).map((p) => (
            <article
              key={p.id}
              className={`plan-card ${p.highlight ? "is-highlight" : ""} ${p.active ? "" : "opacity-50"}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  {p.highlight && <p className="eyebrow-gold mb-1">Mais escolhido</p>}
                  <h3 className="font-display text-2xl uppercase">{p.name}</h3>
                </div>
                <button
                  className="grid h-9 w-9 place-items-center rounded-md hover:bg-secondary"
                  onClick={() => setEditPlan(p)}
                  aria-label={`Editar ${p.name}`}
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-2 font-display text-3xl text-gold num">
                {money(p.price_cents)}
                <span className="ml-1 font-sans text-xs text-muted-foreground">/mês</span>
              </p>
              <p className="mt-2 text-sm text-muted-foreground">{p.description}</p>
              <ul className="mt-3 grid gap-1 text-sm">
                {p.perks.map((x) => (
                  <li key={x}>— {x}</li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">
                {rows.filter((s) => s.plan_id === p.id && s.status === "ativa").length} assinante(s)
                ativo(s)
                {!p.active && " · oculto"}
              </p>
            </article>
          ))}
        </div>
      )}

      <ChargeDialog sub={charging} onClose={() => setCharging(null)} />
      <AddDialog
        open={adding}
        plans={(plans.data ?? []).filter((p) => p.active)}
        onClose={() => setAdding(false)}
      />
      <PlanDialog value={editPlan} onClose={() => setEditPlan(null)} />
      <Confirm
        open={!!cancel}
        onOpenChange={(o) => !o && setCancel(null)}
        title="Cancelar assinatura?"
        text={`${cancel?.customer?.name} deixa de ser assinante. Os pagamentos já recebidos continuam no financeiro.`}
        confirmLabel="Cancelar assinatura"
        destructive
        onConfirm={() => cancel && setStatus.mutate({ id: cancel.id, s: "cancelada" })}
      />
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  gold,
  warn,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  gold?: boolean;
  warn?: boolean;
}) {
  return (
    <div className="kpi">
      <p className="kpi-label">{label}</p>
      <p className={`kpi-value ${gold ? "text-gold" : ""} ${warn ? "text-destructive" : ""}`}>
        {value}
      </p>
      {hint && <p className="kpi-hint">{hint}</p>}
    </div>
  );
}

function ChargeDialog({ sub, onClose }: { sub: Subscription | null; onClose: () => void }) {
  const [method, setMethod] = useState<PayMethod>("pix");
  const charge = useAction(
    () => api.chargeSubscription(sub!.id, method),
    "Mensalidade recebida. Próximo vencimento atualizado.",
    KEYS,
  );
  return (
    <Dialog open={!!sub} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-border bg-popover sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Receber mensalidade</DialogTitle>
          <DialogDescription>
            {sub?.customer?.name} · {sub?.plan?.name} · {money(sub?.price_cents)}
          </DialogDescription>
        </DialogHeader>
        <Field label="Forma de pagamento" htmlFor="ch-m">
          <select
            id="ch-m"
            className={selectCls}
            value={method}
            onChange={(e) => setMethod(e.target.value as PayMethod)}
          >
            {(Object.keys(METHOD_LABEL) as PayMethod[]).map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        <Btn
          disabled={charge.isPending}
          onClick={() => charge.mutate(undefined, { onSuccess: onClose })}
        >
          Registrar {money(sub?.price_cents)}
        </Btn>
      </DialogContent>
    </Dialog>
  );
}

function AddDialog({
  open,
  plans,
  onClose,
}: {
  open: boolean;
  plans: Plan[];
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [plan, setPlan] = useState("");
  const found = useQuery({
    queryKey: ["customers", "sub-search", q],
    queryFn: () => api.searchCustomers(q, 0, 8),
    enabled: open && q.trim().length >= 2 && !customer,
  });
  const add = useAction(
    () => api.subscribe(customer!.id, plan || plans[0]!.id),
    "Assinatura criada.",
    KEYS,
  );
  const reset = () => {
    setQ("");
    setCustomer(null);
    setPlan("");
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && reset()}>
      <DialogContent className="border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nova assinatura</DialogTitle>
          <DialogDescription>O primeiro vencimento fica para daqui a um mês.</DialogDescription>
        </DialogHeader>
        <Field label="Cliente" htmlFor="sub-q">
          {customer ? (
            <div className="flex items-center justify-between rounded-md border border-gold/50 px-3 py-2 text-sm">
              {customer.name}
              <button className="text-xs text-gold" onClick={() => setCustomer(null)}>
                trocar
              </button>
            </div>
          ) : (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="sub-q"
                className={`${smallInputCls} pl-9`}
                placeholder="Nome ou telefone"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          )}
        </Field>
        {!customer && (found.data?.rows ?? []).length > 0 && (
          <ul className="max-h-48 overflow-y-auto rounded-md border border-border">
            {found.data!.rows.map((c) => (
              <li key={c.id}>
                <button
                  className="w-full px-3 py-2 text-left text-sm hover:bg-secondary"
                  onClick={() => setCustomer({ id: c.id, name: c.name })}
                >
                  {c.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <Field label="Plano" htmlFor="sub-p">
          <select
            id="sub-p"
            className={selectCls}
            value={plan || plans[0]?.id || ""}
            onChange={(e) => setPlan(e.target.value)}
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {money(p.price_cents)}/mês
              </option>
            ))}
          </select>
        </Field>
        <Btn
          disabled={!customer || !plans.length || add.isPending}
          onClick={() => add.mutate(undefined, { onSuccess: reset })}
        >
          Criar assinatura
        </Btn>
      </DialogContent>
    </Dialog>
  );
}

function PlanDialog({ value, onClose }: { value: Partial<Plan> | null; onClose: () => void }) {
  const [f, setF] = useState<Partial<Plan>>({});
  const [price, setPrice] = useState("");
  const [perks, setPerks] = useState("");
  const key = value?.id ?? (value ? "novo" : "");
  useEffect(() => {
    if (!value) return;
    setF(value);
    setPrice(centsToInput(value.price_cents));
    setPerks((value.perks ?? []).join("\n"));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const cents = parseMoney(price);
  const save = useAction(
    () =>
      api.upsertPlan({
        ...(f.id ? { id: f.id } : {}),
        name: (f.name ?? "").trim(),
        description: f.description ?? "",
        price_cents: cents ?? 0,
        cuts_per_month: f.cuts_per_month ?? null,
        perks: perks
          .split("\n")
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 8),
        highlight: f.highlight ?? false,
        active: f.active ?? true,
        sort: f.sort ?? 0,
      }),
    "Plano salvo.",
    KEYS,
  );
  const ok = (f.name ?? "").trim().length > 0 && (cents ?? 0) > 0;
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{f.id ? "Editar plano" : "Novo plano"}</DialogTitle>
          <DialogDescription>Planos ativos aparecem no site, na seção do clube.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Nome" htmlFor="pl-n">
            <input
              id="pl-n"
              className={smallInputCls}
              maxLength={60}
              value={f.name ?? ""}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Preço por mês (R$)" htmlFor="pl-p">
              <input
                id="pl-p"
                inputMode="decimal"
                className={smallInputCls}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </Field>
            <Field label="Cortes por mês" htmlFor="pl-c" hint="Vazio = ilimitado">
              <input
                id="pl-c"
                type="number"
                min={1}
                className={smallInputCls}
                value={f.cuts_per_month ?? ""}
                onChange={(e) =>
                  setF({ ...f, cuts_per_month: e.target.value ? +e.target.value : null })
                }
              />
            </Field>
          </div>
          <Field label="Descrição" htmlFor="pl-d">
            <input
              id="pl-d"
              className={smallInputCls}
              maxLength={300}
              value={f.description ?? ""}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </Field>
          <Field label="Benefícios (um por linha)" htmlFor="pl-b">
            <textarea
              id="pl-b"
              rows={4}
              className={`${smallInputCls} h-auto py-2`}
              value={perks}
              onChange={(e) => setPerks(e.target.value)}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.highlight ?? false}
              onChange={(e) => setF({ ...f, highlight: e.target.checked })}
            />{" "}
            Destacar como “mais escolhido”
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.active ?? true}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />{" "}
            Ativo (aparece no site)
          </label>
          <Btn
            disabled={!ok || save.isPending}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            Salvar plano
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}
