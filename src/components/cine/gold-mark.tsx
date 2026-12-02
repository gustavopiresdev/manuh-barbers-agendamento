import { useEffect, useRef, useState } from "react";
import { MaskText, Reveal } from "./motion";
import type { GoldMarkHandle } from "./gold-mark-scene";

function webglOK() {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Aparelho fraco ou modo economia de dados: usa o monograma estático (mesma composição, sem 3D). */
function weakDevice() {
  const n = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  if (n.connection?.saveData) return true;
  if (n.connection?.effectiveType && /(^|-)2g$/.test(n.connection.effectiveType)) return true;
  const mem = n.deviceMemory ?? 8;
  const cores = n.hardwareConcurrency ?? 8;
  return mem <= 2 || (mem <= 3 && cores <= 4);
}

/* Seção "Assinatura": o monograma em ouro 3D, girando com o mouse e com a rolagem.
   Sem WebGL ou com "reduzir movimento", mostra o monograma em SVG com brilho. */
export function GoldMarkSection() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<"loading" | "3d" | "flat">("loading");

  useEffect(() => {
    const sec = section.current;
    const cv = canvas.current;
    if (!sec || !cv) return;
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !webglOK() ||
      weakDevice()
    ) {
      setMode("flat");
      return;
    }
    let handle: GoldMarkHandle | null = null;
    let disposed = false;
    let visible = false;
    const compact = window.innerWidth < 768;

    const onScroll = () => {
      if (!handle) return;
      const r = sec.getBoundingClientRect();
      const vh = window.innerHeight;
      handle.setScroll(Math.max(0, Math.min(1, (vh - r.top) / (vh + r.height))));
    };
    const onPointer = (e: PointerEvent) => {
      const r = sec.getBoundingClientRect();
      handle?.setPointer(
        (e.clientX - r.left) / r.width - 0.5,
        (e.clientY - r.top) / r.height - 0.5,
      );
    };
    const onResize = () => handle?.resize();

    // carrega o three.js só depois que a pessoa interage (rolar, tocar, mover o mouse) e a seção
    // está chegando perto: a primeira tela abre leve, e o "M" estático aparece até o 3D ficar pronto.
    let near = false;
    let interacted = false;
    let loading = false;
    const tryLoad = async () => {
      if (!near || !interacted || loading || handle) return;
      loading = true;
      try {
        const { createGoldMark } = await import("./gold-mark-scene");
        if (disposed) return;
        handle = createGoldMark(cv, { compact });
        setMode("3d");
        onScroll();
        handle.setActive(visible);
      } catch {
        setMode("flat");
      }
    };
    const onFirst = () => {
      interacted = true;
      INTERACTIONS.forEach((ev) => window.removeEventListener(ev, onFirst));
      void tryLoad();
    };
    const INTERACTIONS = ["scroll", "wheel", "pointerdown", "touchstart", "keydown"] as const;
    INTERACTIONS.forEach((ev) => window.addEventListener(ev, onFirst, { passive: true }));
    const loader = new IntersectionObserver(
      ([e]) => {
        near = Boolean(e?.isIntersecting);
        void tryLoad();
      },
      { rootMargin: "500px 0px" },
    );
    loader.observe(sec);

    // só renderiza enquanto aparece na tela (economia de bateria)
    const viewer = new IntersectionObserver(([e]) => {
      visible = Boolean(e?.isIntersecting);
      handle?.setActive(visible);
    });
    viewer.observe(sec);

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    sec.addEventListener("pointermove", onPointer);
    return () => {
      disposed = true;
      INTERACTIONS.forEach((ev) => window.removeEventListener(ev, onFirst));
      loader.disconnect();
      viewer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      sec.removeEventListener("pointermove", onPointer);
      handle?.dispose();
    };
  }, []);

  return (
    <section ref={section} id="assinatura" className="gold-section grain relative overflow-hidden">
      <div className="gold-glow" aria-hidden />
      <div className="gold-stage" aria-hidden>
        <canvas ref={canvas} className={`gold-canvas ${mode === "3d" ? "is-ready" : ""}`} />
        <FlatM className={`gold-flat ${mode === "3d" ? "is-hidden" : ""}`} />
      </div>
      <Reveal className="gold-copy relative mx-auto grid max-w-[1500px] px-5 md:px-10">
        <div className="gold-copy-left">
          <p className="eyebrow fade-up mb-5">Manuhbarbers · Assinatura</p>
          <h2 className="font-display text-5xl uppercase leading-[1.05] md:text-7xl xl:text-8xl">
            <MaskText lines={["Uma marca", <span className="text-metal">feita à mão.</span>]} />
          </h2>
        </div>
        <p
          className="gold-copy-right fade-up max-w-xs text-sm leading-relaxed text-muted-foreground md:text-base"
          style={{ transitionDelay: "0.3s" }}
        >
          Cada corte sai com a mesma assinatura: precisão, contorno e presença. O resto é você.
        </p>
      </Reveal>
    </section>
  );
}

/** O mesmo "M" arredondado do 3D, em ouro chapado: aparece enquanto o 3D carrega ou quando ele não roda. */
function FlatM({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden fill="none">
      <defs>
        <linearGradient id="flatm-g" x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f3e2b8" />
          <stop offset="0.45" stopColor="#c6a15b" />
          <stop offset="0.7" stopColor="#f0dcaa" />
          <stop offset="1" stopColor="#8e6f38" />
        </linearGradient>
      </defs>
      <path
        d="M17 47V17l15 20 15-20v30"
        stroke="url(#flatm-g)"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
