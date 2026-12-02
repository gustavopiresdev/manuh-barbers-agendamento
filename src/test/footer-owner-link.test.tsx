import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { Route } from "@/routes/index";

// Renderiza com react-dom puro (o projeto não traz @testing-library/dom).
// jsdom não implementa IntersectionObserver, usado pelas revelações da landing.
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  if (!("IntersectionObserver" in window)) {
    class IO {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
    Object.defineProperty(globalThis, "IntersectionObserver", { writable: true, value: IO });
  }
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function renderLanding() {
  const Page = Route.options.component!;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <Page />
      </QueryClientProvider>,
    );
  });
  return host;
}

const linksByText = (el: ParentNode, text: string) =>
  [...el.querySelectorAll("a")].filter((a) => a.textContent?.trim() === text);

describe("Landing — acesso do proprietário no rodapé", () => {
  it("mostra 'Área do proprietário' no rodapé apontando para /entrar", () => {
    const page = renderLanding();
    const footer = page.querySelector("footer");
    expect(footer).not.toBeNull();

    const [link] = linksByText(footer!, "Área do proprietário");
    expect(link).toBeDefined();
    expect(link).toHaveAttribute("href", "/entrar");
    expect(link).not.toHaveAttribute("target");
    // Link nativo: alcançável por Tab sem tabindex extra.
    expect(link).not.toHaveAttribute("tabindex");
  });

  it("aparece uma única vez e fora da primeira dobra (nem no header, nem no hero)", () => {
    const page = renderLanding();
    expect(linksByText(page, "Área do proprietário")).toHaveLength(1);
    expect(page.querySelector("header a[href='/entrar']")).toBeNull();
    expect(page.querySelector("#top a[href='/entrar']")).toBeNull();
    expect(page.querySelectorAll("a[href='/entrar']")).toHaveLength(1);
  });

  it("não altera o destino dos botões de agendamento", () => {
    const page = renderLanding();
    const agendar = [...page.querySelectorAll("a")].filter((a) =>
      /Agendar meu horário/i.test(a.textContent ?? ""),
    );
    expect(agendar.length).toBeGreaterThan(0);
    for (const a of agendar) expect(a.getAttribute("href")).not.toBe("/entrar");
  });
});
