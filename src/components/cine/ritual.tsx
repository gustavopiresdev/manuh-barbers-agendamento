import { useEffect, useRef, useState } from "react";
import { ritual, ritualVideo } from "@/config/photography";

/* "O ritual": seção fixa na tela enquanto a pessoa rola.
   - Com vídeo (ritualVideo em src/config/photography.ts): o corte acontece quadro a quadro, guiado pela rolagem.
   - Sem vídeo: as fotos reais entram uma a uma por um corte de navalha, também guiado pela rolagem. */
export function Ritual() {
  const section = useRef<HTMLElement>(null);
  const frames = useRef<(HTMLDivElement | null)[]>([]);
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const n = ritual.length;

  // pré-carrega as fotos do ritual em segundo plano, para nunca aparecerem vazias
  useEffect(() => {
    if (ritualVideo) return;
    const t = window.setTimeout(() => {
      for (const s of ritual) {
        const i = new Image();
        i.decoding = "async";
        i.sizes = window.innerWidth < 768 ? "100vw" : "50vw";
        i.srcset = s.srcSet;
        i.src = s.src;
      }
    }, 2500);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const sec = section.current;
    if (!sec) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = -1;
    let targetTime = 0;
    let vRaf = 0;

    // vídeo: aproxima o tempo aos poucos para não engasgar
    const seekLoop = () => {
      const v = video.current;
      vRaf = 0;
      if (!v || !v.duration) return;
      const diff = targetTime - v.currentTime;
      if (Math.abs(diff) > 0.02) {
        v.currentTime = v.currentTime + diff * 0.35;
        vRaf = requestAnimationFrame(seekLoop);
      }
    };

    const update = () => {
      raf = 0;
      const r = sec.getBoundingClientRect();
      const vh = window.innerHeight;
      const P = Math.max(0, Math.min(1, -r.top / Math.max(1, r.height - vh)));
      const f = P * (n - 1);
      const idx = Math.min(n - 1, Math.round(f));
      if (idx !== last) {
        last = idx;
        setActive(idx);
      }
      bar.current?.style.setProperty("--P", P.toFixed(4));
      if (ritualVideo && video.current) {
        targetTime = P * (video.current.duration || 0);
        if (!vRaf) vRaf = requestAnimationFrame(seekLoop);
        return;
      }
      frames.current.forEach((el, i) => {
        if (!el || i === 0) return;
        const raw = reduced ? (i <= idx ? 1 : 0) : (f - (i - 1) - 0.2) / 0.6;
        const t = Math.max(0, Math.min(1, raw));
        el.style.setProperty("--t", t.toFixed(4));
        el.style.setProperty("--edge", (t > 0 && t < 1 ? Math.sin(t * Math.PI) : 0).toFixed(3));
      });
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(vRaf);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [n]);

  return (
    <section
      ref={section}
      id="ritual"
      className="ritual"
      style={{ ["--steps" as string]: n }}
      aria-label="O ritual do corte"
    >
      <div className="ritual-sticky">
        <div className="ritual-media">
          {ritualVideo ? (
            <video
              ref={video}
              className="ritual-video"
              src={ritualVideo}
              muted
              playsInline
              preload="auto"
              aria-hidden
            />
          ) : (
            ritual.map((s, i) => (
              <div
                key={s.titulo}
                ref={(el) => {
                  frames.current[i] = el;
                }}
                className="ritual-frame"
                style={{ zIndex: i + 1 }}
              >
                <img
                  src={s.src}
                  srcSet={s.srcSet}
                  sizes="(max-width: 767px) 100vw, 50vw"
                  alt={s.alt}
                  loading="lazy"
                  decoding="async"
                  style={{ objectPosition: s.position }}
                />
                <span className="ritual-edge" aria-hidden />
              </div>
            ))
          )}
          <div className="ritual-shade" aria-hidden />
        </div>

        <div className="ritual-copy">
          <p className="eyebrow text-silver">O ritual</p>
          <div className="ritual-count font-display" aria-hidden>
            <span className="ritual-count-n">{String(active + 1).padStart(2, "0")}</span>
            <span className="ritual-count-t">/ {String(n).padStart(2, "0")}</span>
          </div>
          <ol className="ritual-steps">
            {ritual.map((s, i) => (
              <li
                key={s.titulo}
                className={i === active ? "is-active" : ""}
                aria-current={i === active ? "step" : undefined}
              >
                <h3 className="font-display uppercase">
                  <span>{s.titulo}</span>
                </h3>
                <p>{s.texto}</p>
              </li>
            ))}
          </ol>
          <div ref={bar} className="ritual-bar" aria-hidden>
            {ritual.map((s, i) => (
              <span key={s.titulo} style={{ ["--i" as string]: i }} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
