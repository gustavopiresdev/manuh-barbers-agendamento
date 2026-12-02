import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Ban, CalendarDays, CheckCircle2, Circle, Plus, Wallet } from "lucide-react";
import * as api from "@/lib/sys/api";
import { useIsOwner, useMe } from "@/lib/sys/auth";
import {
  useBarberServices,
  useBarbers,
  useHours,
  useServices,
  useSettings,
} from "@/lib/sys/queries";
import { DEFAULT_TZ, addDays, fmtTime, todayKey, zoned } from "@/lib/sys/time";
import { money } from "@/lib/sys/format";
import type { Appointment, Dashboard } from "@/lib/sys/types";
import {
  AnimatedNumber,
  EmptyState,
  ErrorState,
  Skeleton,
  StatusChip,
  useReducedMotion,
} from "@/components/sys/ui";
import { Btn, Card, PageHeader, Segmented, selectCls } from "@/components/sys/admin/common";
import {
  AppointmentSheet,
  BlockDialog,
  NewAppointmentDialog,
  PaymentDialog,
} from "@/components/sys/admin/appointment";

export const Route = createFileRoute("/admin/")({ component: Painel });

type Period = "hoje" | "7d" | "30d" | "mes";
const GOLD = "#c6a15b";

function Painel() {
  const owner = useIsOwner();
  const me = useMe();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const today = todayKey(tz);
  const [period, setPeriod] = useState<Period>("7d");
  const [barber, setBarber] = useState("");
  const [open, setOpen] = useState<Appointment | null>(null);
  const [creating, setCreating] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [paying, setPaying] = useState(false);
  const barbers = useBarbers();

  const from =
    period === "hoje"
      ? today
      : period === "7d"
        ? addDays(today, -6)
        : period === "30d"
          ? addDays(today, -29)
          : today.slice(0, 8) + "01";
  const stats = useQuery({
    queryKey: ["dashboard", from, today, barber],
    queryFn: () => api.dashboard(from, today, barber || null),
  });
  const todays = useQuery({
    queryKey: ["appointments", zoned(today, "00:00", tz), zoned(addDays(today, 1), "00:00", tz)],
    queryFn: () =>
      api.listAppointments(zoned(today, "00:00", tz), zoned(addDays(today, 1), "00:00", tz)),
  });
  const upcoming = (todays.data ?? []).filter(
    (a) => ["pendente", "confirmado"].includes(a.status) && (!barber || a.barber_id === barber),
  );

  return (
    <div>
      <PageHeader
        eyebrow="Painel"
        title={`Olá${me.display_name ? `, ${me.display_name.split(" ")[0]}` : ""}`}
        text="Números calculados a partir dos registros reais da agenda e do caixa."
        actions={
          <>
            <Btn variant="outline" onClick={() => setBlocking(true)}>
              <Ban /> Bloquear horário
            </Btn>
            {owner && (
              <Btn variant="outline" onClick={() => setPaying(true)}>
                <Wallet /> Recebimento
              </Btn>
            )}
            <Btn onClick={() => setCreating(true)}>
              <Plus /> Agendar
            </Btn>
          </>
        }
      />

      {owner && <Setup />}
      {!owner && me.barber_id && <FirstSteps />}

      <div className="app-page mb-5 flex flex-wrap items-center gap-2">
        <Segmented
          label="Período"
          value={period}
          onChange={setPeriod}
          options={[
            { value: "hoje", label: "Hoje" },
            { value: "7d", label: "7 dias" },
            { value: "30d", label: "30 dias" },
            { value: "mes", label: "Mês" },
          ]}
        />
        {owner && (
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
        )}
      </div>

      {stats.error ? (
        <ErrorState error={stats.error} onRetry={() => stats.refetch()} />
      ) : !stats.data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <Stats d={stats.data} owner={owner} />
      )}

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          {stats.data && <Charts d={stats.data} owner={owner} />}
        </div>
        <Card
          title="Hoje"
          action={
            <Link to="/admin/agenda" className="text-xs text-gold hover:underline">
              Abrir agenda
            </Link>
          }
        >
          {todays.isLoading ? (
            <Skeleton className="h-40" />
          ) : upcoming.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-5 w-5" />}
              title="Nenhum atendimento pendente hoje"
            />
          ) : (
            <ul className="stagger grid grid-cols-[minmax(0,1fr)] gap-2">
              {upcoming.map((a) => (
                <li key={a.id}>
                  <button
                    onClick={() => setOpen(a)}
                    className={`appt-block st-${a.status} flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left`}
                  >
                    <span className="num text-lg font-semibold">{fmtTime(a.starts_at, tz)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.customer?.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {barbers.data?.find((b) => b.id === a.barber_id)?.name}
                      </span>
                    </span>
                    <StatusChip status={a.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <AppointmentSheet appt={open} onClose={() => setOpen(null)} />
      <NewAppointmentDialog open={creating} onOpenChange={setCreating} />
      <BlockDialog open={blocking} onOpenChange={setBlocking} />
      {owner && (
        <PaymentDialog open={paying} onOpenChange={setPaying} appointment={null} suggested={0} />
      )}
    </div>
  );
}

function Tile({
  label,
  children,
  sub,
}: {
  label: string;
  children: React.ReactNode;
  sub?: React.ReactNode;
}) {
  return (
    <div className="panel panel-hover min-w-0 p-4">
      <p className="text-xs uppercase text-muted-foreground" style={{ letterSpacing: "0.1em" }}>
        {label}
      </p>
      <p className="mt-2 truncate font-display text-2xl sm:text-3xl">{children}</p>
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Stats({ d, owner }: { d: Dashboard; owner: boolean }) {
  const ativos =
    (d.por_status.pendente ?? 0) + (d.por_status.confirmado ?? 0) + (d.por_status.concluido ?? 0);
  return (
    <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label="Atendimentos" sub={`${d.por_status.concluido ?? 0} concluídos`}>
        <AnimatedNumber value={ativos} />
      </Tile>
      <Tile
        label="Ocupação"
        sub={
          d.ocupacao == null
            ? "Sem expediente configurado"
            : `${Math.round(d.minutos_ocupados / 60)}h de ${Math.round(d.minutos_disponiveis / 60)}h`
        }
      >
        {d.ocupacao == null ? (
          "—"
        ) : (
          <AnimatedNumber value={d.ocupacao * 100} format={(n) => `${Math.round(n)}%`} />
        )}
      </Tile>
      <Tile label="Clientes" sub={`${d.clientes_novos} novos no período`}>
        <AnimatedNumber value={d.clientes_total} />
      </Tile>
      <Tile
        label="Cancelamentos · faltas"
        sub={
          d.agendamentos
            ? `${Math.round(((d.cancelamentos + d.faltas) / d.agendamentos) * 100)}% dos agendamentos`
            : "Sem agendamentos"
        }
      >
        <AnimatedNumber value={d.cancelamentos} /> <span className="text-muted-foreground">·</span>{" "}
        <AnimatedNumber value={d.faltas} />
      </Tile>
      {owner && d.financeiro && (
        <>
          <Tile label="Recebido" sub="Pagamentos registrados">
            <AnimatedNumber
              value={d.financeiro.recebido_cents}
              format={(n) => money(Math.round(n))}
            />
          </Tile>
          <Tile label="Pendente" sub="Concluídos sem pagamento">
            <AnimatedNumber
              value={d.financeiro.pendente_cents}
              format={(n) => money(Math.round(n))}
            />
          </Tile>
          <Tile label="Valor agendado" sub="Não é receita até ser pago">
            <AnimatedNumber
              value={d.financeiro.agendado_cents}
              format={(n) => money(Math.round(n))}
            />
          </Tile>
          <Tile
            label="Despesas"
            sub={`Saldo: ${money(d.financeiro.recebido_cents - d.financeiro.despesas_cents)}`}
          >
            <AnimatedNumber
              value={d.financeiro.despesas_cents}
              format={(n) => money(Math.round(n))}
            />
          </Tile>
        </>
      )}
    </div>
  );
}

const shortDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
function ChartTip({
  active,
  payload,
  label,
  fmt,
}: {
  active?: boolean;
  payload?: { value: number }[];
  label?: string;
  fmt: (n: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="text-muted-foreground">{label}</p>
      <p className="num mt-0.5 font-semibold">{fmt(payload[0]!.value)}</p>
    </div>
  );
}
/* Gráfico em onda: curva suave com preenchimento que "respira", luz correndo pela linha
   e pulso no último dia. Com "reduzir movimento", fica parado. */
function DayWave({
  data,
  k,
  fmt,
  title,
}: {
  data: Dashboard["serie"];
  k: "atendimentos" | "recebido_cents";
  fmt: (n: number) => string;
  title: string;
}) {
  const reduced = useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const rows = data.map((r) => ({ dia: shortDay(r.dia), v: (r[k] ?? 0) as number }));
  const total = rows.reduce((a, r) => a + r.v, 0);
  const last = rows.length - 1;
  const fillId = `wf-${uid}`;
  const strokeId = `ws-${uid}`;
  const glowId = `wg-${uid}`;
  return (
    <Card title={title} action={<span className="num text-sm">{fmt(total)}</span>}>
      {total === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Sem registros no período.</p>
      ) : (
        <div className="wave-chart h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 16, right: 10, left: -16, bottom: 0 }}>
              <defs>
                {/* preenchimento que respira */}
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={GOLD} stopOpacity={0.45}>
                    {!reduced && (
                      <animate
                        attributeName="stop-opacity"
                        values="0.32;0.55;0.32"
                        dur="4.5s"
                        repeatCount="indefinite"
                      />
                    )}
                  </stop>
                  <stop offset="65%" stopColor={GOLD} stopOpacity={0.08} />
                  <stop offset="100%" stopColor={GOLD} stopOpacity={0} />
                </linearGradient>
                {/* faixa de luz que corre pela linha */}
                <linearGradient id={strokeId} x1="0" y1="0" x2="1" y2="0" spreadMethod="pad">
                  <stop offset="0%" stopColor="#b38b47" />
                  <stop offset="42%" stopColor="#c6a15b" />
                  <stop offset="50%" stopColor="#fff6dd" />
                  <stop offset="58%" stopColor="#c6a15b" />
                  <stop offset="100%" stopColor="#b38b47" />
                  {!reduced && (
                    <animateTransform
                      attributeName="gradientTransform"
                      type="translate"
                      values="-1 0;1 0"
                      dur="3.6s"
                      repeatCount="indefinite"
                    />
                  )}
                </linearGradient>
                <filter id={glowId} x="-20%" y="-40%" width="140%" height="180%">
                  <feGaussianBlur stdDeviation="3" result="b" />
                  <feMerge>
                    <feMergeNode in="b" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="rgb(245 245 245 / 0.05)"
                strokeDasharray="2 6"
              />
              <XAxis
                dataKey="dia"
                tick={{ fill: "#a3a9b3", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={18}
              />
              <YAxis
                tick={{ fill: "#a3a9b3", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
                tickFormatter={(v) =>
                  k === "recebido_cents" ? String(Math.round(v / 100)) : String(v)
                }
              />
              <Tooltip
                cursor={{
                  stroke: "rgb(240 220 170 / 0.35)",
                  strokeWidth: 1,
                  strokeDasharray: "3 4",
                }}
                content={<ChartTip fmt={fmt} />}
              />
              <Area
                type="monotone"
                dataKey="v"
                stroke={`url(#${strokeId})`}
                strokeWidth={2.5}
                fill={`url(#${fillId})`}
                filter={`url(#${glowId})`}
                isAnimationActive={!reduced}
                animationDuration={1400}
                animationEasing="ease-out"
                activeDot={{ r: 5, fill: "#f0dcaa", stroke: "#0b0d10", strokeWidth: 2 }}
                dot={(p: { cx?: number; cy?: number; index?: number }) =>
                  p.index === last && p.cx != null && p.cy != null ? (
                    <g key="hoje">
                      <circle cx={p.cx} cy={p.cy} r={4} fill="#f0dcaa" />
                      {!reduced && (
                        <circle
                          cx={p.cx}
                          cy={p.cy}
                          r={4}
                          fill="none"
                          stroke={GOLD}
                          strokeWidth={1.5}
                        >
                          <animate
                            attributeName="r"
                            values="4;16"
                            dur="2s"
                            repeatCount="indefinite"
                          />
                          <animate
                            attributeName="opacity"
                            values="0.9;0"
                            dur="2s"
                            repeatCount="indefinite"
                          />
                        </circle>
                      )}
                    </g>
                  ) : (
                    <g key={`d${p.index}`} />
                  )
                }
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

function Charts({ d, owner }: { d: Dashboard; owner: boolean }) {
  const max = Math.max(1, ...d.servicos_top.map((s) => s.n));
  return (
    <>
      <div className={`grid min-w-0 gap-4 ${owner && d.serie.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {d.serie.length > 1 && (
          <DayWave
            data={d.serie}
            k="atendimentos"
            fmt={(n) => `${n} atend.`}
            title="Atendimentos por dia"
          />
        )}
        {owner && d.serie.length > 1 && (
          <DayWave
            data={d.serie}
            k="recebido_cents"
            fmt={(n) => money(n)}
            title="Recebido por dia"
          />
        )}
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card title="Serviços mais procurados">
          {d.servicos_top.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Sem atendimentos no período.
            </p>
          ) : (
            <ul className="grid gap-3">
              {d.servicos_top.map((s) => (
                <li key={s.nome} className="text-sm">
                  <div className="mb-1 flex justify-between gap-2">
                    <span className="truncate">{s.nome}</span>
                    <span className="num text-muted-foreground">{s.n}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-gold transition-[width] duration-700"
                      style={{ width: `${(s.n / max) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Por profissional">
          {d.por_barbeiro.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nenhum profissional.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="pb-2 font-normal">Profissional</th>
                  <th className="pb-2 text-right font-normal">Atend.</th>
                  {owner && <th className="pb-2 text-right font-normal">Recebido</th>}
                </tr>
              </thead>
              <tbody>
                {d.por_barbeiro.map((b) => (
                  <tr key={b.id} className="border-t border-border">
                    <td className="py-2">{b.nome}</td>
                    <td className="num py-2 text-right">{b.atendimentos}</td>
                    {owner && <td className="num py-2 text-right">{money(b.recebido_cents)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}

/* Lista do que falta para a agenda online funcionar. Some quando tudo estiver pronto. */
function Setup() {
  const hours = useHours(),
    services = useServices(),
    barbers = useBarbers(),
    links = useBarberServices(),
    settings = useSettings();
  if (!hours.data || !services.data || !barbers.data || !links.data || !settings.data) return null;
  const items = [
    {
      ok: hours.data.some((h) => !h.closed),
      label: "Definir o horário de funcionamento",
      to: "/admin/configuracoes" as const,
    },
    {
      ok: services.data.some((s) => s.active),
      label: "Informar preço e duração e ativar os serviços",
      to: "/admin/equipe" as const,
    },
    {
      ok: barbers.data.some((b) => b.active),
      label: "Cadastrar os profissionais",
      to: "/admin/equipe" as const,
    },
    {
      ok: links.data.length > 0,
      label: "Indicar quais serviços cada profissional faz",
      to: "/admin/equipe" as const,
    },
  ];
  if (items.every((i) => i.ok)) return null;
  return (
    <Card title="Para abrir a agenda online" className="app-page mb-6 border-gold/30">
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map((i) => (
          <li key={i.label}>
            <Link to={i.to} className="flex items-center gap-2 text-sm hover:text-gold">
              {i.ok ? (
                <CheckCircle2 className="h-4 w-4 text-success" />
              ) : (
                <Circle className="h-4 w-4 text-muted-foreground" />
              )}
              <span className={i.ok ? "text-muted-foreground line-through" : ""}>{i.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* Colaborador: lembrete dos primeiros passos enquanto a configuração não estiver completa (dados salvos). */
function FirstSteps() {
  const q = useQuery({ queryKey: ["meu-perfil"], queryFn: api.myProfile });
  if (!q.data) return null;
  const done = q.data.checklist.filter((c) => c.feito).length;
  const total = q.data.checklist.length;
  if (done === total) return null;
  return (
    <Link
      to="/admin/perfil"
      className="app-page mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold/40 bg-[var(--gold-soft)] px-4 py-3 text-sm"
    >
      <span>
        <strong>
          Primeiros passos: {done} de {total}.
        </strong>{" "}
        Confira seu perfil, horários e serviços para receber reservas pelo site.
      </span>
      <span className="text-gold">Continuar</span>
    </Link>
  );
}
