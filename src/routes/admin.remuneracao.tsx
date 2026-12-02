import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AlertTriangle, BadgeCheck, Banknote, History, Plus, Scale, Undo2 } from "lucide-react";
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
import { DEFAULT_TZ, fmtDateTime, todayKey } from "@/lib/sys/time";
import { centsToInput, money, parseMoney } from "@/lib/sys/format";
import {
  BASE_HELP,
  BASE_LABEL,
  KIND_LABEL,
  bpFromInput,
  pctFromBp,
  ruleText,
  simulate,
  type BaseMode,
  type RuleKind,
} from "@/lib/sys/remuneracao";
import {
  METHOD_LABEL,
  STATUS_LABEL,
  type CommissionAlertKind,
  type CommissionLine,
  type CommissionRuleRow,
  type CommissionStatement,
  type PayMethod,
} from "@/lib/sys/types";
import { Confirm, EmptyState, ErrorState, Field, Skeleton, Spinner } from "@/components/sys/ui";
import {
  Btn,
  Card,
  PageHeader,
  Segmented,
  selectCls,
  smallInputCls,
  useAction,
} from "@/components/sys/admin/common";
import {
  Kpi,
  MonthNav,
  PayState,
  StateChip,
  fmtDay,
  lastDay,
  monthTitle,
  newKey,
} from "@/components/sys/admin/remuneracao-ui";

export const Route = createFileRoute("/admin/remuneracao")({ component: Remuneracao });

const KEYS = [["remuneracao"], ["settings"]];
type Tab = "resumo" | "apuracao" | "regras" | "repasses";

const ALERTA: Record<CommissionAlertKind, (n: number) => string> = {
  base_indefinida: (n) =>
    `${n} atendimento(s) concluído(s) aguardam a definição da base de cálculo para serem calculados.`,
  sem_regra: (n) => `${n} atendimento(s) concluído(s) sem regra de remuneração vigente.`,
  a_aprovar: (n) => `${n} atendimento(s) com remuneração calculada aguardando sua aprovação.`,
  divergente: (n) =>
    `${n} apuração(ões) aprovada(s) com pagamento, preço ou situação alterados depois. Revise: estorne e aprove de novo se for o caso.`,
  pagamento_incompleto: (n) =>
    `${n} atendimento(s) concluído(s) com pagamento do cliente menor que o preço do serviço.`,
  pago_acima_do_preco: (n) =>
    `${n} atendimento(s) com pagamento do cliente acima do preço do serviço.`,
  saldo_negativo: (n) =>
    `${n} profissional(is) com saldo negativo: foi repassado mais do que o aprovado após estornos.`,
  pagamento_cliente_divergente: (n) =>
    `${n} pagamento(s) de cliente registrado(s) em outro profissional (anterior à correção de 16/10).`,
};

function Remuneracao() {
  const owner = useIsOwner();
  const settings = useSettings();
  const barbers = useBarbers();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const today = todayKey(tz);
  const [ym, setYm] = useState(today.slice(0, 7));
  const [barber, setBarber] = useState("");
  const [tab, setTab] = useState<Tab>("resumo");
  const from = `${ym}-01`;
  const to = lastDay(ym);
  const st = useQuery({
    queryKey: ["remuneracao", from, to, barber],
    queryFn: () => api.commissionStatement(from, to, barber || null),
    enabled: owner,
  });

  if (!owner)
    return (
      <EmptyState title="Área do proprietário" text="A remuneração é restrita ao proprietário." />
    );

  return (
    <div className="min-w-0">
      <PageHeader
        eyebrow="Gestão"
        title="Remuneração"
        text={`Regras, apuração e repasses da equipe em ${monthTitle(ym)}.`}
        actions={
          <>
            <MonthNav ym={ym} onChange={setYm} />
            <select
              aria-label="Profissional"
              className={selectCls}
              value={barber}
              onChange={(e) => setBarber(e.target.value)}
            >
              <option value="">Toda a equipe</option>
              {(barbers.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </>
        }
      />
      {st.isLoading ? (
        <div className="grid gap-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-80" />
        </div>
      ) : st.error ? (
        <ErrorState error={st.error} onRetry={() => st.refetch()} />
      ) : (
        <div className="app-page grid min-w-0 gap-4">
          <BaseCard mode={st.data!.base_mode} />
          <div className="overflow-x-auto">
            <Segmented
              label="Seção"
              value={tab}
              onChange={setTab}
              options={[
                { value: "resumo", label: "Resumo" },
                { value: "apuracao", label: "Apuração" },
                { value: "regras", label: "Regras" },
                { value: "repasses", label: "Repasses" },
              ]}
            />
          </div>
          {tab === "resumo" && <Resumo d={st.data!} onGo={setTab} />}
          {tab === "apuracao" && <Apuracao d={st.data!} tz={tz} />}
          {tab === "regras" && <Regras d={st.data!} barberFilter={barber} today={today} />}
          {tab === "repasses" && (
            <Repasses d={st.data!} today={today} from={from} to={to} tz={tz} />
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------- base de cálculo (decisão comercial do proprietário) ---------------- */
function BaseCard({ mode }: { mode: BaseMode | null }) {
  const [pick, setPick] = useState<BaseMode | null>(null);
  const save = useAction(
    (m: BaseMode) => api.saveSettings({ comissao_base: m }),
    "Base de cálculo salva.",
    KEYS,
  );
  const options: BaseMode[] = ["preco_servico", "valor_recebido"];
  if (mode)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-[#0f1216] px-4 py-3 text-sm">
        <p>
          <Scale className="mr-2 inline h-4 w-4 text-gold" aria-hidden />
          Base de cálculo: <strong>{BASE_LABEL[mode]}</strong>
          <span className="text-muted-foreground"> — {BASE_HELP[mode]}</span>
        </p>
        <Btn
          variant="ghost"
          onClick={() => setPick(mode === "preco_servico" ? "valor_recebido" : "preco_servico")}
        >
          Alterar
        </Btn>
        <Confirm
          open={!!pick}
          onOpenChange={(o) => !o && setPick(null)}
          title={`Mudar a base para "${pick ? BASE_LABEL[pick] : ""}"?`}
          text="Vale para os próximos cálculos e aprovações. O que já foi aprovado continua com a base usada na época."
          confirmLabel="Mudar a base"
          onConfirm={() => pick && save.mutate(pick)}
        />
      </div>
    );
  return (
    <Card title="Defina a base de cálculo">
      <p className="mb-4 flex gap-2 text-sm text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        Enquanto a base não for escolhida, os valores aparecem só como estimativa e nada pode ser
        aprovado. É uma decisão comercial: o sistema não escolhe por você.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {options.map((o) => (
          <button
            key={o}
            onClick={() => setPick(o)}
            className="rounded-lg border border-border p-4 text-left transition-colors hover:border-gold/60 hover:bg-[var(--gold-soft)]"
          >
            <p className="font-medium">{BASE_LABEL[o]}</p>
            <p className="mt-1 text-sm text-muted-foreground">{BASE_HELP[o]}</p>
          </button>
        ))}
      </div>
      <Confirm
        open={!!pick}
        onOpenChange={(o) => !o && setPick(null)}
        title={`Usar "${pick ? BASE_LABEL[pick] : ""}" como base?`}
        text={pick ? BASE_HELP[pick] : ""}
        confirmLabel="Definir base"
        onConfirm={() => pick && save.mutate(pick)}
      />
    </Card>
  );
}

/* ---------------- resumo ---------------- */
function Resumo({ d, onGo }: { d: CommissionStatement; onGo: (t: Tab) => void }) {
  const [payFor, setPayFor] = useState<string | null>(null);
  const sum = (k: keyof (typeof d.profissionais)[number]) =>
    d.profissionais.reduce((m, p) => m + Number(p[k] ?? 0), 0);
  return (
    <>
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi
          label="Estimado"
          value={money(sum("estimado_cents"))}
          hint="Agendados do mês, pela regra atual"
          tone="muted"
        />
        <Kpi
          label="A aprovar"
          value={money(sum("calculado_cents"))}
          hint="Concluídos, ainda provisórios"
        />
        <Kpi
          label="Aprovado no mês"
          value={money(sum("aprovado_periodo_cents"))}
          hint="Congelado no livro (com estornos e ajustes)"
          tone="gold"
        />
        <Kpi
          label="Repassado no mês"
          value={money(sum("pago_periodo_cents"))}
          hint="Repasses registrados com data no mês"
        />
        <Kpi
          label="Saldo a repassar"
          value={money(sum("saldo_cents"))}
          hint="Todo o aprovado − todos os repasses"
          tone={sum("saldo_cents") < 0 ? "warn" : "gold"}
        />
      </div>

      {d.alertas.length > 0 && (
        <Card title="Atenção">
          <ul className="grid gap-2 text-sm">
            {d.alertas.map((a) => (
              <li key={a.tipo} className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden />
                <span className="flex-1">{ALERTA[a.tipo](a.n)}</span>
                {["a_aprovar", "divergente", "sem_regra"].includes(a.tipo) && (
                  <button
                    className="text-xs text-gold underline-offset-4 hover:underline"
                    onClick={() => onGo(a.tipo === "sem_regra" ? "regras" : "apuracao")}
                  >
                    {a.tipo === "sem_regra" ? "Criar regra" : "Ver apuração"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Por profissional" className="min-w-0">
        {d.profissionais.length === 0 ? (
          <EmptyState title="Nenhum profissional no período" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 font-medium">Profissional</th>
                  <th className="py-2 text-right font-medium">Concluídos</th>
                  <th className="py-2 text-right font-medium">Valor dos serviços</th>
                  <th className="py-2 text-right font-medium">Estimado</th>
                  <th className="py-2 text-right font-medium">A aprovar</th>
                  <th className="py-2 text-right font-medium">Aprovado no mês</th>
                  <th className="py-2 text-right font-medium">Repassado no mês</th>
                  <th className="py-2 text-right font-medium">Saldo</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.profissionais.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2">
                      {p.nome}
                      {!p.ativo && (
                        <span className="ml-2 text-xs text-muted-foreground">inativo</span>
                      )}
                      {p.pendentes_definicao > 0 && (
                        <span className="ml-2 text-xs text-amber-300">
                          {p.pendentes_definicao} sem cálculo
                        </span>
                      )}
                    </td>
                    <td className="num py-2 text-right">{p.concluidos}</td>
                    <td className="num py-2 text-right">{money(p.servicos_cents)}</td>
                    <td className="num py-2 text-right text-muted-foreground">
                      {money(p.estimado_cents)}
                    </td>
                    <td className="num py-2 text-right">{money(p.calculado_cents)}</td>
                    <td className="num py-2 text-right text-gold">
                      {money(p.aprovado_periodo_cents)}
                    </td>
                    <td className="num py-2 text-right">{money(p.pago_periodo_cents)}</td>
                    <td
                      className={`num py-2 text-right font-medium ${p.saldo_cents < 0 ? "text-destructive" : ""}`}
                    >
                      {money(p.saldo_cents)}
                    </td>
                    <td className="py-2 text-right">
                      <Btn
                        variant="outline"
                        disabled={p.saldo_cents <= 0}
                        onClick={() => setPayFor(p.id)}
                      >
                        <Banknote /> Repassar
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Estimado e A aprovar mudam se a regra ou o atendimento mudar. Aprovado não muda: correções
          entram como estorno ou ajuste, com motivo. Nada disto entra no caixa de clientes.
        </p>
      </Card>
      <PayoutDialog open={!!payFor} onClose={() => setPayFor(null)} d={d} barberId={payFor ?? ""} />
    </>
  );
}

/* ---------------- apuração ---------------- */
function Apuracao({ d, tz }: { d: CommissionStatement; tz: string }) {
  const [only, setOnly] = useState<"aprovar" | "todos">("aprovar");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [reverse, setReverse] = useState<CommissionLine | null>(null);
  const [reason, setReason] = useState("");
  const lines = useMemo(
    () =>
      d.linhas
        .filter((l) =>
          only === "aprovar"
            ? l.state === "calculado" ||
              l.divergente ||
              (l.status === "concluido" && ["sem_regra", "indefinido"].includes(l.state))
            : true,
        )
        .sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1)),
    [d.linhas, only],
  );
  const approvable = lines.filter((l) => l.state === "calculado");
  const chosen = approvable.filter((l) => sel.has(l.appointment_id));
  const total = chosen.reduce((m, l) => m + (l.amount_cents ?? 0), 0);
  const approve = useAction(
    () => api.approveCommissions(chosen.map((l) => l.appointment_id)),
    (r) =>
      r.ignorados.length
        ? `${r.aprovados} aprovado(s); ${r.ignorados.length} ignorado(s) por terem mudado.`
        : `${r.aprovados} aprovado(s).`,
    KEYS,
  );
  const rev = useAction(
    () => api.reverseCommission(reverse!.entry_id!, reason),
    "Estorno lançado. O atendimento voltou para a apuração.",
    KEYS,
  );
  const toggleAll = () =>
    setSel(
      chosen.length === approvable.length
        ? new Set()
        : new Set(approvable.map((l) => l.appointment_id)),
    );

  return (
    <Card
      className="min-w-0"
      title="Atendimentos do mês"
      action={
        <Segmented
          label="Filtro"
          value={only}
          onChange={setOnly}
          options={[
            { value: "aprovar", label: "Pendências" },
            { value: "todos", label: "Todos" },
          ]}
        />
      }
    >
      {lines.length === 0 ? (
        <EmptyState
          icon={<BadgeCheck className="h-5 w-5" />}
          title={only === "aprovar" ? "Nada pendente neste mês" : "Nenhum atendimento no mês"}
        />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="w-8 py-2">
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos os calculados"
                      checked={approvable.length > 0 && chosen.length === approvable.length}
                      disabled={!approvable.length}
                      onChange={toggleAll}
                    />
                  </th>
                  <th className="py-2 font-medium">Data</th>
                  <th className="py-2 font-medium">Profissional</th>
                  <th className="py-2 font-medium">Serviço · cliente</th>
                  <th className="py-2 font-medium">Situação</th>
                  <th className="py-2 text-right font-medium">Preço</th>
                  <th className="py-2 text-right font-medium">Pago</th>
                  <th className="py-2 text-right font-medium">Base</th>
                  <th className="py-2 font-medium">Regra</th>
                  <th className="py-2 text-right font-medium">Remuneração</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l) => (
                  <tr key={l.appointment_id}>
                    <td className="py-2">
                      {l.state === "calculado" && (
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${l.service_name} de ${l.barber_name}`}
                          checked={sel.has(l.appointment_id)}
                          onChange={(e) => {
                            const n = new Set(sel);
                            if (e.target.checked) n.add(l.appointment_id);
                            else n.delete(l.appointment_id);
                            setSel(n);
                          }}
                        />
                      )}
                    </td>
                    <td className="num py-2 whitespace-nowrap">{fmtDateTime(l.starts_at, tz)}</td>
                    <td className="py-2">{l.barber_name}</td>
                    <td className="py-2">
                      {l.service_name}
                      <span className="block text-xs text-muted-foreground">{l.customer_name}</span>
                    </td>
                    <td className="py-2">
                      <span className="block text-xs text-muted-foreground">
                        {STATUS_LABEL[l.status]}
                      </span>
                      <StateChip state={l.state} divergente={l.divergente} />
                    </td>
                    <td className="num py-2 text-right">{money(l.price_cents)}</td>
                    <td
                      className={`num py-2 text-right ${l.paid_cents < l.price_cents && l.status === "concluido" ? "text-amber-300" : ""}`}
                    >
                      {money(l.paid_cents)}
                    </td>
                    <td className="num py-2 text-right">{money(l.base_cents)}</td>
                    <td className="py-2 text-xs text-muted-foreground">
                      {l.rule_kind
                        ? ruleText({
                            kind: l.rule_kind,
                            percent_bp: l.percent_bp,
                            fixed_cents: l.fixed_cents,
                          })
                        : "—"}
                    </td>
                    <td className="num py-2 text-right font-medium">
                      {l.amount_cents == null ? (
                        <span className="text-amber-300">pendente</span>
                      ) : (
                        money(l.amount_cents)
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {l.state === "aprovado" && l.entry_id && (
                        <Btn
                          variant="ghost"
                          aria-label="Estornar apuração"
                          onClick={() => {
                            setReason("");
                            setReverse(l);
                          }}
                        >
                          <Undo2 /> Estornar
                        </Btn>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="text-sm text-muted-foreground">
              {d.base_mode
                ? `${chosen.length} selecionado(s) · ${money(total)}`
                : "Defina a base de cálculo acima para aprovar."}
            </p>
            <Btn
              disabled={!chosen.length || !d.base_mode || approve.isPending}
              onClick={() => setConfirm(true)}
            >
              {approve.isPending ? <Spinner /> : <BadgeCheck />} Aprovar selecionados
            </Btn>
          </div>
        </>
      )}
      <Confirm
        open={confirm}
        onOpenChange={setConfirm}
        title={`Aprovar ${chosen.length} remuneração(ões)?`}
        text={`Total de ${money(total)}. Depois de aprovado, o valor fica congelado com a regra e a base usadas hoje; mudanças futuras de regra não alteram este registro.`}
        confirmLabel="Aprovar"
        onConfirm={() => approve.mutate(undefined, { onSuccess: () => setSel(new Set()) })}
      />
      <Confirm
        open={!!reverse}
        onOpenChange={(o) => !o && setReverse(null)}
        title="Estornar esta apuração?"
        text={
          reverse
            ? `${reverse.barber_name} · ${reverse.service_name} · ${money(reverse.amount_cents)}. Um lançamento negativo é registrado; o original continua no histórico.`
            : ""
        }
        confirmLabel="Estornar"
        destructive
        confirmDisabled={reason.trim().length < 3}
        onConfirm={() => rev.mutate(undefined)}
      >
        <Field label="Motivo (obrigatório)" htmlFor="rev-reason">
          <input
            id="rev-reason"
            className={smallInputCls}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
          />
        </Field>
      </Confirm>
    </Card>
  );
}

/* ---------------- regras ---------------- */
function Regras({
  d,
  barberFilter,
  today,
}: {
  d: CommissionStatement;
  barberFilter: string;
  today: string;
}) {
  const barbers = useBarbers();
  const [form, setForm] = useState<{ barber: string } | null>(null);
  const [revoke, setRevoke] = useState<CommissionRuleRow | null>(null);
  const [reason, setReason] = useState("");
  const [hist, setHist] = useState<string | null>(null);
  const rev = useAction(
    () => api.revokeCommissionRule(revoke!.id, reason),
    "Regra revogada.",
    KEYS,
  );
  const list = (barbers.data ?? []).filter((b) =>
    barberFilter ? b.id === barberFilter : b.active,
  );
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        {list.map((b) => {
          const rules = d.regras.filter((r) => r.barber_id === b.id);
          const active = rules.filter((r) => !r.revoked_at);
          const future = active.filter((r) => r.valid_from > today);
          const current = active.filter((r) => r.valid_from <= today);
          // a regra que vale hoje para cada alcance (geral ou serviço)
          const scopes = new Map<string, CommissionRuleRow>();
          for (const r of current.sort((x, y) => (x.valid_from < y.valid_from ? 1 : -1))) {
            const k = r.service_id ?? "*";
            if (!scopes.has(k)) scopes.set(k, r);
          }
          return (
            <Card
              key={b.id}
              title={b.name}
              action={
                <Btn variant="outline" onClick={() => setForm({ barber: b.id })}>
                  <Plus /> Nova regra
                </Btn>
              }
            >
              {scopes.size === 0 ? (
                <p className="text-sm text-amber-300">
                  Sem regra vigente: os atendimentos ficam "sem regra" e não podem ser aprovados.
                </p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {[...scopes.values()].map((r) => (
                    <li
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                    >
                      <span>
                        <strong>{ruleText(r)}</strong>{" "}
                        <span className="text-muted-foreground">
                          · {r.service_name ?? "todos os serviços"} · desde {fmtDay(r.valid_from)}
                        </span>
                        {r.note && (
                          <span className="block text-xs text-muted-foreground">{r.note}</span>
                        )}
                      </span>
                      <button
                        className="text-xs text-destructive underline-offset-4 hover:underline"
                        onClick={() => {
                          setReason("");
                          setRevoke(r);
                        }}
                      >
                        Revogar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {future.length > 0 && (
                <p className="mt-3 text-xs text-sky-300">
                  Programada:{" "}
                  {future
                    .map(
                      (r) =>
                        `${ruleText(r)} (${r.service_name ?? "todos"}) a partir de ${fmtDay(r.valid_from)}`,
                    )
                    .join("; ")}
                </p>
              )}
              <button
                className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setHist(hist === b.id ? null : b.id)}
                aria-expanded={hist === b.id}
              >
                <History className="h-3.5 w-3.5" /> Histórico ({rules.length})
              </button>
              {hist === b.id && (
                <ul className="mt-2 grid gap-1 border-t border-border pt-2 text-xs">
                  {rules.map((r) => (
                    <li key={r.id} className={r.revoked_at ? "text-muted-foreground" : ""}>
                      {fmtDay(r.valid_from)} · {ruleText(r)} ·{" "}
                      {r.service_name ?? "todos os serviços"}
                      {r.revoked_at
                        ? ` · revogada em ${fmtDay(r.revoked_at.slice(0, 10))}${r.revoke_reason ? ` (${r.revoke_reason})` : ""}`
                        : " · ativa"}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        Precedência: a regra do serviço específico vence a regra geral; entre regras do mesmo
        alcance, vale a de vigência mais recente até a data do atendimento. Regras não são editadas:
        cada mudança cria uma nova versão e a anterior fica no histórico.
      </p>
      <RuleDialog value={form} onClose={() => setForm(null)} d={d} today={today} />
      <Confirm
        open={!!revoke}
        onOpenChange={(o) => !o && setRevoke(null)}
        title="Revogar esta regra?"
        text={
          revoke
            ? `${ruleText(revoke)} · ${revoke.service_name ?? "todos os serviços"}. Atendimentos ainda não aprovados deixam de usá-la; os aprovados não mudam.`
            : ""
        }
        confirmLabel="Revogar"
        destructive
        confirmDisabled={reason.trim().length < 3}
        onConfirm={() => rev.mutate(undefined)}
      >
        <Field label="Motivo (obrigatório)" htmlFor="rule-rev">
          <input
            id="rule-rev"
            className={smallInputCls}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
          />
        </Field>
      </Confirm>
    </>
  );
}

function RuleDialog({
  value,
  onClose,
  d,
  today,
}: {
  value: { barber: string } | null;
  onClose: () => void;
  d: CommissionStatement;
  today: string;
}) {
  const barbers = useBarbers();
  const services = useServices();
  const [barber, setBarber] = useState("");
  const [service, setService] = useState("");
  const [kind, setKind] = useState<RuleKind>("percentual");
  const [pct, setPct] = useState("");
  const [fixed, setFixed] = useState("");
  const [from, setFrom] = useState(today);
  const [note, setNote] = useState("");
  const [sample, setSample] = useState("50,00");
  const [opened, setOpened] = useState<{ barber: string } | null>(null);
  if (value !== opened) {
    setOpened(value);
    if (value) {
      setBarber(value.barber);
      setService("");
      setKind("percentual");
      setPct("");
      setFixed("");
      setFrom(today);
      setNote("");
      setSample("50,00");
    }
  }
  const bp = bpFromInput(pct);
  const fixedC = parseMoney(fixed);
  const sampleC = parseMoney(sample) ?? 0;
  const ok = kind === "percentual" ? bp != null : fixedC != null && fixedC >= 0;
  const sim = ok ? simulate({ kind, percent_bp: bp, fixed_cents: fixedC }, sampleC) : null;
  const replaces = d.regras.find(
    (r) =>
      !r.revoked_at &&
      r.barber_id === barber &&
      (r.service_id ?? "") === service &&
      r.valid_from === from,
  );
  const save = useAction(
    () =>
      api.saveCommissionRule({
        barber,
        service: service || null,
        kind,
        percent_bp: bp,
        fixed_cents: fixedC,
        valid_from: from,
        note,
      }),
    "Regra salva.",
    KEYS,
  );
  const svcPrice = services.data?.find((s) => s.id === service)?.price_cents;
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto border-border bg-popover sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nova regra de remuneração</DialogTitle>
          <DialogDescription>Confira a simulação antes de salvar.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Profissional" htmlFor="r-barber">
              <select
                id="r-barber"
                className={selectCls}
                value={barber}
                onChange={(e) => setBarber(e.target.value)}
              >
                {(barbers.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Vale para" htmlFor="r-service">
              <select
                id="r-service"
                className={selectCls}
                value={service}
                onChange={(e) => {
                  setService(e.target.value);
                  const p = services.data?.find((s) => s.id === e.target.value)?.price_cents;
                  if (p != null) setSample(centsToInput(p));
                }}
              >
                <option value="">Todos os serviços</option>
                {(services.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    Só {s.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Segmented
            label="Modalidade"
            value={kind}
            onChange={setKind}
            options={[
              { value: "percentual", label: KIND_LABEL.percentual },
              { value: "fixo", label: KIND_LABEL.fixo },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {kind === "percentual" ? (
              <Field
                label="Percentual (%)"
                htmlFor="r-pct"
                error={pct && bp == null ? "Entre 0 e 100, até 2 casas." : null}
              >
                <input
                  id="r-pct"
                  inputMode="decimal"
                  className={smallInputCls}
                  value={pct}
                  onChange={(e) => setPct(e.target.value)}
                  placeholder="Ex.: 60"
                />
              </Field>
            ) : (
              <Field
                label="Valor por atendimento (R$)"
                htmlFor="r-fixed"
                error={fixed && fixedC == null ? "Valor inválido." : null}
              >
                <input
                  id="r-fixed"
                  inputMode="decimal"
                  className={smallInputCls}
                  value={fixed}
                  onChange={(e) => setFixed(e.target.value)}
                  placeholder="Ex.: 15,00"
                />
              </Field>
            )}
            <Field label="Vale a partir de" htmlFor="r-from">
              <input
                id="r-from"
                type="date"
                className={smallInputCls}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Observação (opcional)" htmlFor="r-note">
            <input
              id="r-note"
              className={smallInputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
            />
          </Field>

          <div className="rounded-lg border border-gold/30 bg-[var(--gold-soft)] p-3 text-sm">
            <p
              className="mb-2 text-xs uppercase text-muted-foreground"
              style={{ letterSpacing: "0.12em" }}
            >
              Simulação
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="r-sample" className="text-muted-foreground">
                Serviço de
              </label>
              <input
                id="r-sample"
                inputMode="decimal"
                className={`${smallInputCls} w-28`}
                value={sample}
                onChange={(e) => setSample(e.target.value)}
              />
              {svcPrice != null && (
                <span className="text-xs text-muted-foreground">(preço atual do serviço)</span>
              )}
            </div>
            {sim ? (
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div>
                  <dt className="text-xs text-muted-foreground">Base</dt>
                  <dd className="num">{money(sim.base)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Profissional</dt>
                  <dd className="num font-semibold text-gold">{money(sim.profissional)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Casa</dt>
                  <dd className={`num ${sim.casa < 0 ? "text-destructive" : ""}`}>
                    {money(sim.casa)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Preencha o valor da regra para simular.
              </p>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              {d.base_mode
                ? `A base real será o ${BASE_LABEL[d.base_mode].toLowerCase()} de cada atendimento.`
                : "A base de cálculo ainda não foi definida: a simulação usa o valor informado."}
              {kind === "percentual" &&
                bp != null &&
                ` ${pctFromBp(bp)}% com meio centavo arredondado para cima.`}
            </p>
          </div>
          {sim && sim.casa < 0 && (
            <p className="text-xs text-destructive">
              Atenção: neste exemplo o profissional recebe mais do que o valor do serviço.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {from <= today
              ? `Atendimentos desde ${fmtDay(from)} que ainda não foram aprovados passam a usar esta regra. Os já aprovados não mudam.`
              : `Começa a valer em ${fmtDay(from)}. Até lá, continua valendo a regra atual.`}
            {replaces && " Substitui a regra com a mesma vigência; a anterior fica no histórico."}
          </p>
          <Btn
            disabled={!ok || !barber || !from || save.isPending}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            {save.isPending && <Spinner />} Salvar regra
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- repasses e livro ---------------- */
function Repasses({
  d,
  today,
  from,
  to,
  tz,
}: {
  d: CommissionStatement;
  today: string;
  from: string;
  to: string;
  tz: string;
}) {
  const [payFor, setPayFor] = useState<string | null>(null);
  const [adjust, setAdjust] = useState(false);
  const [voiding, setVoiding] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [allEntries, setAllEntries] = useState(false);
  const entries = allEntries ? d.lancamentos : d.lancamentos.slice(0, 25);
  const voidAct = useAction(
    () => api.voidPayout(voiding!, reason),
    "Registro de repasse cancelado.",
    KEYS,
  );
  const name = (id: string) => d.profissionais.find((p) => p.id === id)?.nome ?? "—";
  return (
    <>
      <Card
        title="Saldos"
        action={
          <Btn variant="outline" onClick={() => setAdjust(true)}>
            <Plus /> Lançar ajuste
          </Btn>
        }
      >
        <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {d.profissionais.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
            >
              <span>
                {p.nome}
                <span
                  className={`num block text-base font-medium ${p.saldo_cents < 0 ? "text-destructive" : "text-gold"}`}
                >
                  {money(p.saldo_cents)}
                </span>
              </span>
              <Btn variant="outline" disabled={p.saldo_cents <= 0} onClick={() => setPayFor(p.id)}>
                <Banknote /> Repassar
              </Btn>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          Registrar um repasse aqui não transfere dinheiro: serve para controle. Faça a
          transferência pelo seu banco e registre com a data em que ela aconteceu.
        </p>
      </Card>

      <Card title="Repasses do mês" className="min-w-0">
        {d.repasses.length === 0 ? (
          <EmptyState title="Nenhum repasse registrado neste mês" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 font-medium">Data</th>
                  <th className="py-2 font-medium">Profissional</th>
                  <th className="py-2 font-medium">Referência</th>
                  <th className="py-2 font-medium">Forma</th>
                  <th className="py-2 text-right font-medium">Valor</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {d.repasses.map((p) => (
                  <tr key={p.id} className={p.voided_at ? "text-muted-foreground" : ""}>
                    <td className="num py-2">{fmtDay(p.paid_on)}</td>
                    <td className="py-2">{name(p.barber_id)}</td>
                    <td className="py-2">
                      {p.reference || "—"}
                      {(p.period_from || p.period_to) && (
                        <span className="block text-xs text-muted-foreground">
                          período {fmtDay(p.period_from)} a {fmtDay(p.period_to)}
                        </span>
                      )}
                      {p.voided_at && (
                        <span className="block text-xs text-destructive">
                          Cancelado: {p.void_reason}
                        </span>
                      )}
                    </td>
                    <td className="py-2">{p.method ? METHOD_LABEL[p.method] : "—"}</td>
                    <td className={`num py-2 text-right ${p.voided_at ? "line-through" : ""}`}>
                      {money(p.amount_cents)}
                    </td>
                    <td className="py-2 text-right">
                      {!p.voided_at && (
                        <Btn
                          variant="ghost"
                          onClick={() => {
                            setReason("");
                            setVoiding(p.id);
                          }}
                        >
                          <Undo2 /> Cancelar
                        </Btn>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Livro de remunerações do mês" className="min-w-0">
        {d.lancamentos.length === 0 ? (
          <EmptyState
            title="Nenhum lançamento neste mês"
            text="Aprovações, estornos e ajustes aparecem aqui."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 font-medium">Referência</th>
                  <th className="py-2 font-medium">Profissional</th>
                  <th className="py-2 font-medium">Lançamento</th>
                  <th className="py-2 text-right font-medium">Valor</th>
                  <th className="py-2 pl-6 font-medium">Repasse</th>
                  <th className="py-2 font-medium">Registrado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="num py-2">{fmtDay(e.dia)}</td>
                    <td className="py-2">{name(e.barber_id)}</td>
                    <td className="py-2">
                      {e.kind === "apuracao"
                        ? `${e.service_name} · ${e.rule_kind ? ruleText({ kind: e.rule_kind, percent_bp: e.percent_bp, fixed_cents: e.fixed_cents }) : ""} sobre ${money(e.base_cents)}`
                        : e.kind === "reversao"
                          ? `Estorno: ${e.reason}`
                          : `Ajuste: ${e.reason}`}
                    </td>
                    <td
                      className={`num py-2 text-right ${e.amount_cents < 0 ? "text-destructive" : ""}`}
                    >
                      {money(e.amount_cents)}
                    </td>
                    <td className="py-2 pl-6">
                      <PayState s={e.pay_state} />
                    </td>
                    <td className="py-2 text-xs text-muted-foreground">
                      {fmtDateTime(e.created_at, tz)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d.lancamentos.length > 25 && (
          <button
            className="mt-3 text-sm text-gold underline-offset-4 hover:underline"
            onClick={() => setAllEntries(!allEntries)}
            aria-expanded={allEntries}
          >
            {allEntries ? "Mostrar menos" : `Ver todos os ${d.lancamentos.length} lançamentos`}
          </button>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Os repasses cobrem os lançamentos mais antigos primeiro. Descontos (ajustes negativos)
          abatem antes dos repasses.
        </p>
      </Card>

      <PayoutDialog
        open={!!payFor}
        onClose={() => setPayFor(null)}
        d={d}
        barberId={payFor ?? ""}
        today={today}
        from={from}
        to={to}
      />
      <AdjustDialog open={adjust} onClose={() => setAdjust(false)} d={d} />
      <Confirm
        open={!!voiding}
        onOpenChange={(o) => !o && setVoiding(null)}
        title="Cancelar este registro de repasse?"
        text="O valor volta para o saldo do profissional. O registro continua no histórico como cancelado."
        confirmLabel="Cancelar repasse"
        destructive
        confirmDisabled={reason.trim().length < 3}
        onConfirm={() => voidAct.mutate(undefined)}
      >
        <Field label="Motivo (obrigatório)" htmlFor="po-void">
          <input
            id="po-void"
            className={smallInputCls}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
          />
        </Field>
      </Confirm>
    </>
  );
}

function PayoutDialog({
  open,
  onClose,
  d,
  barberId,
  today,
  from,
  to,
}: {
  open: boolean;
  onClose: () => void;
  d: CommissionStatement;
  barberId: string;
  today?: string;
  from?: string;
  to?: string;
}) {
  const settings = useSettings();
  const tday = today ?? todayKey(settings.data?.timezone ?? DEFAULT_TZ);
  const [barber, setBarber] = useState(barberId);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(tday);
  const [pFrom, setPFrom] = useState(from ?? d.periodo.de);
  const [pTo, setPTo] = useState(to ?? d.periodo.ate);
  const [method, setMethod] = useState<PayMethod | "">("pix");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [review, setReview] = useState(false);
  const [key, setKey] = useState("");
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      const p = d.profissionais.find((x) => x.id === barberId);
      setBarber(barberId);
      setAmount(p && p.saldo_cents > 0 ? centsToInput(p.saldo_cents) : "");
      setPaidOn(tday);
      setPFrom(from ?? d.periodo.de);
      setPTo(to ?? d.periodo.ate);
      setMethod("pix");
      setReference("");
      setNote("");
      setReview(false);
      setKey(newKey()); // uma chave por abertura: clique duplo não duplica
    }
  }
  const prof = d.profissionais.find((x) => x.id === barber);
  const saldo = prof?.saldo_cents ?? 0;
  const cents = parseMoney(amount);
  const err =
    cents == null || cents <= 0
      ? "Informe o valor."
      : cents > saldo
        ? `Maior que o saldo (${money(saldo)}).`
        : paidOn > tday
          ? "A data não pode ser futura."
          : pFrom && pTo && pFrom > pTo
            ? "Período de referência inválido."
            : null;
  const save = useAction(
    () =>
      api.createPayout({
        barber,
        cents: cents!,
        paid_on: paidOn,
        period_from: pFrom || null,
        period_to: pTo || null,
        reference,
        method: method || null,
        note,
        key,
      }),
    "Repasse registrado.",
    KEYS,
  );
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{review ? "Confirme o repasse" : "Registrar repasse"}</DialogTitle>
          <DialogDescription>
            Registro de controle. Não faz transferência bancária.
          </DialogDescription>
        </DialogHeader>
        {!review ? (
          <div className="grid gap-3">
            <Field label="Profissional" htmlFor="po-barber">
              <select
                id="po-barber"
                className={selectCls}
                value={barber}
                onChange={(e) => setBarber(e.target.value)}
              >
                {d.profissionais.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome} · saldo {money(p.saldo_cents)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Valor (R$)" htmlFor="po-amount" error={amount ? err : null}>
                <input
                  id="po-amount"
                  inputMode="decimal"
                  className={smallInputCls}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </Field>
              <Field label="Data do repasse" htmlFor="po-date">
                <input
                  id="po-date"
                  type="date"
                  max={tday}
                  className={smallInputCls}
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                />
              </Field>
              <Field label="Referente de" htmlFor="po-from">
                <input
                  id="po-from"
                  type="date"
                  className={smallInputCls}
                  value={pFrom}
                  onChange={(e) => setPFrom(e.target.value)}
                />
              </Field>
              <Field label="até" htmlFor="po-to">
                <input
                  id="po-to"
                  type="date"
                  className={smallInputCls}
                  value={pTo}
                  onChange={(e) => setPTo(e.target.value)}
                />
              </Field>
              <Field label="Forma" htmlFor="po-method">
                <select
                  id="po-method"
                  className={selectCls}
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PayMethod | "")}
                >
                  <option value="">Não informar</option>
                  {(Object.keys(METHOD_LABEL) as PayMethod[]).map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABEL[m]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Referência (opcional)" htmlFor="po-ref">
                <input
                  id="po-ref"
                  className={smallInputCls}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  maxLength={120}
                  placeholder="Ex.: quinzena 1"
                />
              </Field>
            </div>
            <Field label="Observação (opcional)" htmlFor="po-note">
              <input
                id="po-note"
                className={smallInputCls}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
              />
            </Field>
            <Btn disabled={!!err || !barber} onClick={() => setReview(true)}>
              Revisar
            </Btn>
          </div>
        ) : (
          <div className="grid gap-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-border p-4 text-sm">
              <dt className="text-muted-foreground">Profissional</dt>
              <dd>{prof?.nome}</dd>
              <dt className="text-muted-foreground">Valor</dt>
              <dd className="num font-semibold text-gold">{money(cents)}</dd>
              <dt className="text-muted-foreground">Data</dt>
              <dd className="num">{fmtDay(paidOn)}</dd>
              <dt className="text-muted-foreground">Saldo depois</dt>
              <dd className="num">{money(saldo - (cents ?? 0))}</dd>
            </dl>
            <p className="text-xs text-muted-foreground">
              Confirme só depois de fazer a transferência ou entregar o dinheiro. O registro pode
              ser cancelado depois, com motivo, mas não apagado.
            </p>
            <div className="flex gap-2">
              <Btn variant="outline" onClick={() => setReview(false)}>
                Voltar
              </Btn>
              <Btn
                className="flex-1"
                disabled={save.isPending}
                onClick={() => save.mutate(undefined, { onSuccess: onClose })}
              >
                {save.isPending && <Spinner />} Registrar repasse
              </Btn>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AdjustDialog({
  open,
  onClose,
  d,
}: {
  open: boolean;
  onClose: () => void;
  d: CommissionStatement;
}) {
  const [barber, setBarber] = useState("");
  const [sign, setSign] = useState<"credito" | "debito">("credito");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [key, setKey] = useState("");
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setBarber(d.profissionais[0]?.id ?? "");
      setSign("credito");
      setAmount("");
      setReason("");
      setKey(newKey());
    }
  }
  const cents = parseMoney(amount);
  const ok = !!barber && cents != null && cents > 0 && reason.trim().length >= 3;
  const save = useAction(
    () => api.adjustCommission(barber, sign === "credito" ? cents! : -cents!, reason, key),
    "Ajuste lançado.",
    KEYS,
  );
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Lançar ajuste</DialogTitle>
          <DialogDescription>
            Bônus, vale, desconto ou correção. Fica no livro com motivo e não pode ser apagado.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Profissional" htmlFor="aj-barber">
            <select
              id="aj-barber"
              className={selectCls}
              value={barber}
              onChange={(e) => setBarber(e.target.value)}
            >
              {d.profissionais.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </Field>
          <Segmented
            label="Tipo"
            value={sign}
            onChange={setSign}
            options={[
              { value: "credito", label: "A favor do profissional" },
              { value: "debito", label: "Desconto" },
            ]}
          />
          <Field label="Valor (R$)" htmlFor="aj-amount">
            <input
              id="aj-amount"
              inputMode="decimal"
              className={smallInputCls}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Motivo (obrigatório)" htmlFor="aj-reason">
            <input
              id="aj-reason"
              className={smallInputCls}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
            />
          </Field>
          <Btn
            disabled={!ok || save.isPending}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            {save.isPending && <Spinner />} Lançar{" "}
            {cents ? (sign === "credito" ? money(cents) : `− ${money(cents)}`) : ""}
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}
