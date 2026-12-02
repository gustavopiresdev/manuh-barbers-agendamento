import { useEffect } from "react";

/* Atualização automática: cada build grava um número de versão em /versao.json (vite.config.ts).
   Quando a pessoa volta para a aba (ou a cada 5 minutos), o site confere esse número e recarrega
   se o site publicado for mais novo. Não recarrega se a pessoa estiver digitando em algum campo. */
declare const __BUILD_ID__: string;
export const BUILD_ID: string = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";

export function precisaAtualizar(remoto: unknown, atual: string): boolean {
  if (atual === "dev") return false;
  if (!remoto || typeof remoto !== "object") return false;
  const id = (remoto as { id?: unknown }).id;
  return typeof id === "string" && id.length > 0 && id !== atual;
}

export function usuarioDigitando(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

const INTERVALO_MS = 5 * 60_000;

export function useAtualizacaoAutomatica() {
  useEffect(() => {
    if (import.meta.env.DEV || BUILD_ID === "dev") return;
    let emCurso = false;
    const verificar = async () => {
      if (emCurso || document.visibilityState !== "visible" || usuarioDigitando()) return;
      emCurso = true;
      try {
        const r = await fetch(`/versao.json?t=${Date.now()}`, { cache: "no-store" });
        if (r.ok && precisaAtualizar(await r.json(), BUILD_ID)) window.location.reload();
      } catch {
        /* sem rede: tenta de novo na próxima verificação */
      } finally {
        emCurso = false;
      }
    };
    const timer = setInterval(verificar, INTERVALO_MS);
    const aoVoltarParaAba = () => {
      if (document.visibilityState === "visible") void verificar();
    };
    document.addEventListener("visibilitychange", aoVoltarParaAba);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", aoVoltarParaAba);
    };
  }, []);
}
