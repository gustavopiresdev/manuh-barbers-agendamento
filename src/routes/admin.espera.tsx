import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, Hourglass, MessageCircle, Trash2 } from "lucide-react";
import * as api from "@/lib/sys/api";
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, fmtDayLong, todayKey } from "@/lib/sys/time";
import { formatPhone } from "@/lib/sys/format";
import { waCliente } from "@/lib/whatsapp";
import { barbearia } from "@/config/barbearia";
import { PERIOD_LABEL, type WaitEntry } from "@/lib/sys/types";
import { EmptyState, ErrorState, Skeleton } from "@/components/sys/ui";
import { Btn, PageHeader, useAction } from "@/components/sys/admin/common";

export const Route = createFileRoute("/admin/espera")({ component: Espera });

const STATUS_TXT = {
  aguardando: "Aguardando",
  avisado: "Avisado",
  agendado: "Agendado",
  removido: "Removido",
};

function Espera() {
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const today = todayKey(tz);
  const list = useQuery({ queryKey: ["waitlist", today], queryFn: () => api.listWaitlist(today) });
  const set = useAction(
    (a: { id: string; s: WaitEntry["status"] }) => api.setWaitStatus(a.id, a.s),
    (_r, a) =>
      a.s === "agendado"
        ? "Marcado como agendado."
        : a.s === "removido"
          ? "Removido da lista."
          : "Marcado como avisado.",
    [["waitlist"]],
  );
  const rows = list.data ?? [];
  const days = [...new Set(rows.map((r) => r.day))];
  const site = barbearia.siteUrl || (typeof window !== "undefined" ? window.location.origin : "");

  return (
    <div>
      <PageHeader
        eyebrow="Agenda"
        title="Lista de espera"
        text="Quem não encontrou horário no site deixa o contato aqui. Abriu uma vaga? Chame no WhatsApp."
      />
      {list.isLoading ? (
        <Skeleton className="h-64" />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<Hourglass className="h-5 w-5" />}
          title="Lista vazia"
          text="Quando alguém pedir um horário cheio, aparece aqui."
        />
      ) : (
        <div className="app-page grid gap-6">
          {days.map((d) => (
            <section key={d}>
              <h2
                className="mb-2 text-xs uppercase text-muted-foreground first-letter:uppercase"
                style={{ letterSpacing: "0.12em" }}
              >
                {d === today ? "Hoje" : fmtDayLong(d)}
              </h2>
              <ul className="stagger grid gap-2">
                {rows
                  .filter((r) => r.day === d)
                  .map((r) => {
                    const first = r.name.split(" ")[0];
                    const wa = waCliente(
                      r.phone,
                      `Oi ${first}! Aqui é da ${barbearia.nome}. Abriu um horário${r.service ? ` para ${r.service.name.toLowerCase()}` : ""} em ${fmtDayLong(r.day)}. Quer garantir? Pode responder aqui ou reservar: ${site}/agendar`,
                    );
                    return (
                      <li
                        key={r.id}
                        className="panel flex flex-col gap-3 p-4 md:flex-row md:items-center"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {r.name}{" "}
                            <span className="ml-1 text-xs text-muted-foreground">
                              {formatPhone(r.phone)}
                            </span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {r.service?.name ?? "Qualquer serviço"} · {PERIOD_LABEL[r.period]}
                            {r.barber ? ` · com ${r.barber.name}` : ""}
                            {r.note ? ` · “${r.note}”` : ""}
                          </p>
                        </div>
                        <span
                          className={`due-chip ${r.status === "aguardando" ? "due-soon" : "due-ok"}`}
                        >
                          {STATUS_TXT[r.status]}
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {wa && (
                            <a
                              href={wa}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                r.status === "aguardando" && set.mutate({ id: r.id, s: "avisado" })
                              }
                              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
                            >
                              <MessageCircle className="h-4 w-4" /> Avisar vaga
                            </a>
                          )}
                          <Btn
                            variant="outline"
                            className="h-9"
                            onClick={() => set.mutate({ id: r.id, s: "agendado" })}
                            aria-label="Marcar como agendado"
                          >
                            <CalendarCheck />
                          </Btn>
                          <Btn
                            variant="danger"
                            className="h-9"
                            onClick={() => set.mutate({ id: r.id, s: "removido" })}
                            aria-label="Remover da lista"
                          >
                            <Trash2 />
                          </Btn>
                        </div>
                      </li>
                    );
                  })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
