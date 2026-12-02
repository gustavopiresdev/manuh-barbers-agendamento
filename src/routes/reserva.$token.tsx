import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, CalendarClock, X } from "lucide-react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import * as api from "@/lib/sys/api";
import { isConfigured } from "@/lib/sys/supabase";
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, fmtDayLong, fmtTime } from "@/lib/sys/time";
import { money } from "@/lib/sys/format";
import { msgSobreReserva } from "@/lib/whatsapp";
import type { AppError } from "@/lib/sys/errors";
import {
  Confirm,
  EmptyState,
  ErrorState,
  NotConfigured,
  WhatsAppLink,
  Skeleton,
  Spinner,
  StatusChip,
  inputCls,
} from "@/components/sys/ui";
import { barbearia } from "@/config/barbearia";

export const Route = createFileRoute("/reserva/$token")({
  head: () => ({
    meta: [{ title: `Minha reserva — ${barbearia.nome}` }, { name: "robots", content: "noindex" }],
  }),
  ssr: false,
  component: Reserva,
});

const dayOf = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

function Reserva() {
  const { token } = Route.useParams();
  return (
    <main className="min-h-svh">
      <Toaster position="top-center" richColors />
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-xl items-center gap-3 px-4">
          <Link
            to="/"
            className="grid h-10 w-10 place-items-center rounded-full hover:bg-secondary"
            aria-label="Voltar ao início"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <Link to="/" className="font-display text-lg uppercase">
            {barbearia.nome}
          </Link>
        </div>
      </header>
      <div className="mx-auto max-w-xl px-4 py-8">
        {isConfigured ? <Details token={token} /> : <NotConfigured />}
      </div>
    </main>
  );
}

function Details({ token }: { token: string }) {
  const qc = useQueryClient();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const q = useQuery({
    queryKey: ["booking", token],
    queryFn: () => api.getBooking(token),
    retry: (n, e) => (e as AppError).code !== "RESERVA_NAO_ENCONTRADA" && n < 2,
  });
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);

  if (q.isLoading)
    return (
      <div className="grid gap-3">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-48" />
      </div>
    );
  if (q.error) {
    if ((q.error as AppError).code === "RESERVA_NAO_ENCONTRADA")
      return (
        <EmptyState
          title="Reserva não encontrada"
          text="Confira se o link está completo. Se a reserva foi removida, faça um novo agendamento."
          action={
            <div className="flex flex-col items-center gap-3">
              <Link to="/agendar" className="text-sm text-gold">
                Agendar horário
              </Link>
              <WhatsAppLink texto="Olá! Não consegui abrir minha reserva pelo link do site. Podem me ajudar?" />
            </div>
          }
        />
      );
    return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  }
  const b = q.data!;
  const day = dayOf(b.starts_at, tz);
  const past = new Date(b.starts_at) < new Date();

  const doCancel = async () => {
    setBusy(true);
    try {
      const r = await api.cancelBooking(token, reason);
      qc.setQueryData(["booking", token], r);
      toast.success("Reserva cancelada.");
    } catch (e) {
      toast.error((e as AppError).message);
    } finally {
      setBusy(false);
      setConfirmCancel(false);
    }
  };

  return (
    <div className="app-page">
      <p className="eyebrow-gold">Minha reserva</p>
      <h1 className="mt-2 font-display text-4xl uppercase leading-tight">
        Olá, {b.customer_first_name}
      </h1>
      <div className="panel mt-6 overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="text-sm text-muted-foreground">Situação</span>
          <StatusChip status={b.status} />
        </div>
        <div className="grid gap-1 px-4 py-5">
          <p className="font-display text-2xl uppercase">{b.service}</p>
          <p className="text-sm text-muted-foreground">com {b.barber}</p>
          <p className="mt-3 text-lg first-letter:uppercase">{fmtDayLong(day)}</p>
          <p className="num text-3xl font-semibold text-gold">
            {fmtTime(b.starts_at, tz)}{" "}
            <span className="text-base text-muted-foreground">– {fmtTime(b.ends_at, tz)}</span>
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Valor: <span className="text-foreground">{money(b.price_cents)}</span>
          </p>
        </div>
      </div>

      <LoyaltyMini token={token} />

      {b.can_change && !moving && (
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <button
            onClick={() => setMoving(true)}
            className="inline-flex h-12 items-center justify-center gap-2 bg-primary text-sm font-semibold uppercase text-primary-foreground btn-cine"
          >
            <CalendarClock className="h-4 w-4" /> Reagendar
          </button>
          <button
            onClick={() => setConfirmCancel(true)}
            className="inline-flex h-12 items-center justify-center gap-2 border border-border text-sm hover:border-destructive/60 hover:text-destructive"
          >
            <X className="h-4 w-4" /> Cancelar reserva
          </button>
        </div>
      )}
      {moving && (
        <Move
          token={token}
          b={b}
          tz={tz}
          onDone={(r) => {
            qc.setQueryData(["booking", token], r);
            setMoving(false);
            toast.success("Reserva reagendada.");
          }}
          onClose={() => setMoving(false)}
        />
      )}

      {!b.can_change && b.status !== "cancelado" && !past && (
        <p className="mt-6 text-sm text-muted-foreground">
          Alterações pelo site são possíveis até {b.cancel_min_hours}h antes do horário. Para mudar
          agora, fale com a barbearia.
        </p>
      )}
      {b.politica && (
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{b.politica}</p>
      )}
      <WhatsAppLink
        className="mt-6 min-h-0 border-0 px-0 text-gold hover:bg-transparent hover:underline"
        texto={msgSobreReserva({
          nome: b.customer_first_name,
          servico: b.service,
          barbeiro: b.barber,
          data: fmtDayLong(day),
          hora: fmtTime(b.starts_at, tz),
          situacao: b.status,
        })}
      >
        Falar com a barbearia
      </WhatsAppLink>
      {b.status === "cancelado" && (
        <div className="mt-8">
          <Link
            to="/agendar"
            className="btn-cine inline-flex h-12 items-center bg-primary px-6 text-sm font-semibold uppercase text-primary-foreground"
          >
            Agendar novo horário
          </Link>
        </div>
      )}

      <Confirm
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancelar esta reserva?"
        text="O horário fica livre para outra pessoa. Essa ação não pode ser desfeita."
        confirmLabel={busy ? "Cancelando…" : "Sim, cancelar"}
        destructive
        onConfirm={doCancel}
      >
        <textarea
          className={`${inputCls} h-20 py-2 text-sm`}
          placeholder="Motivo (opcional)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
        />
      </Confirm>
    </div>
  );
}

function Move({
  token,
  b,
  tz,
  onDone,
  onClose,
}: {
  token: string;
  b: { service_ids: string[]; barber_id: string; starts_at: string };
  tz: string;
  onDone: (r: Awaited<ReturnType<typeof api.getBooking>>) => void;
  onClose: () => void;
}) {
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const days = useQuery({
    queryKey: ["days", b.service_ids, b.barber_id],
    queryFn: () => api.availableDays(b.service_ids, b.barber_id),
  });
  const current = day ?? days.data?.[0]?.day ?? null;
  const slots = useQuery({
    queryKey: ["slots", b.service_ids, b.barber_id, current],
    queryFn: () => api.availableSlots(b.service_ids, current!, b.barber_id),
    enabled: !!current,
  });
  const save = async () => {
    if (!slot) return;
    setBusy(true);
    try {
      onDone(await api.rescheduleBooking(token, slot, null));
    } catch (e) {
      toast.error((e as AppError).message);
      setSlot(null);
      slots.refetch();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel app-page mt-6 p-4" aria-label="Escolher novo horário">
      <div className="mb-4 flex items-center justify-between">
        <p className="font-medium">Novo horário</p>
        <button onClick={onClose} className="text-sm text-muted-foreground hover:text-foreground">
          Fechar
        </button>
      </div>
      {days.isLoading ? (
        <Skeleton className="h-16" />
      ) : !days.data?.length ? (
        <p className="text-sm text-muted-foreground">
          Sem horários livres nos próximos dias com este profissional.
        </p>
      ) : (
        <>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
            {days.data.map((d) => (
              <button
                key={d.day}
                className="slot shrink-0 px-3 text-sm"
                aria-pressed={current === d.day}
                onClick={() => {
                  setDay(d.day);
                  setSlot(null);
                }}
              >
                {(fmtDayLong(d.day).split(",")[0] ?? "").slice(0, 3)} {d.day.slice(8)}/
                {d.day.slice(5, 7)}
              </button>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2">
            {slots.isLoading
              ? Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12" />)
              : slots.data
                  ?.filter((s) => s.starts_at !== b.starts_at)
                  .map((s) => (
                    <button
                      key={s.starts_at}
                      className="slot"
                      aria-pressed={slot === s.starts_at}
                      onClick={() => setSlot(s.starts_at)}
                    >
                      {fmtTime(s.starts_at, tz)}
                    </button>
                  ))}
          </div>
          <button
            disabled={!slot || busy}
            onClick={save}
            className="btn-cine mt-4 inline-flex h-12 w-full items-center justify-center gap-2 bg-primary text-sm font-semibold uppercase text-primary-foreground disabled:opacity-40"
          >
            {busy ? (
              <>
                <Spinner /> Salvando…
              </>
            ) : (
              "Confirmar novo horário"
            )}
          </button>
        </>
      )}
    </section>
  );
}

/* Cartão fidelidade do cliente, pelo link da reserva. Some se o programa estiver desligado. */
function LoyaltyMini({ token }: { token: string }) {
  const q = useQuery({
    queryKey: ["loyalty-pub", token],
    queryFn: () => api.getLoyalty(token),
    retry: false,
  });
  const l = q.data;
  if (!l?.ativo) return null;
  const falta = Math.max(0, l.meta - l.selos);
  return (
    <div className="loyalty-card mt-4">
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase text-muted-foreground" style={{ letterSpacing: "0.12em" }}>
          Seu cartão fidelidade
        </p>
        <p className="num text-xs text-muted-foreground">
          {l.selos}/{l.meta}
        </p>
      </div>
      <div
        className="loyalty-stamps mt-2"
        style={{ gridTemplateColumns: `repeat(${Math.min(l.meta, 10)}, minmax(0, 1fr))` }}
        aria-hidden
      >
        {Array.from({ length: l.meta }, (_, i) => (
          <span key={i} className={i < l.selos ? "is-on" : ""} />
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {falta === 0
          ? `Cartão completo! Peça na barbearia: ${l.premio}.`
          : `Faltam ${falta} para: ${l.premio}.`}
      </p>
    </div>
  );
}
