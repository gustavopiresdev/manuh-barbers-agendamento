import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AGENDA_KEYS } from "./queries";
import { isConfigured, isDemo, sb } from "./supabase";

/* Painel ao vivo: quando um agendamento muda no banco, a agenda é recarregada logo em seguida.
   A reserva a cada 30 s cobre a queda da conexão em tempo real. Não roda no modo demonstração. */
const ATRASO_MS = 400;
const RESERVA_MS = 30_000;

export function useAgendaAoVivo(ativo: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!ativo || !isConfigured || isDemo) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const atualizar = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = undefined;
        for (const k of AGENDA_KEYS) void qc.invalidateQueries({ queryKey: k });
      }, ATRASO_MS);
    };
    const cliente = sb();
    let canal: ReturnType<typeof cliente.channel> | undefined;
    try {
      canal = cliente
        .channel("agenda-ao-vivo")
        .on("postgres_changes", { event: "*", schema: "public", table: "appointments" }, atualizar)
        .subscribe();
    } catch {
      /* sem tempo real: a reserva abaixo continua atualizando */
    }
    const reserva = setInterval(() => {
      if (document.visibilityState === "visible") atualizar();
    }, RESERVA_MS);
    return () => {
      clearInterval(reserva);
      if (timer) clearTimeout(timer);
      if (canal) void cliente.removeChannel(canal);
    };
  }, [ativo, qc]);
}
