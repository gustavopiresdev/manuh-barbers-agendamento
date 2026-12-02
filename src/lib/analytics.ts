/* Medição de visitas sem cookies (Plausible). Desligada enquanto conteudo.plausibleDominio estiver vazio.
   Eventos medidos: cliques em "Agendar", cliques no WhatsApp, reservas concluídas e entradas na lista de espera. */
import { useEffect } from "react";
import { conteudo } from "@/config/conteudo";

declare global {
  interface Window {
    plausible?: ((event: string, opts?: { props?: Record<string, string> }) => void) & {
      q?: unknown[];
    };
  }
}

export function track(event: string, props?: Record<string, string>) {
  if (!conteudo.plausibleDominio || typeof window === "undefined") return;
  try {
    window.plausible?.(event, props ? { props } : undefined);
  } catch {
    /* medição nunca pode quebrar o site */
  }
}

export function AnalyticsBoot() {
  useEffect(() => {
    const domain = conteudo.plausibleDominio;
    if (!domain || document.getElementById("plausible-js")) return;
    window.plausible =
      window.plausible ||
      Object.assign(
        function (...a: unknown[]) {
          (window.plausible!.q = window.plausible!.q || []).push(a);
        },
        { q: [] as unknown[] },
      );
    const s = document.createElement("script");
    s.id = "plausible-js";
    s.defer = true;
    s.dataset["domain"] = domain;
    s.src = "https://plausible.io/js/script.js";
    document.head.appendChild(s);

    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      if (href.startsWith("/agendar")) track("Agendar (clique)", { pagina: location.pathname });
      else if (/wa\.me/.test(href))
        track("WhatsApp (clique)", { origem: a.dataset["wa"] ?? "site" });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
