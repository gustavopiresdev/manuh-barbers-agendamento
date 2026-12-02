import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Lenis from "lenis";
import { Monogram } from "@/components/brand/monogram";

/* ============================================================================
   Camada de experiência da Manuhbarbers — a "navalha" como linguagem de movimento.
   Regras:
   - Efeitos de mouse (cursor, ímã, foto flutuante, luz no hero, rolagem suave)
     só existem em telas com mouse de verdade.
   - Com "reduzir movimento" ativado no aparelho, nada disso roda.
   - Todo o conteúdo e todos os links funcionam sem JavaScript e sem animação.
   ========================================================================== */

const INTRO_KEY = "mb-intro-visto";
const CURTAIN_KEY = "mb-cortina";

const prefersReduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = () =>
  typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Script inline (no <head>) que decide a abertura antes da primeira pintura, sem piscar. */
export const introBootScript = `(function(){try{var d=document.documentElement;var r=window.matchMedia('(prefers-reduced-motion: reduce)').matches;if(r||sessionStorage.getItem('${INTRO_KEY}')){d.classList.add('intro-seen')}else{d.classList.add('intro-play')}}catch(e){document.documentElement.classList.add('intro-play')}})();`;

/** Atraso (ms) que o hero deve esperar para começar a entrar. */
export function introDelay() {
  if (typeof document === "undefined") return 0;
  return document.documentElement.classList.contains("intro-play") ? 1250 : 0;
}

/* ---------------------------------------------------------------------------
   1. Abertura: o "M" se desenha, a navalha corta a tela e as metades se abrem.
   Animação 100% CSS (funciona até antes do JavaScript carregar) e só na 1ª visita.
   ------------------------------------------------------------------------- */
export function Intro() {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    try {
      sessionStorage.setItem(INTRO_KEY, "1");
    } catch {
      /* navegação privada: a abertura apenas toca de novo */
    }
    const t = window.setTimeout(() => setGone(true), 2400);
    return () => window.clearTimeout(t);
  }, []);
  if (gone) return null;
  return (
    <div className="intro" aria-hidden>
      <div className="intro-half intro-top" />
      <div className="intro-half intro-bottom" />
      <div className="intro-mark">
        <svg viewBox="12 12 40 40" fill="none" className="intro-svg">
          <defs>
            <linearGradient
              id="intro-g"
              x1="0"
              y1="0"
              x2="64"
              y2="64"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0" stopColor="#8e6f38" />
              <stop offset="0.38" stopColor="#f0dcaa" />
              <stop offset="0.58" stopColor="#b38b47" />
              <stop offset="0.82" stopColor="#f3e2b8" />
              <stop offset="1" stopColor="#9c7a3e" />
            </linearGradient>
          </defs>
          <path
            className="intro-m"
            d="M17 47V17l15 21 15-21v30"
            pathLength={1}
            stroke="url(#intro-g)"
            strokeWidth="4.5"
            strokeLinecap="square"
          />
        </svg>
        <span className="intro-word">Manuhbarbers</span>
      </div>
      <div className="intro-blade" />
    </div>
  );
}

/* ---------------------------------------------------------------------------
   2. Experiência global da home: rolagem suave, cursor, ímã, luz no hero,
   inclinação por velocidade e progresso de rolagem para [data-scrub].
   ------------------------------------------------------------------------- */
export function Experience() {
  useEffect(() => {
    if (prefersReduced()) return;
    const root = document.documentElement;
    const fine = finePointer();
    const cleanups: (() => void)[] = [];

    /* ---- rolagem suave (somente mouse/trackpad) ---- */
    let lenis: Lenis | null = null;
    if (fine) {
      lenis = new Lenis({
        lerp: 0.085,
        wheelMultiplier: 0.95,
        anchors: { offset: -72 },
        autoRaf: true,
      });
      cleanups.push(() => lenis?.destroy());
    }

    /* ---- progresso de rolagem (scrub) + velocidade ---- */
    const scrubs = Array.from(document.querySelectorAll<HTMLElement>("[data-scrub]"));
    const skewers = Array.from(document.querySelectorAll<HTMLElement>("[data-velocity]"));
    const exits = Array.from(document.querySelectorAll<HTMLElement>("[data-exit]"));
    let lastY = window.scrollY;
    let skew = 0;
    let raf = 0;
    let idle = 0;
    const tick = () => {
      raf = 0;
      const y = window.scrollY;
      const v = y - lastY;
      lastY = y;
      skew = lerp(skew, Math.max(-12, Math.min(12, v * 0.35)), 0.12);
      for (const el of skewers) el.style.setProperty("--vel", skew.toFixed(3));
      const vh = window.innerHeight;
      for (const el of scrubs) {
        const r = el.getBoundingClientRect();
        if (r.bottom < -vh || r.top > vh * 2) continue;
        const start = Number(el.dataset["scrubStart"] ?? 0.9);
        let p: number;
        if (el.dataset["scrubEnd"] === "page") {
          /* termina exatamente no fim da página */
          const maxScroll = document.documentElement.scrollHeight - vh;
          const topAtEnd = r.top + (maxScroll - window.scrollY);
          p = (vh * start - r.top) / Math.max(1, vh * start - topAtEnd);
        } else {
          const end = Number(el.dataset["scrubEnd"] ?? 0.35);
          p = (vh * start - r.top) / (vh * start - vh * end + r.height * 0.5);
        }
        el.style.setProperty("--p", Math.max(0, Math.min(1, p)).toFixed(4));
      }
      for (const el of exits) {
        const r = el.getBoundingClientRect();
        el.style.setProperty("--q", Math.max(0, Math.min(1, -r.top / r.height)).toFixed(4));
      }
      if (Math.abs(v) > 0.1 || Math.abs(skew) > 0.02) idle = 0;
      else idle++;
      if (idle < 20) raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      idle = 0;
      if (!raf) raf = requestAnimationFrame(tick);
    };
    wake();
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", wake);
    cleanups.push(() => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", wake);
    });

    if (!fine) return () => cleanups.forEach((c) => c());

    /* ---- cursor próprio ---- */
    root.classList.add("has-cursor");
    const cursor = document.createElement("div");
    cursor.className = "cursor";
    cursor.setAttribute("aria-hidden", "true");
    cursor.innerHTML =
      '<div class="cursor-dot"></div><div class="cursor-ring"><span class="cursor-label"></span></div>';
    document.body.appendChild(cursor);
    const dot = cursor.querySelector<HTMLElement>(".cursor-dot")!;
    const ring = cursor.querySelector<HTMLElement>(".cursor-ring")!;
    const label = cursor.querySelector<HTMLElement>(".cursor-label")!;
    let mx = -100,
      my = -100,
      rx = -100,
      ry = -100,
      cRaf = 0;
    const cursorLoop = () => {
      rx = lerp(rx, mx, 0.16);
      ry = lerp(ry, my, 0.16);
      dot.style.transform = `translate3d(${mx}px, ${my}px, 0)`;
      ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
      cRaf = Math.abs(rx - mx) + Math.abs(ry - my) > 0.2 ? requestAnimationFrame(cursorLoop) : 0;
    };
    let current: Element | null = null;
    const sense = (target: Element | null) => {
      const t =
        target?.closest?.("[data-cursor], a, button, input, textarea, select, [role=button]") ??
        null;
      if (t === current) return;
      current = t;
      const text = t?.getAttribute("data-cursor") ?? "";
      label.textContent = text;
      cursor.classList.toggle("is-label", Boolean(text));
      cursor.classList.toggle("is-link", Boolean(t) && !text);
      cursor.classList.toggle("is-text", Boolean(t?.matches("input, textarea, select")));
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      mx = e.clientX;
      my = e.clientY;
      cursor.classList.add("is-on");
      if (!cRaf) cRaf = requestAnimationFrame(cursorLoop);
      sense(e.target as Element | null);
    };
    /* ao rolar sem mexer o mouse, o que está sob o cursor muda */
    let sRaf = 0;
    const onScrollSense = () => {
      if (sRaf) return;
      sRaf = requestAnimationFrame(() => {
        sRaf = 0;
        if (mx >= 0) sense(document.elementFromPoint(mx, my));
      });
    };
    window.addEventListener("scroll", onScrollSense, { passive: true });
    cleanups.push(() => {
      cancelAnimationFrame(sRaf);
      window.removeEventListener("scroll", onScrollSense);
    });
    const onLeave = () => cursor.classList.remove("is-on");
    const onDown = () => cursor.classList.add("is-down");
    const onUp = () => cursor.classList.remove("is-down");
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    cleanups.push(() => {
      cancelAnimationFrame(cRaf);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      cursor.remove();
      root.classList.remove("has-cursor");
    });

    /* ---- botões magnéticos ---- */
    for (const el of document.querySelectorAll<HTMLElement>("[data-magnetic]")) {
      const strength = Number(el.dataset["magnetic"] || 0.35);
      const move = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const x = e.clientX - (r.left + r.width / 2);
        const y = e.clientY - (r.top + r.height / 2);
        el.style.transform = `translate3d(${x * strength}px, ${y * strength}px, 0)`;
        el.style.setProperty("--mag-x", `${((e.clientX - r.left) / r.width) * 100}%`);
      };
      const leave = () => {
        el.style.transform = "";
      };
      el.classList.add("magnetic");
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerleave", leave);
      cleanups.push(() => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerleave", leave);
        el.style.transform = "";
      });
    }

    /* ---- luz e profundidade no hero acompanhando o mouse ---- */
    const hero = document.querySelector<HTMLElement>(".hero-section");
    if (hero) {
      let hx = 0,
        hy = 0,
        tx = 0,
        ty = 0,
        hRaf = 0;
      const heroLoop = () => {
        hx = lerp(hx, tx, 0.07);
        hy = lerp(hy, ty, 0.07);
        hero.style.setProperty("--hx", hx.toFixed(4));
        hero.style.setProperty("--hy", hy.toFixed(4));
        hRaf = Math.abs(hx - tx) + Math.abs(hy - ty) > 0.0005 ? requestAnimationFrame(heroLoop) : 0;
      };
      const hMove = (e: PointerEvent) => {
        const r = hero.getBoundingClientRect();
        tx = (e.clientX - r.left) / r.width - 0.5;
        ty = (e.clientY - r.top) / r.height - 0.5;
        if (!hRaf) hRaf = requestAnimationFrame(heroLoop);
      };
      hero.addEventListener("pointermove", hMove);
      cleanups.push(() => {
        cancelAnimationFrame(hRaf);
        hero.removeEventListener("pointermove", hMove);
      });
    }

    return () => cleanups.forEach((c) => c());
  }, []);
  return null;
}

/* ---------------------------------------------------------------------------
   3. Texto que acende palavra por palavra conforme a rolagem.
   O texto continua inteiro e legível para leitores de tela.
   ------------------------------------------------------------------------- */
export function ScrubText({ text, className = "" }: { text: string; className?: string }) {
  const words = text.split(" ");
  return (
    <p
      className={`scrub-text ${className}`}
      data-scrub
      data-scrub-start="0.92"
      data-scrub-end="0.45"
      style={{ ["--n" as string]: words.length }}
    >
      {words.map((w, i) => (
        <span key={i} className="scrub-word" style={{ ["--i" as string]: i }}>
          {w}{" "}
        </span>
      ))}
    </p>
  );
}

/* ---------------------------------------------------------------------------
   4. Foto que segue o mouse sobre a lista de serviços (desktop).
   ------------------------------------------------------------------------- */
export function HoverPreview({
  photos,
  children,
  className = "",
}: {
  className?: string;
  photos: { src: string; alt: string; position?: string }[];
  children: (bind: (i: number) => { onPointerEnter: () => void }) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const el = area.current;
    const b = box.current;
    if (!el || !b || !finePointer() || prefersReduced()) return;
    let x = 0,
      y = 0,
      tx = 0,
      ty = 0,
      raf = 0,
      rot = 0;
    const loop = () => {
      const nx = lerp(x, tx, 0.12);
      const ny = lerp(y, ty, 0.12);
      rot = lerp(rot, Math.max(-8, Math.min(8, (nx - x) * 0.6)), 0.2);
      x = nx;
      y = ny;
      b.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) rotate(${rot}deg)`;
      raf = requestAnimationFrame(loop);
    };
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tx = e.clientX - r.left;
      ty = e.clientY - r.top;
      if (!raf) {
        x = tx;
        y = ty;
        raf = requestAnimationFrame(loop);
      }
    };
    const leave = () => {
      setActive(null);
      cancelAnimationFrame(raf);
      raf = 0;
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, []);
  const bind = (i: number) => ({ onPointerEnter: () => setActive(i % photos.length) });
  return (
    <div ref={area} className={`hover-preview-area relative ${className}`}>
      {children(bind)}
      <div ref={box} className={`hover-preview ${active !== null ? "is-active" : ""}`} aria-hidden>
        {photos.map((p, i) => (
          <img
            key={p.src + i}
            src={p.src}
            alt=""
            loading="lazy"
            decoding="async"
            className={i === active ? "is-current" : ""}
            style={{ objectPosition: p.position ?? "50% 40%" }}
          />
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   5. Cortina dourada entre a home e o agendamento.
   ------------------------------------------------------------------------- */
export function CurtainLinks() {
  useEffect(() => {
    if (prefersReduced()) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank") return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || !url.pathname.startsWith("/agendar")) return;
      e.preventDefault();
      try {
        sessionStorage.setItem(CURTAIN_KEY, "1");
      } catch {
        /* sem armazenamento: só não toca a saída da cortina */
      }
      document.documentElement.classList.add("is-leaving");
      window.setTimeout(() => {
        location.href = url.href;
      }, 720);
    };
    const onShow = () => document.documentElement.classList.remove("is-leaving");
    document.addEventListener("click", onClick);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);
  return (
    <div className="curtain" aria-hidden>
      <Monogram className="curtain-mark" />
    </div>
  );
}

/** Saída da cortina na página de destino (só quando veio pela cortina). */
export function CurtainOut() {
  const [on, setOn] = useState(false);
  const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
  useIso(() => {
    try {
      if (sessionStorage.getItem(CURTAIN_KEY) && !prefersReduced()) {
        sessionStorage.removeItem(CURTAIN_KEY);
        setOn(true);
      }
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => setOn(false), 1100);
    return () => window.clearTimeout(t);
  }, [on]);
  if (!on) return null;
  return (
    <div className="curtain curtain-out" aria-hidden>
      <Monogram className="curtain-mark" />
    </div>
  );
}
