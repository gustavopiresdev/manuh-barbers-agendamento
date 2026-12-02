import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Printer, TrendingDown, TrendingUp } from "lucide-react";
import * as api from "@/lib/sys/api";
import { useIsOwner } from "@/lib/sys/auth";
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, addDays, todayKey, zoned } from "@/lib/sys/time";
import { money } from "@/lib/sys/format";
import {
  METHOD_LABEL,
  type CommissionStatement,
  type Dashboard,
  type PayMethod,
  type Payment,
} from "@/lib/sys/types";
import { EmptyState, ErrorState, Skeleton } from "@/components/sys/ui";
import { Btn, Card, PageHeader } from "@/components/sys/admin/common";
import { Monogram } from "@/components/brand/monogram";

export const Route = createFileRoute("/admin/relatorio")({ component: Relatorio });

const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const lastDay = (ym: string) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};

function Relatorio() {
  const owner = useIsOwner();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const today = todayKey(tz);
  const [ym, setYm] = useState(today.slice(0, 7));
  const from = `${ym}-01`;
  const to = ym === today.slice(0, 7) ? today : lastDay(ym);
  const prevYm = shiftMonth(ym, -1);
  // mesmo número de dias no mês anterior, para comparar de forma justa
  const days = Number(to.slice(8, 10));
  const prevTo = `${prevYm}-${String(Math.min(days, Number(lastDay(prevYm).slice(8)))).padStart(2, "0")}`;

  const cur = useQuery({
    queryKey: ["dashboard", "rel", from, to],
    queryFn: () => api.dashboard(from, to, null),
    enabled: owner,
  });
  const prev = useQuery({
    queryKey: ["dashboard", "rel", `${prevYm}-01`, prevTo],
    queryFn: () => api.dashboard(`${prevYm}-01`, prevTo, null),
    enabled: owner,
  });
  // remuneração aprovada no mês vem do livro (banco), não de um cálculo na tela
  const comm = useQuery({
    queryKey: ["remuneracao", "rel", from, to],
    queryFn: () => api.commissionStatement(from, to, null),
    enabled: owner,
  });
  const pays = useQuery({
    queryKey: ["payments", "rel", from, to],
    queryFn: () => api.listPayments(zoned(from, "00:00", tz), zoned(addDays(to, 1), "00:00", tz)),
    enabled: owner,
  });

  if (!owner) return <EmptyState title="Área do proprietário" />;
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const title = `${MONTHS[m - 1]} de ${y}`;

  return (
    <div className="report min-w-0">
      <PageHeader
        eyebrow="Gestão"
        title="Relatório mensal"
        text={`Fechamento de ${title}${ym === today.slice(0, 7) ? " (até hoje)" : ""}, comparado ao mesmo período do mês anterior.`}
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <Btn
              variant="outline"
              aria-label="Mês anterior"
              onClick={() => setYm(shiftMonth(ym, -1))}
            >
              <ChevronLeft />
            </Btn>
            <span className="min-w-36 text-center text-sm capitalize">{title}</span>
            <Btn
              variant="outline"
              aria-label="Próximo mês"
              disabled={ym >= today.slice(0, 7)}
              onClick={() => setYm(shiftMonth(ym, 1))}
            >
              <ChevronRight />
            </Btn>
            <Btn onClick={() => window.print()}>
              <Printer /> Imprimir / PDF
            </Btn>
          </div>
        }
      />
      <div className="print-only mb-6 items-center gap-3">
        <Monogram className="h-10 w-10" />
        <div>
          <p className="font-display text-xl uppercase">{settings.data?.nome}</p>
          <p className="text-sm capitalize">Relatório de {title}</p>
        </div>
      </div>
      {cur.isLoading || prev.isLoading || pays.isLoading || comm.isLoading ? (
        <Skeleton className="h-96" />
      ) : cur.error ? (
        <ErrorState error={cur.error} onRetry={() => cur.refetch()} />
      ) : (
        <Body d={cur.data!} p={prev.data!} pays={pays.data ?? []} comm={comm.data ?? null} />
      )}
    </div>
  );
}

function Delta({ a, b, invert = false }: { a: number; b: number; invert?: boolean }) {
  if (!b) return <span className="text-xs text-muted-foreground">sem base anterior</span>;
  const pct = ((a - b) / b) * 100;
  const good = invert ? pct <= 0 : pct >= 0;
  const Icon = pct >= 0 ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs ${good ? "text-success" : "text-destructive"}`}
    >
      <Icon className="h-3.5 w-3.5" /> {pct >= 0 ? "+" : ""}
      {pct.toFixed(0)}% vs mês anterior
    </span>
  );
}

function Body({
  d,
  p,
  pays,
  comm,
}: {
  d: Dashboard;
  p: Dashboard;
  pays: Payment[];
  comm: CommissionStatement | null;
}) {
  const f = d.financeiro!;
  const pf = p.financeiro!;
  const valid = pays.filter((x) => !x.voided_at);
  const sum = (xs: Payment[]) => xs.reduce((m, x) => m + x.amount_cents, 0);
  const servicos = sum(valid.filter((x) => x.appointment_id));
  const clube = sum(valid.filter((x) => !x.appointment_id && x.note.startsWith("Clube")));
  const produtos = sum(valid.filter((x) => !x.appointment_id && x.note.startsWith("Produto")));
  const outros = Math.max(0, f.recebido_cents - servicos - clube - produtos);
  const concl = d.por_status.concluido ?? 0;
  const pConcl = p.por_status.concluido ?? 0;
  const ticket = concl ? servicos / concl : 0;
  const parts = [
    { k: "Serviços", v: servicos },
    { k: "Clube", v: clube },
    { k: "Produtos", v: produtos },
    { k: "Outros", v: outros },
  ].filter((x) => x.v > 0);
  const total = parts.reduce((m, x) => m + x.v, 0) || 1;
  const prof = comm?.profissionais ?? [];
  const rows = d.por_barbeiro.map((b) => {
    const c = prof.find((x) => x.id === b.id);
    return {
      ...b,
      aprovado: c?.aprovado_periodo_cents ?? 0,
      aprovar: c?.calculado_cents ?? 0,
      pago: c?.pago_periodo_cents ?? 0,
    };
  });
  const totalComm = prof.reduce((m, x) => m + x.aprovado_periodo_cents, 0);
  const totalAprovar = prof.reduce((m, x) => m + x.calculado_cents, 0);
  const result = f.recebido_cents - f.despesas_cents - totalComm;

  return (
    <div className="app-page grid min-w-0 gap-4">
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="kpi">
          <p className="kpi-label">Recebido</p>
          <p className="kpi-value text-gold num">{money(f.recebido_cents)}</p>
          <Delta a={f.recebido_cents} b={pf.recebido_cents} />
        </div>
        <div className="kpi">
          <p className="kpi-label">Despesas + remuneração</p>
          <p className="kpi-value num">{money(f.despesas_cents + totalComm)}</p>
          <p className="kpi-hint num">
            {money(f.despesas_cents)} despesas · {money(totalComm)} aprovada
          </p>
        </div>
        <div className="kpi">
          <p className="kpi-label">Resultado</p>
          <p className={`kpi-value num ${result >= 0 ? "text-success" : "text-destructive"}`}>
            {money(result)}
          </p>
          <p className="kpi-hint">Recebido − despesas − remuneração aprovada</p>
        </div>
        <div className="kpi">
          <p className="kpi-label">Ticket médio</p>
          <p className="kpi-value num">{money(Math.round(ticket))}</p>
          <p className="kpi-hint">Por atendimento concluído</p>
        </div>
        <div className="kpi">
          <p className="kpi-label">Atendimentos concluídos</p>
          <p className="kpi-value num">{concl}</p>
          <Delta a={concl} b={pConcl} />
        </div>
        <div className="kpi">
          <p className="kpi-label">Ocupação</p>
          <p className="kpi-value num">
            {d.ocupacao == null ? "—" : `${Math.round(d.ocupacao * 100)}%`}
          </p>
          <p className="kpi-hint">
            {Math.round(d.minutos_ocupados / 60)}h de {Math.round(d.minutos_disponiveis / 60)}h
          </p>
        </div>
        <div className="kpi">
          <p className="kpi-label">Clientes novos</p>
          <p className="kpi-value num">{d.clientes_novos}</p>
          <Delta a={d.clientes_novos} b={p.clientes_novos} />
        </div>
        <div className="kpi">
          <p className="kpi-label">Cancelamentos · faltas</p>
          <p className="kpi-value num">
            {d.cancelamentos} · {d.faltas}
          </p>
          <Delta a={d.cancelamentos + d.faltas} b={p.cancelamentos + p.faltas} invert />
        </div>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card title="De onde veio o dinheiro">
          <div className="mix-bar mb-4" aria-hidden>
            {parts.map((x, i) => (
              <span key={x.k} style={{ width: `${(x.v / total) * 100}%` }} className={`mix-${i}`} />
            ))}
          </div>
          <ul className="grid gap-2 text-sm">
            {parts.map((x, i) => (
              <li key={x.k} className="flex items-center gap-2">
                <span className={`mix-dot mix-${i}`} aria-hidden />
                <span className="flex-1">{x.k}</span>
                <span className="num text-muted-foreground">
                  {Math.round((x.v / total) * 100)}%
                </span>
                <span className="num w-28 text-right">{money(x.v)}</span>
              </li>
            ))}
          </ul>
          <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
            {Object.entries(f.por_metodo).map(([k, v]) => (
              <li key={k} className="flex justify-between">
                <span>{METHOD_LABEL[k as PayMethod]}</span>
                <span className="num">{money(v)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Serviços mais feitos">
          <ul className="grid gap-2 text-sm">
            {d.servicos_top.map((s) => {
              const max = d.servicos_top[0]?.n || 1;
              return (
                <li key={s.nome}>
                  <div className="flex justify-between">
                    <span>{s.nome}</span>
                    <span className="num text-muted-foreground">{s.n}</span>
                  </div>
                  <div className="stock-bar mt-1">
                    <span style={{ width: `${(s.n / max) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card
        className="min-w-0"
        title="Profissionais e remuneração"
        action={
          <Link
            to="/admin/remuneracao"
            className="no-print text-xs text-gold underline-offset-4 hover:underline"
          >
            Abrir Remuneração
          </Link>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="py-2 font-medium">Profissional</th>
                <th className="py-2 text-right font-medium">Atendimentos</th>
                <th className="py-2 text-right font-medium">Recebido de clientes</th>
                <th className="py-2 text-right font-medium">Remuneração aprovada</th>
                <th className="py-2 text-right font-medium">A aprovar</th>
                <th className="py-2 text-right font-medium">Repassado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((b) => (
                <tr key={b.id}>
                  <td className="py-2">{b.nome}</td>
                  <td className="num py-2 text-right">{b.atendimentos}</td>
                  <td className="num py-2 text-right">{money(b.recebido_cents)}</td>
                  <td className="num py-2 text-right text-gold">{money(b.aprovado)}</td>
                  <td className="num py-2 text-right text-muted-foreground">{money(b.aprovar)}</td>
                  <td className="num py-2 text-right">{money(b.pago)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border">
                <td className="py-2 font-medium" colSpan={3}>
                  Total aprovado no mês
                </td>
                <td className="num py-2 text-right font-medium text-gold">{money(totalComm)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Remuneração aprovada vem do livro de remunerações (com estornos e ajustes do mês).
          {totalAprovar > 0 &&
            ` ${money(totalAprovar)} ainda a aprovar não entram no resultado.`}{" "}
          Recebido de clientes é dinheiro do caixa; remuneração não é entrada de caixa.
        </p>
      </Card>
    </div>
  );
}
