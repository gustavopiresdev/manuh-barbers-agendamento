import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Download, Plus, Undo2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import * as api from "@/lib/sys/api";
import { useIsOwner } from "@/lib/sys/auth";
import { useBarbers, useServices, useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, addDays, fmtDateTime, todayKey, zoned } from "@/lib/sys/time";
import { download, money, parseMoney, toCsv } from "@/lib/sys/format";
import { METHOD_LABEL, STATUS_LABEL, type Appointment } from "@/lib/sys/types";
import {
  AnimatedNumber,
  Confirm,
  EmptyState,
  ErrorState,
  Field,
  Skeleton,
  Spinner,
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
import { PaymentDialog } from "@/components/sys/admin/appointment";

export const Route = createFileRoute("/admin/financeiro")({ component: Financeiro });

function Financeiro() {
  const owner = useIsOwner();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const today = todayKey(tz);
  const [from, setFrom] = useState(today.slice(0, 8) + "01");
  const [to, setTo] = useState(today);
  const [barber, setBarber] = useState("");
  const [service, setService] = useState("");
  const [tab, setTab] = useState<"pendentes" | "pagamentos" | "despesas">("pendentes");
  const [paying, setPaying] = useState<{ a: Appointment | null; v: number } | null>(null);
  const [expense, setExpense] = useState(false);
  const [voiding, setVoiding] = useState<{ kind: "p" | "e"; id: string } | null>(null);
  const [reason, setReason] = useState("");
  const barbers = useBarbers();
  const services = useServices();

  const t0 = zoned(from, "00:00", tz),
    t1 = zoned(addDays(to, 1), "00:00", tz);
  const stats = useQuery({
    queryKey: ["dashboard", from, to, barber],
    queryFn: () => api.dashboard(from, to, barber || null),
    enabled: owner && from <= to,
  });
  const pays = useQuery({
    queryKey: ["payments", t0, t1],
    queryFn: () => api.listPayments(t0, t1),
    enabled: owner,
  });
  const exps = useQuery({
    queryKey: ["expenses", from, to],
    queryFn: () => api.listExpenses(from, to),
    enabled: owner,
  });
  const appts = useQuery({
    queryKey: ["appointments", t0, t1],
    queryFn: () => api.listAppointments(t0, t1),
    enabled: owner,
  });
  const apptPays = useQuery({
    queryKey: ["payments", "for", (appts.data ?? []).map((a) => a.id).join()],
    queryFn: () => api.paymentsFor((appts.data ?? []).map((a) => a.id)),
    enabled: owner && !!appts.data,
  });

  const paidBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of apptPays.data ?? [])
      if (!p.voided_at && p.appointment_id)
        m.set(p.appointment_id, (m.get(p.appointment_id) ?? 0) + p.amount_cents);
    return m;
  }, [apptPays.data]);
  const pending = (appts.data ?? []).filter(
    (a) =>
      a.status === "concluido" &&
      (paidBy.get(a.id) ?? 0) < a.price_cents &&
      (!barber || a.barber_id === barber) &&
      (!service || a.service_id === service),
  );
  const payList = (pays.data ?? []).filter(
    (p) =>
      (!barber || p.barber_id === barber) &&
      (!service ||
        (appts.data ?? []).find((a) => a.id === p.appointment_id)?.service_id === service),
  );
  const voidAct = useAction(
    () =>
      voiding!.kind === "p"
        ? api.voidPayment(voiding!.id, reason)
        : api.voidExpense(voiding!.id, reason),
    "Estorno registrado.",
    [["expenses"]],
  );

  if (!owner)
    return (
      <EmptyState title="Acesso do proprietário" text="O financeiro é restrito ao proprietário." />
    );
  const svcName = (id: string) => services.data?.find((s) => s.id === id)?.name ?? "";
  const barName = (id: string | null) => barbers.data?.find((b) => b.id === id)?.name ?? "";
  const exportCsv = (kind: string) => {
    if (kind === "pagamentos")
      download(
        `pagamentos_${from}_${to}.csv`,
        toCsv(
          payList.map((p) => ({
            data: fmtDateTime(p.paid_at, tz),
            valor: (p.amount_cents / 100).toFixed(2).replace(".", ","),
            forma: METHOD_LABEL[p.method],
            profissional: barName(p.barber_id),
            observacao: p.note,
            estornado: p.voided_at ? "sim" : "não",
            motivo_estorno: p.void_reason,
          })),
        ),
      );
    if (kind === "despesas")
      download(
        `despesas_${from}_${to}.csv`,
        toCsv(
          (exps.data ?? []).map((e) => ({
            data: e.spent_on,
            valor: (e.amount_cents / 100).toFixed(2).replace(".", ","),
            categoria: e.category,
            descricao: e.description,
            estornada: e.voided_at ? "sim" : "não",
          })),
        ),
      );
    if (kind === "agendamentos")
      download(
        `agendamentos_${from}_${to}.csv`,
        toCsv(
          (appts.data ?? [])
            .filter(
              (a) => (!barber || a.barber_id === barber) && (!service || a.service_id === service),
            )
            .map((a) => ({
              inicio: fmtDateTime(a.starts_at, tz),
              cliente: a.customer?.name ?? "",
              servico: svcName(a.service_id),
              profissional: barName(a.barber_id),
              status: STATUS_LABEL[a.status],
              valor: (a.price_cents / 100).toFixed(2).replace(".", ","),
              recebido: ((paidBy.get(a.id) ?? 0) / 100).toFixed(2).replace(".", ","),
              origem: a.source,
            })),
        ),
      );
  };
  const f = stats.data?.financeiro;

  return (
    <div>
      <PageHeader
        eyebrow="Financeiro"
        title="Caixa"
        text="Receita = pagamentos registrados. Agendamentos não contam como dinheiro recebido."
        actions={
          <>
            <Btn variant="outline" onClick={() => setExpense(true)}>
              <Plus /> Despesa
            </Btn>
            <Btn onClick={() => setPaying({ a: null, v: 0 })}>
              <Plus /> Recebimento
            </Btn>
          </>
        }
      />
      <div className="app-page mb-5 grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-end">
        <Field label="De" htmlFor="fi-from">
          <input
            id="fi-from"
            type="date"
            className={smallInputCls}
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field label="Até" htmlFor="fi-to">
          <input
            id="fi-to"
            type="date"
            className={smallInputCls}
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
        <select
          className={selectCls}
          value={barber}
          onChange={(e) => setBarber(e.target.value)}
          aria-label="Profissional"
        >
          <option value="">Todos os profissionais</option>
          {(barbers.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <select
          className={selectCls}
          value={service}
          onChange={(e) => setService(e.target.value)}
          aria-label="Serviço"
        >
          <option value="">Todos os serviços</option>
          {(services.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {stats.error ? (
        <ErrorState error={stats.error} onRetry={() => stats.refetch()} />
      ) : !f ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            ["Recebido", f.recebido_cents, "text-success"],
            ["Pendente", f.pendente_cents, ""],
            ["Agendado", f.agendado_cents, ""],
            ["Despesas", f.despesas_cents, ""],
            ["Saldo", f.recebido_cents - f.despesas_cents, "text-gold"],
          ].map(([k, v, c]) => (
            <div key={k as string} className="panel p-4">
              <p
                className="text-xs uppercase text-muted-foreground"
                style={{ letterSpacing: "0.1em" }}
              >
                {k}
              </p>
              <p className={`mt-2 font-display text-2xl ${c}`}>
                <AnimatedNumber value={v as number} format={(n) => money(Math.round(n))} />
              </p>
            </div>
          ))}
        </div>
      )}
      {f && Object.keys(f.por_metodo).length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Por forma:{" "}
          {Object.entries(f.por_metodo)
            .map(([k, v]) => `${METHOD_LABEL[k as keyof typeof METHOD_LABEL]} ${money(v ?? 0)}`)
            .join(" · ")}
          {service && " (resumo sem filtro de serviço)"}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Lista"
          value={tab}
          onChange={setTab}
          options={[
            { value: "pendentes", label: `A receber (${pending.length})` },
            { value: "pagamentos", label: "Pagamentos" },
            { value: "despesas", label: "Despesas" },
          ]}
        />
        <div className="flex gap-2">
          <Btn
            variant="outline"
            onClick={() => exportCsv(tab === "pendentes" ? "agendamentos" : tab)}
          >
            <Download /> Exportar CSV
          </Btn>
        </div>
      </div>

      <Card className="mt-3">
        {tab === "pendentes" &&
          (appts.isLoading ? (
            <Skeleton className="h-32" />
          ) : pending.length === 0 ? (
            <EmptyState
              title="Nada a receber"
              text="Todos os atendimentos concluídos no período têm pagamento registrado."
            />
          ) : (
            <ul className="divide-y divide-border">
              {pending.map((a) => {
                const due = a.price_cents - (paidBy.get(a.id) ?? 0);
                return (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {a.customer?.name} · {svcName(a.service_id)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {fmtDateTime(a.starts_at, tz)} · {barName(a.barber_id)}
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="num">{money(due)}</span>
                      <Btn onClick={() => setPaying({ a, v: due })}>Receber</Btn>
                    </span>
                  </li>
                );
              })}
            </ul>
          ))}
        {tab === "pagamentos" &&
          (pays.isLoading ? (
            <Skeleton className="h-32" />
          ) : payList.length === 0 ? (
            <EmptyState title="Nenhum pagamento no período" />
          ) : (
            <ul className="divide-y divide-border">
              {payList.map((p) => (
                <li
                  key={p.id}
                  className={`flex items-center justify-between gap-3 py-3 text-sm ${p.voided_at ? "opacity-50" : ""}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {METHOD_LABEL[p.method]}
                      {p.appointment_id
                        ? ` · ${(appts.data ?? []).find((a) => a.id === p.appointment_id)?.customer?.name ?? "agendamento"}`
                        : " · avulso"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {fmtDateTime(p.paid_at, tz)}
                      {p.note && ` · ${p.note}`}
                      {p.voided_at && ` · estornado: ${p.void_reason}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={`num ${p.voided_at ? "line-through" : ""}`}>
                      {money(p.amount_cents)}
                    </span>
                    {!p.voided_at && (
                      <Btn
                        variant="ghost"
                        className="w-10 px-0"
                        aria-label="Estornar"
                        onClick={() => {
                          setReason("");
                          setVoiding({ kind: "p", id: p.id });
                        }}
                      >
                        <Undo2 />
                      </Btn>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ))}
        {tab === "despesas" &&
          (exps.isLoading ? (
            <Skeleton className="h-32" />
          ) : !exps.data?.length ? (
            <EmptyState title="Nenhuma despesa no período" />
          ) : (
            <ul className="divide-y divide-border">
              {exps.data.map((e) => (
                <li
                  key={e.id}
                  className={`flex items-center justify-between gap-3 py-3 text-sm ${e.voided_at ? "opacity-50" : ""}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {e.category}
                      {e.description && ` · ${e.description}`}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {e.spent_on.split("-").reverse().join("/")}
                      {e.voided_at && ` · estornada: ${e.void_reason}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className={`num ${e.voided_at ? "line-through" : ""}`}>
                      {money(e.amount_cents)}
                    </span>
                    {!e.voided_at && (
                      <Btn
                        variant="ghost"
                        className="w-10 px-0"
                        aria-label="Estornar despesa"
                        onClick={() => {
                          setReason("");
                          setVoiding({ kind: "e", id: e.id });
                        }}
                      >
                        <Undo2 />
                      </Btn>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ))}
      </Card>
      {(pays.error || exps.error || appts.error) && (
        <ErrorState error={pays.error || exps.error || appts.error} />
      )}

      <PaymentDialog
        open={!!paying}
        onOpenChange={(o) => !o && setPaying(null)}
        appointment={paying?.a ?? null}
        suggested={paying?.v ?? 0}
      />
      <ExpenseDialog open={expense} onOpenChange={setExpense} today={today} />
      <Confirm
        open={!!voiding}
        onOpenChange={(o) => !o && setVoiding(null)}
        title="Estornar lançamento?"
        text="O lançamento continua no histórico, marcado como estornado, e deixa de contar nos totais."
        destructive
        confirmLabel="Estornar"
        confirmDisabled={reason.trim().length < 3}
        onConfirm={() => {
          if (reason.trim().length >= 3) {
            voidAct.mutate(undefined);
            setVoiding(null);
          }
        }}
      >
        <input
          className={smallInputCls}
          placeholder="Motivo (obrigatório)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
        />
        {reason.trim().length < 3 && (
          <p className="text-xs text-muted-foreground">Informe o motivo para estornar.</p>
        )}
      </Confirm>
    </div>
  );
}

function ExpenseDialog({
  open,
  onOpenChange,
  today,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  today: string;
}) {
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("Produtos");
  const [description, setDescription] = useState("");
  const [day, setDay] = useState(today);
  const act = useAction(
    () =>
      api.addExpense({
        amount_cents: parseMoney(amount) ?? 0,
        category: category.trim() || "outros",
        description,
        spent_on: day,
      }),
    "Despesa registrada.",
    [["expenses"]],
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-popover sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Registrar despesa</DialogTitle>
          <DialogDescription>Aluguel, produtos, contas e outros gastos.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Valor (R$)" htmlFor="ex-v">
            <input
              id="ex-v"
              inputMode="decimal"
              className={smallInputCls}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
            />
          </Field>
          <Field label="Categoria" htmlFor="ex-c">
            <input
              id="ex-c"
              list="ex-cats"
              className={smallInputCls}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              maxLength={60}
            />
          </Field>
          <datalist id="ex-cats">
            {[
              "Aluguel",
              "Produtos",
              "Energia",
              "Água",
              "Internet",
              "Equipamentos",
              "Marketing",
              "Comissões",
              "Impostos",
              "Outros",
            ].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <Field label="Descrição" htmlFor="ex-d">
            <input
              id="ex-d"
              className={smallInputCls}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={300}
            />
          </Field>
          <Field label="Data" htmlFor="ex-day">
            <input
              id="ex-day"
              type="date"
              className={smallInputCls}
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </Field>
          <Btn
            disabled={!parseMoney(amount) || act.isPending}
            onClick={() =>
              act.mutate(undefined, {
                onSuccess: () => {
                  onOpenChange(false);
                  setAmount("");
                  setDescription("");
                },
              })
            }
          >
            {act.isPending && <Spinner />} Registrar
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}
