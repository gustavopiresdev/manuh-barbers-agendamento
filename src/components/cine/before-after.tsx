import { useEffect, useRef, useState } from "react";
import { antesDepois, type ParAntesDepois } from "@/config/antes-depois";
import { MaskText, Reveal } from "./motion";

/* Antes e depois com a navalha: arraste a lâmina dourada para revelar o resultado.
   A seção só aparece quando existem pares reais em src/config/antes-depois.ts. */
export function BeforeAfterSection({ pares = antesDepois }: { pares?: ParAntesDepois[] }) {
  const [sel, setSel] = useState(0);
  if (!pares.length) return null;
  const par = pares[Math.min(sel, pares.length - 1)]!;
  return (
    <section
      id="antes-depois"
      className="cine-section relative mx-auto max-w-[1440px] px-5 py-24 md:px-10 md:py-36"
    >
      <Reveal className="ba-head mb-12 md:mb-16">
        <p className="eyebrow fade-up mb-5">Antes · Depois</p>
        <h2 className="section-heading font-display uppercase">
          <MaskText lines={["A diferença", <span className="text-metal">em um corte.</span>]} />
        </h2>
        <p
          className="fade-up mt-6 max-w-md text-sm text-muted-foreground md:text-base"
          style={{ transitionDelay: "0.25s" }}
        >
          Arraste a navalha para ver a transformação.
        </p>
      </Reveal>
      <Slider key={sel} par={par} />
      {pares.length > 1 && (
        <div className="ba-tabs mt-8" role="tablist" aria-label="Transformações">
          {pares.map((p, i) => (
            <button
              key={p.titulo}
              role="tab"
              aria-selected={i === sel}
              className={i === sel ? "is-active" : ""}
              onClick={() => setSel(i)}
            >
              <span className="num">{String(i + 1).padStart(2, "0")}</span> {p.titulo}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Slider({ par }: { par: ParAntesDepois }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(50);
  const touched = useRef(false);
  const dragging = useRef(false);

  // demonstração automática ao entrar na tela (até a pessoa tocar)
  useEffect(() => {
    const el = box.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const play = () => {
      const t0 = performance.now();
      const keys = [50, 18, 82, 50];
      const step = (now: number) => {
        if (touched.current) return;
        const t = Math.min(1, (now - t0) / 2600);
        const seg = Math.min(keys.length - 2, Math.floor(t * (keys.length - 1)));
        const local = t * (keys.length - 1) - seg;
        const e = local < 0.5 ? 4 * local ** 3 : 1 - (-2 * local + 2) ** 3 / 2;
        setPos(keys[seg]! + (keys[seg + 1]! - keys[seg]!) * e);
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && !touched.current) {
          io.disconnect();
          window.setTimeout(play, 500);
        }
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  const fromEvent = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    setPos(Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)));
  };

  return (
    <Reveal className="ba-wrap" threshold={0.15}>
      <div
        ref={box}
        className="ba reveal-img"
        style={{ ["--pos" as string]: `${pos}%` }}
        data-cursor="Arraste"
        onPointerDown={(e) => {
          touched.current = true;
          dragging.current = true;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          fromEvent(e);
        }}
        onPointerMove={(e) => dragging.current && fromEvent(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <img className="ba-img" src={par.depois} alt={par.altDepois} draggable={false} />
        <div className="ba-before">
          <img className="ba-img" src={par.antes} alt={par.altAntes} draggable={false} />
        </div>
        <span className="ba-label ba-label-a" style={{ opacity: pos > 12 ? 1 : 0 }}>
          Antes
        </span>
        <span className="ba-label ba-label-d" style={{ opacity: pos < 88 ? 1 : 0 }}>
          Depois
        </span>
        <div className="ba-blade" aria-hidden>
          <span className="ba-knob">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M9 6l-6 6 6 6M15 6l6 6-6 6" />
            </svg>
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(pos)}
          onChange={(e) => {
            touched.current = true;
            setPos(Number(e.target.value));
          }}
          className="sr-only"
          aria-label={`Comparar antes e depois: ${par.titulo}`}
        />
      </div>
    </Reveal>
  );
}
