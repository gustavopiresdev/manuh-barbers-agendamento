import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Info, Wallet } from "lucide-react";
import * as api from "@/lib/sys/api";
import { useMe } from "@/lib/sys/auth";
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, fmtDateTime, todayKey } from "@/lib/sys/time";
import { money } from "@/lib/sys/format";
import { BASE_LABEL, ruleText } from "@/lib/sys/remuneracao";
import { METHOD_LABEL, STATUS_LABEL } from "@/lib/sys/types";
import { EmptyState, ErrorState, Skeleton } from "@/components/sys/ui";
import { Card, PageHeader } from "@/components/sys/admin/common";
import {
  Kpi,
  MonthNav,
  PayState,
  StateChip,
  fmtDay,
  lastDay,
  monthTitle,
} from "@/components/sys/admin/remuneracao-ui";

export const Route = createFileRoute("/admin/ganhos")({ component: Ganhos });

/* Área do barbeiro: o banco devolve só os dados dele, seja qual for o pedido do navegador. */
function Ganhos() {
  const me = useMe();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const today = todayKey(tz);
  const [ym, setYm] = useState(today.slice(0, 7));
  const [allDone, setAllDone] = useState(false);
  const [allEntries, setAllEntries] = useState(false);
  const from = `${ym}-01`;
  const to = lastDay(ym);
  const st = useQuery({
    queryKey: ["remuneracao", "meu", from, to, me.barber_id],
    queryFn: () => api.commissionStatement(from, to, me.barber_id),
    enabled: !!me.barber_id,
  });

  if (!me.barber_id)
    return (
      <EmptyState
        icon={<Wallet className="h-5 w-5" />}
        title="Acesso sem profissional vinculado"
        text="Esta área mostra os ganhos de um profissional. Peça ao proprietário para vincular o seu acesso."
      />
    );

  const d = st.data;
  const p = d?.profissionais[0];
  const lines = (d?.linhas ?? []).filter((l) => l.state !== "nao_elegivel" || l.entry_id);
  const rules = (d?.regras ?? []).filter((r) => !r.revoked_at);
  const upcoming = lines
    .filter((l) => l.state === "estimado")
    .sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1));
  const done = lines.filter((l) => l.state !== "estimado");

  return (
    <div className="min-w-0">
      <PageHeader
        eyebrow="Minha área"
        title="Meus ganhos"
        text={`Atendimentos, remuneração e repasses de ${monthTitle(ym)}.`}
        actions={<MonthNav ym={ym} onChange={setYm} />}
      />
      {st.isLoading ? (
        <div className="grid gap-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-72" />
        </div>
      ) : st.error ? (
        <ErrorState error={st.error} onRetry={() => st.refetch()} />
      ) : !d || !p ? (
        <EmptyState title="Sem dados no período" />
      ) : (
        <div className="app-page grid min-w-0 gap-4">
          <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-6">
            <Kpi label="Concluídos" value={p.concluidos} hint="Atendimentos do mês" />
            <Kpi
              label="Valor dos serviços"
              value={money(p.servicos_cents)}
              hint="Preço dos concluídos"
              tone="muted"
            />
            <Kpi
              label="A aprovar"
              value={money(p.calculado_cents)}
              hint="Provisório: o dono ainda confere"
            />
            <Kpi
              label="Aprovado no mês"
              value={money(p.aprovado_periodo_cents)}
              hint="Já confirmado pelo dono"
              tone="gold"
            />
            <Kpi
              label="Recebido no mês"
              value={money(p.pago_periodo_cents)}
              hint="Repasses registrados no mês"
            />
            <Kpi
              label="Saldo a receber"
              value={money(p.saldo_cents)}
              hint="Todo o aprovado − tudo o que já recebeu"
              tone={p.saldo_cents < 0 ? "warn" : "gold"}
            />
          </div>

          {!d.base_mode && (
            <p className="flex gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />O proprietário ainda está
              definindo a base de cálculo. Por enquanto os valores são só estimativas.
            </p>
          )}

          <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <Card title="Atendimentos realizados" className="min-w-0">
              {done.length === 0 ? (
                <EmptyState title="Nenhum atendimento realizado neste mês" />
              ) : (
                <ul className="divide-y divide-border">
                  {(allDone ? done : done.slice(0, 12)).map((l) => (
                    <li
                      key={l.appointment_id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">{l.service_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {fmtDateTime(l.starts_at, tz)} · {l.customer_name.split(" ")[0]} ·{" "}
                          {STATUS_LABEL[l.status]}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="num font-medium">
                          {l.amount_cents == null ? (
                            <span className="text-amber-300">a definir</span>
                          ) : (
                            money(l.amount_cents)
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          serviço {money(l.price_cents)}
                          {l.rule_kind &&
                            ` · ${ruleText({ kind: l.rule_kind, percent_bp: l.percent_bp, fixed_cents: l.fixed_cents })}`}
                        </p>
                        <StateChip state={l.state} divergente={l.divergente} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {done.length > 12 && (
                <button
                  className="mt-3 text-sm text-gold underline-offset-4 hover:underline"
                  onClick={() => setAllDone(!allDone)}
                  aria-expanded={allDone}
                >
                  {allDone ? "Mostrar menos" : `Ver todos os ${done.length} atendimentos`}
                </button>
              )}
            </Card>

            <div className="grid content-start gap-4">
              <Card title="Minha regra">
                {rules.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma regra definida pelo proprietário ainda.
                  </p>
                ) : (
                  <ul className="grid gap-2 text-sm">
                    {rules.map((r) => (
                      <li key={r.id}>
                        <strong>{ruleText(r)}</strong>
                        <span className="block text-xs text-muted-foreground">
                          {r.service_name ?? "Todos os serviços"} ·{" "}
                          {r.valid_from > today ? "a partir de" : "desde"} {fmtDay(r.valid_from)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {d.base_mode && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    Base: {BASE_LABEL[d.base_mode].toLowerCase()}.
                  </p>
                )}
              </Card>

              <Card title="Próximos atendimentos">
                {upcoming.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nada agendado para o resto do mês.
                  </p>
                ) : (
                  <ul className="grid gap-2 text-sm">
                    {upcoming.slice(0, 8).map((l) => (
                      <li key={l.appointment_id} className="flex justify-between gap-2">
                        <span className="min-w-0 truncate">
                          {fmtDateTime(l.starts_at, tz)} · {l.service_name}
                        </span>
                        <span className="num text-muted-foreground">
                          {l.amount_cents == null ? "—" : `≈ ${money(l.amount_cents)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs text-muted-foreground">
                  Valores com ≈ são estimativas pelo preço do serviço.
                </p>
              </Card>

              <Card title="Repasses recebidos">
                {d.repasses.filter((r) => !r.voided_at).length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Nenhum repasse registrado neste mês.
                  </p>
                ) : (
                  <ul className="grid gap-2 text-sm">
                    {d.repasses
                      .filter((r) => !r.voided_at)
                      .map((r) => (
                        <li key={r.id} className="flex justify-between gap-2">
                          <span>
                            {fmtDay(r.paid_on)}
                            <span className="block text-xs text-muted-foreground">
                              {[r.method ? METHOD_LABEL[r.method] : "", r.reference]
                                .filter(Boolean)
                                .join(" · ") || "—"}
                            </span>
                          </span>
                          <span className="num">{money(r.amount_cents)}</span>
                        </li>
                      ))}
                  </ul>
                )}
              </Card>
            </div>
          </div>

          {d.lancamentos.length > 0 && (
            <Card title="Lançamentos aprovados no mês" className="min-w-0">
              <ul className="divide-y divide-border text-sm">
                {(allEntries ? d.lancamentos : d.lancamentos.slice(0, 10)).map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {fmtDay(e.dia)} ·{" "}
                      {e.kind === "apuracao"
                        ? e.service_name
                        : e.kind === "reversao"
                          ? `Estorno: ${e.reason}`
                          : `Ajuste: ${e.reason}`}
                    </span>
                    <span className="flex items-center gap-3">
                      <PayState s={e.pay_state} />
                      <span className={`num ${e.amount_cents < 0 ? "text-destructive" : ""}`}>
                        {money(e.amount_cents)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {d.lancamentos.length > 10 && (
                <button
                  className="mt-3 text-sm text-gold underline-offset-4 hover:underline"
                  onClick={() => setAllEntries(!allEntries)}
                  aria-expanded={allEntries}
                >
                  {allEntries
                    ? "Mostrar menos"
                    : `Ver todos os ${d.lancamentos.length} lançamentos`}
                </button>
              )}
            </Card>
          )}

          <p className="text-xs text-muted-foreground">
            "A aprovar" e as estimativas podem mudar até o proprietário aprovar. Depois de aprovado,
            o valor não muda; correções aparecem como estorno ou ajuste, sempre com motivo.
          </p>
        </div>
      )}
    </div>
  );
}
