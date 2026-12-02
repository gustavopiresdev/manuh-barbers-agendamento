import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Ban, ChevronLeft, ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import * as api from "@/lib/sys/api";
import { useIsOwner, useMe } from "@/lib/sys/auth";
import { useBarbers, useHours, useServices, useSettings } from "@/lib/sys/queries";
import {
  DEFAULT_TZ,
  addDays,
  dayKey,
  fmtDayLong,
  fmtDayShort,
  fmtTime,
  minutesOfDay,
  monthMatrix,
  todayKey,
  weekdayOf,
  zoned,
} from "@/lib/sys/time";
import { formatPhone } from "@/lib/sys/format";
import {
  BLOCK_LABEL,
  STATUS_LABEL,
  type Appointment,
  type Status,
  type TimeBlock,
} from "@/lib/sys/types";
import { EmptyState, ErrorState, Skeleton, StatusChip } from "@/components/sys/ui";
import {
  Btn,
  PageHeader,
  Segmented,
  selectCls,
  smallInputCls,
  useAction,
} from "@/components/sys/admin/common";
import {
  AppointmentSheet,
  BlockDialog,
  NewAppointmentDialog,
} from "@/components/sys/admin/appointment";
import { cn } from "@/lib/utils";

type View = "dia" | "semana" | "mes";
type Search = { view?: View; d?: string };
export const Route = createFileRoute("/admin/agenda")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(s["view"] === "dia" || s["view"] === "semana" || s["view"] === "mes"
      ? { view: s["view"] as View }
      : {}),
    ...(typeof s["d"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s["d"]) ? { d: s["d"] } : {}),
  }),
  component: Agenda,
});

const PX_PER_MIN = 1.3;

function Agenda() {
  const me = useMe();
  const owner = useIsOwner();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const search = Route.useSearch();
  const nav = Route.useNavigate();
  const view: View = search.view ?? "dia";
  const day = search.d ?? todayKey(tz);
  const setDay = (d: string, v: View = view) => nav({ search: { view: v, d }, replace: true });

  const [barber, setBarber] = useState<string>(me.role === "barbeiro" ? (me.barber_id ?? "") : "");
  const [service, setService] = useState("");
  const [status, setStatus] = useState<"" | Status>("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Appointment | null>(null);
  const [creating, setCreating] = useState<null | { day?: string; time?: string; barber?: string }>(
    null,
  );
  const [blocking, setBlocking] = useState(false);

  const barbers = useBarbers();
  const services = useServices();
  const hours = useHours();

  const range = useMemo(() => {
    if (view === "dia") return [day, addDays(day, 1)] as const;
    if (view === "semana") {
      const s = addDays(day, -((weekdayOf(day) + 6) % 7));
      return [s, addDays(s, 7)] as const;
    }
    const m = monthMatrix(day.slice(0, 7));
    return [m[0]!, addDays(m[41]!, 1)] as const;
  }, [view, day]);
  const from = zoned(range[0], "00:00", tz),
    to = zoned(range[1], "00:00", tz);
  const appts = useQuery({
    queryKey: ["appointments", from, to],
    queryFn: () => api.listAppointments(from, to),
  });
  const blocks = useQuery({
    queryKey: ["blocks", from, to],
    queryFn: () => api.listBlocks(from, to),
  });

  // mantém o painel lateral sincronizado após qualquer alteração
  useEffect(() => {
    if (open && appts.data) {
      const fresh = appts.data.find((a) => a.id === open.id);
      setOpen(fresh ?? null);
    }
  }, [appts.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase(),
      digits = q.replace(/\D/g, "");
    return (appts.data ?? []).filter(
      (a) =>
        (!barber || a.barber_id === barber) &&
        (!service || a.service_id === service) &&
        (!status || a.status === status) &&
        (!t ||
          a.customer?.name.toLowerCase().includes(t) ||
          (digits.length >= 3 && a.customer?.phone?.includes(digits))),
    );
  }, [appts.data, barber, service, status, q]);

  const visibleBarbers = (barbers.data ?? []).filter(
    (b) => (b.active || filtered.some((a) => a.barber_id === b.id)) && (!barber || b.id === barber),
  );
  const step = view === "dia" ? 1 : view === "semana" ? 7 : 0;
  const move = (dir: number) => setDay(step ? addDays(day, dir * step) : shiftMonth(day, dir));
  const title =
    view === "dia"
      ? fmtDayLong(day)
      : view === "semana"
        ? `${fmtDayShort(range[0])} – ${fmtDayShort(addDays(range[1], -1))}`
        : new Intl.DateTimeFormat("pt-BR", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          }).format(new Date(day.slice(0, 7) + "-15T12:00:00Z"));

  return (
    <div>
      <PageHeader
        eyebrow="Agenda"
        title={title}
        actions={
          <>
            <Btn variant="outline" onClick={() => setBlocking(true)}>
              <Ban /> Bloquear
            </Btn>
            <Btn onClick={() => setCreating({ day })}>
              <Plus /> Agendar
            </Btn>
          </>
        }
      />

      <div className="app-page mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Btn
            variant="outline"
            className="w-10 px-0"
            aria-label="Anterior"
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </Btn>
          <Btn variant="outline" onClick={() => setDay(todayKey(tz))}>
            Hoje
          </Btn>
          <Btn variant="outline" className="w-10 px-0" aria-label="Próximo" onClick={() => move(1)}>
            <ChevronRight />
          </Btn>
        </div>
        <Segmented
          label="Visualização"
          value={view}
          onChange={(v) => setDay(day, v)}
          options={[
            { value: "dia", label: "Dia" },
            { value: "semana", label: "Semana" },
            { value: "mes", label: "Mês" },
          ]}
        />
        <input
          type="date"
          className={cn(selectCls, "w-[150px]")}
          value={day}
          onChange={(e) => e.target.value && setDay(e.target.value)}
          aria-label="Ir para data"
        />
      </div>
      <div className="app-page mb-5 grid grid-cols-2 gap-2 md:flex md:flex-wrap">
        {owner && (
          <select
            className={selectCls}
            value={barber}
            onChange={(e) => setBarber(e.target.value)}
            aria-label="Filtrar profissional"
          >
            <option value="">Todos os profissionais</option>
            {(barbers.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        <select
          className={selectCls}
          value={service}
          onChange={(e) => setService(e.target.value)}
          aria-label="Filtrar serviço"
        >
          <option value="">Todos os serviços</option>
          {(services.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          className={selectCls}
          value={status}
          onChange={(e) => setStatus(e.target.value as Status | "")}
          aria-label="Filtrar status"
        >
          <option value="">Todos os status</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <div className="relative col-span-2 md:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className={cn(smallInputCls, "pl-9")}
            placeholder="Buscar cliente ou telefone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      {appts.error ? (
        <ErrorState error={appts.error} onRetry={() => appts.refetch()} />
      ) : appts.isLoading || barbers.isLoading ? (
        <Skeleton className="h-[480px]" />
      ) : view === "dia" ? (
        <DayGrid
          day={day}
          tz={tz}
          appts={filtered}
          blocks={blocks.data ?? []}
          barbers={visibleBarbers}
          hours={hours.data ?? []}
          onOpen={setOpen}
          onCreate={(c) => setCreating(c)}
        />
      ) : view === "semana" ? (
        <WeekList
          start={range[0]}
          tz={tz}
          appts={filtered}
          blocks={blocks.data ?? []}
          onOpen={setOpen}
          onDay={(d) => setDay(d, "dia")}
        />
      ) : (
        <MonthGrid
          month={day.slice(0, 7)}
          tz={tz}
          appts={filtered}
          blocks={blocks.data ?? []}
          onDay={(d) => setDay(d, "dia")}
        />
      )}

      {view === "dia" && (
        <BlocksOfDay
          blocks={(blocks.data ?? []).filter(
            (b) => !barber || !b.barber_id || b.barber_id === barber,
          )}
          tz={tz}
          barbers={barbers.data ?? []}
        />
      )}

      <AppointmentSheet appt={open} onClose={() => setOpen(null)} />
      <NewAppointmentDialog
        open={!!creating}
        onOpenChange={(o) => !o && setCreating(null)}
        preset={creating ?? undefined}
      />
      <BlockDialog
        open={blocking}
        onOpenChange={setBlocking}
        preset={{ day, ...(barber ? { barber } : {}) }}
      />
    </div>
  );
}

const shiftMonth = (day: string, dir: number) => {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + dir, 1));
  return d.toISOString().slice(0, 10);
};

function DayGrid({
  day,
  tz,
  appts,
  blocks,
  barbers,
  hours,
  onOpen,
  onCreate,
}: {
  day: string;
  tz: string;
  appts: Appointment[];
  blocks: TimeBlock[];
  barbers: { id: string; name: string }[];
  hours: { weekday: number; closed: boolean; opens: string | null; closes: string | null }[];
  onOpen: (a: Appointment) => void;
  onCreate: (c: { day: string; time: string; barber: string }) => void;
}) {
  const h = hours.find((x) => x.weekday === weekdayOf(day));
  const toMin = (t: string | null | undefined, fb: number) =>
    t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : fb;
  const dayAppts = appts.filter((a) => dayKey(a.starts_at, tz) === day);
  let start = h && !h.closed ? toMin(h.opens, 480) : 480,
    end = h && !h.closed ? toMin(h.closes, 1200) : 1200;
  for (const a of dayAppts) {
    start = Math.min(start, minutesOfDay(a.starts_at, tz));
    end = Math.max(end, minutesOfDay(a.ends_at, tz) || 1440);
  }
  start = Math.floor(start / 60) * 60;
  end = Math.ceil(end / 60) * 60;
  const height = (end - start) * PX_PER_MIN;
  const now = new Date(),
    isToday = dayKey(now, tz) === day,
    nowMin = minutesOfDay(now.toISOString(), tz);
  const pos = (iso: string) => (minutesOfDay(iso, tz) - start) * PX_PER_MIN;

  if (!barbers.length)
    return (
      <EmptyState
        title="Nenhum profissional cadastrado"
        text="Cadastre os profissionais em Serviços e equipe para montar a agenda."
      />
    );
  return (
    <div className="panel app-page overflow-x-auto">
      {h?.closed && (
        <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">
          Barbearia fechada neste dia pelo horário de funcionamento.
        </p>
      )}
      <div
        className="grid min-w-full"
        style={{ gridTemplateColumns: `56px repeat(${barbers.length}, minmax(200px, 1fr))` }}
      >
        <div className="sticky left-0 z-10 border-b border-border bg-card" />
        {barbers.map((b) => (
          <div key={b.id} className="border-b border-l border-border px-3 py-3 text-sm font-medium">
            {b.name}
          </div>
        ))}
        <div className="sticky left-0 z-10 bg-card" style={{ height }}>
          {Array.from({ length: (end - start) / 60 + 1 }, (_, i) => (
            <span
              key={i}
              className="absolute -translate-y-1/2 pl-2 text-[11px] text-muted-foreground num"
              style={{ top: i * 60 * PX_PER_MIN }}
            >
              {String((start / 60 + i) % 24).padStart(2, "0")}:00
            </span>
          ))}
        </div>
        {barbers.map((b) => (
          <div
            key={b.id}
            className="relative border-l border-border"
            style={{
              height,
              backgroundImage: `repeating-linear-gradient(to bottom, rgb(245 245 245 / 0.06) 0 1px, transparent 1px ${60 * PX_PER_MIN}px)`,
            }}
            onDoubleClick={(e) => {
              const y = e.clientY - (e.currentTarget as HTMLDivElement).getBoundingClientRect().top;
              const m = Math.round((start + y / PX_PER_MIN) / 15) * 15;
              onCreate({
                day,
                barber: b.id,
                time: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`,
              });
            }}
          >
            {blocks
              .filter((x) => !x.barber_id || x.barber_id === b.id)
              .map((x) => {
                const top = Math.max(0, dayKey(x.starts_at, tz) < day ? 0 : pos(x.starts_at));
                const bottom =
                  dayKey(x.ends_at, tz) > day ? height : Math.min(height, pos(x.ends_at));
                if (bottom <= 0 || top >= height) return null;
                return (
                  <div
                    key={x.id}
                    className="absolute inset-x-1 rounded border border-dashed border-border px-2 py-1 text-[11px] text-muted-foreground"
                    style={{
                      top,
                      height: Math.max(bottom - top, 14),
                      background:
                        "repeating-linear-gradient(135deg, rgb(245 245 245 / 0.04) 0 6px, transparent 6px 12px)",
                    }}
                  >
                    {BLOCK_LABEL[x.kind]}
                    {x.note && ` · ${x.note}`}
                  </div>
                );
              })}
            {dayAppts
              .filter((a) => a.barber_id === b.id)
              .map((a) => (
                <button
                  key={a.id}
                  onClick={() => onOpen(a)}
                  className={cn(
                    "appt-block absolute inset-x-1 overflow-hidden rounded px-2 py-1 text-left",
                    `st-${a.status}`,
                  )}
                  style={{
                    top: pos(a.starts_at),
                    height: Math.max(a.duration_min * PX_PER_MIN - 2, 22),
                  }}
                  aria-label={`${a.customer?.name}, ${fmtTime(a.starts_at, tz)}, ${STATUS_LABEL[a.status]}`}
                >
                  <p className="truncate text-xs font-semibold">
                    {fmtTime(a.starts_at, tz)} · {a.customer?.name}
                  </p>
                  {a.duration_min >= 30 && (
                    <p className="truncate text-[11px] text-muted-foreground">
                      {STATUS_LABEL[a.status]}
                      {a.source === "site" ? " · site" : ""}
                    </p>
                  )}
                </button>
              ))}
            {isToday && nowMin >= start && nowMin <= end && (
              <div
                className="pointer-events-none absolute inset-x-0 z-10 h-px bg-gold"
                style={{ top: (nowMin - start) * PX_PER_MIN }}
              >
                <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-gold" />
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
        Dica: toque duas vezes num espaço vazio para agendar naquele horário.
      </p>
    </div>
  );
}

function WeekList({
  start,
  tz,
  appts,
  blocks,
  onOpen,
  onDay,
}: {
  start: string;
  tz: string;
  appts: Appointment[];
  blocks: TimeBlock[];
  onOpen: (a: Appointment) => void;
  onDay: (d: string) => void;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const today = todayKey(tz);
  return (
    <div className="stagger grid gap-3 md:grid-cols-7">
      {days.map((d) => {
        const list = appts.filter((a) => dayKey(a.starts_at, tz) === d);
        const blocked = blocks.some(
          (b) => dayKey(b.starts_at, tz) <= d && dayKey(b.ends_at, tz) >= d,
        );
        return (
          <section key={d} className={cn("panel p-3 md:min-h-32", d === today && "border-gold/50")}>
            <button
              onClick={() => onDay(d)}
              className="mb-2 flex w-full items-baseline justify-between text-left"
            >
              <span className="text-sm font-medium first-letter:uppercase">{fmtDayShort(d)}</span>
              <span className="text-xs text-muted-foreground num">
                {list.filter((a) => a.status !== "cancelado").length}
              </span>
            </button>
            {blocked && <p className="mb-2 text-[11px] text-muted-foreground">Há bloqueios</p>}
            <ul className="grid gap-1.5">
              {list.map((a) => (
                <li key={a.id}>
                  <button
                    onClick={() => onOpen(a)}
                    className={cn(
                      "appt-block w-full rounded px-2 py-1.5 text-left",
                      `st-${a.status}`,
                    )}
                  >
                    <p className="text-xs font-semibold num">{fmtTime(a.starts_at, tz)}</p>
                    <p className="truncate text-xs">{a.customer?.name}</p>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function MonthGrid({
  month,
  tz,
  appts,
  blocks,
  onDay,
}: {
  month: string;
  tz: string;
  appts: Appointment[];
  blocks: TimeBlock[];
  onDay: (d: string) => void;
}) {
  const cells = monthMatrix(month);
  const today = todayKey(tz);
  const byDay = new Map<string, Appointment[]>();
  for (const a of appts) {
    const k = dayKey(a.starts_at, tz);
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }
  return (
    <div className="panel app-page overflow-hidden">
      <div className="grid grid-cols-7 border-b border-border text-center text-[11px] uppercase text-muted-foreground">
        {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((w) => (
          <div key={w} className="py-2">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((d) => {
          const list = (byDay.get(d) ?? []).filter((a) => a.status !== "cancelado");
          const blocked = blocks.some(
            (b) => dayKey(b.starts_at, tz) <= d && dayKey(b.ends_at, tz) >= d,
          );
          return (
            <button
              key={d}
              onClick={() => onDay(d)}
              className={cn(
                "min-h-20 border-b border-r border-border p-1.5 text-left transition-colors hover:bg-secondary md:min-h-24 md:p-2",
                d.slice(0, 7) !== month && "opacity-35",
              )}
            >
              <span
                className={cn(
                  "inline-grid h-6 w-6 place-items-center rounded-full text-xs num",
                  d === today && "bg-gold text-primary-foreground",
                )}
              >
                {+d.slice(8)}
              </span>
              {list.length > 0 && (
                <p className="mt-1 text-xs">
                  <span className="num font-semibold text-gold">{list.length}</span>
                  <span className="hidden text-muted-foreground md:inline"> atend.</span>
                </p>
              )}
              {blocked && (
                <p className="mt-0.5 hidden text-[10px] text-muted-foreground md:block">bloqueio</p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BlocksOfDay({
  blocks,
  tz,
  barbers,
}: {
  blocks: TimeBlock[];
  tz: string;
  barbers: { id: string; name: string }[];
}) {
  const owner = useIsOwner();
  const me = useMe();
  const del = useAction((id: string) => api.deleteBlock(id), "Bloqueio removido.");
  if (!blocks.length) return null;
  return (
    <section className="mt-5">
      <p className="mb-2 text-xs uppercase text-muted-foreground">Bloqueios neste período</p>
      <ul className="grid gap-2 md:grid-cols-2">
        {blocks.map((b) => (
          <li
            key={b.id}
            className="panel flex items-center justify-between gap-3 px-4 py-3 text-sm"
          >
            <div className="min-w-0">
              <p className="font-medium">
                {BLOCK_LABEL[b.kind]} ·{" "}
                {b.barber_id ? barbers.find((x) => x.id === b.barber_id)?.name : "Toda a barbearia"}
              </p>
              <p className="text-xs text-muted-foreground">
                {fmtDayShort(dayKey(b.starts_at, tz))} {fmtTime(b.starts_at, tz)} →{" "}
                {fmtDayShort(dayKey(b.ends_at, tz))} {fmtTime(b.ends_at, tz)}
                {b.note && ` · ${b.note}`}
              </p>
            </div>
            {(owner || b.barber_id === me.barber_id) && (
              <Btn
                variant="ghost"
                className="w-10 px-0"
                aria-label="Remover bloqueio"
                disabled={del.isPending}
                onClick={() => del.mutate(b.id)}
              >
                <Trash2 />
              </Btn>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
