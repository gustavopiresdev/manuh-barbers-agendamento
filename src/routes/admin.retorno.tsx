import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Check, MessageCircle, RotateCcw } from "lucide-react";
import * as api from "@/lib/sys/api";
import { useIsOwner } from "@/lib/sys/auth";
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, fmtDateTime } from "@/lib/sys/time";
import { formatPhone } from "@/lib/sys/format";
import { waCliente } from "@/lib/whatsapp";
import { barbearia } from "@/config/barbearia";
import { AnimatedNumber, EmptyState, ErrorState, Skeleton } from "@/components/sys/ui";
import { PageHeader, Segmented } from "@/components/sys/admin/common";

export const Route = createFileRoute("/admin/retorno")({ component: Retorno });

/* Quem já foi avisado fica marcado neste aparelho por 14 dias (só organização; nada vai para o banco). */
const LS = "manuh-retorno-avisados";
function loadSent(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) ?? "{}") as Record<string, number>;
    const cut = Date.now() - 14 * 86400000;
    return Object.fromEntries(Object.entries(raw).filter(([, t]) => t > cut));
  } catch {
    return {};
  }
}

function Retorno() {
  const owner = useIsOwner();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const base = settings.data?.retorno_dias ?? 21;
  const [days, setDays] = useState<string>("");
  const effective = days ? +days : base;
  const [sent, setSent] = useState<Record<string, number>>({});
  useEffect(() => setSent(loadSent()), []);
  const list = useQuery({
    queryKey: ["return_list", effective],
    queryFn: () => api.returnList(effective),
    enabled: owner && !!settings.data,
  });
  const mark = (id: string) => {
    const next = { ...sent, [id]: Date.now() };
    setSent(next);
    try {
      localStorage.setItem(LS, JSON.stringify(next));
    } catch {
      /* ignora */
    }
  };
  if (!owner) return <EmptyState title="Área do proprietário" />;
  const rows = list.data ?? [];
  const pending = rows.filter((r) => !sent[r.id]);
  const site = barbearia.siteUrl || (typeof window !== "undefined" ? window.location.origin : "");

  return (
    <div>
      <PageHeader
        eyebrow="Crescimento"
        title="Aviso de retorno"
        text={`Clientes sem voltar há mais de ${effective} dias e sem horário marcado. Um "oi" no WhatsApp enche a agenda.`}
        actions={
          <Segmented
            label="Tempo sem voltar"
            value={days || String(base)}
            onChange={setDays}
            options={[...new Set([base, 21, 30, 45, 60])]
              .sort((a, b) => a - b)
              .map((d) => ({ value: String(d), label: `${d} dias` }))}
          />
        }
      />
      <div className="app-page mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="kpi">
          <p className="kpi-label">Para chamar</p>
          <p className="kpi-value text-gold">
            <AnimatedNumber value={pending.length} />
          </p>
          <p className="kpi-hint">Ainda não avisados</p>
        </div>
        <div className="kpi">
          <p className="kpi-label">Avisados (14 dias)</p>
          <p className="kpi-value">
            <AnimatedNumber value={rows.length - pending.length} />
          </p>
          <p className="kpi-hint">Marcados neste aparelho</p>
        </div>
        <div className="kpi col-span-2 lg:col-span-1">
          <p className="kpi-label">Automático</p>
          <p className="kpi-value text-xl">
            {settings.data?.notif_whatsapp_retorno ? "Ligado" : "Manual"}
          </p>
          <p className="kpi-hint">Envio automático exige a API oficial do WhatsApp</p>
        </div>
      </div>
      {list.isLoading ? (
        <Skeleton className="h-64" />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : !rows.length ? (
        <EmptyState
          icon={<RotateCcw className="h-5 w-5" />}
          title="Ninguém sumido"
          text="Todos os clientes voltaram dentro do prazo ou já têm horário marcado."
        />
      ) : (
        <ul className="app-page stagger grid gap-2">
          {rows.map((r) => {
            const first = r.nome.split(" ")[0];
            const msg = `Oi ${first}! Aqui é da ${barbearia.nome}. Faz ${r.dias} dias do seu último ${r.ultimo_servico.toLowerCase()}. Bora deixar o visual em dia? Escolha seu horário: ${site}/agendar`;
            const wa = waCliente(r.telefone, msg);
            const done = !!sent[r.id];
            return (
              <li
                key={r.id}
                className={`panel flex flex-col gap-3 p-4 sm:flex-row sm:items-center ${done ? "opacity-60" : ""}`}
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{r.nome}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatPhone(r.telefone)} · {r.visitas} visita{r.visitas === 1 ? "" : "s"} ·
                    último: {r.ultimo_servico} com {r.profissional} em{" "}
                    {fmtDateTime(r.ultima_visita, tz).slice(0, 5)}
                  </p>
                </div>
                <span className="due-chip due-late shrink-0">{r.dias} dias</span>
                {wa && (
                  <a
                    href={wa}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => mark(r.id)}
                    className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium ${done ? "border border-border" : "bg-primary text-primary-foreground"}`}
                  >
                    {done ? <Check className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
                    {done ? "Avisado" : "Chamar no WhatsApp"}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
