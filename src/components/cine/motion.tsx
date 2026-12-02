import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type ElementType,
  type CSSProperties,
} from "react";

const reduced = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Repeatable viewport reveals, with a generous exit boundary for uninterrupted reading. */
export function Reveal({
  as: Tag = "div",
  className = "",
  children,
  threshold = 0.2,
  style,
  id,
}: {
  id?: string;
  as?: ElementType;
  className?: string;
  children: ReactNode;
  threshold?: number;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLElement>(null);
  const [inView, setIn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) {
      setIn(true);
      return;
    }
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        if (preference.matches || el.contains(document.activeElement)) {
          visible = true;
        } else if (!e.isIntersecting) {
          visible = false;
        } else if (!visible) {
          const requiredHeight = Math.min(
            e.boundingClientRect.height * threshold,
            window.innerHeight * 0.12,
          );
          visible = e.intersectionRect.height >= requiredHeight;
        }
        setIn(visible);
      },
      { threshold: [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5, 1], rootMargin: "0px 0px -4% 0px" },
    );
    const onPreference = () => {
      if (preference.matches) setIn(true);
      else {
        visible = false;
        io.unobserve(el);
        io.observe(el);
      }
    };
    if (preference.matches) setIn(true);
    io.observe(el);
    preference.addEventListener("change", onPreference);
    return () => {
      io.disconnect();
      preference.removeEventListener("change", onPreference);
    };
  }, [threshold]);
  return (
    <Tag
      ref={ref}
      onFocusCapture={() => setIn(true)}
      className={`scroll-reveal ${className} ${inView ? "is-in" : ""}`}
      style={style}
      id={id}
    >
      {children}
    </Tag>
  );
}

/** Masked line-by-line text reveal. */
export function MaskText({
  lines,
  delay = 0,
  step = 0.12,
  porPalavra = true,
}: {
  lines: ReactNode[];
  delay?: number;
  step?: number;
  /** Textos em linha única entram palavra por palavra, com um pequeno atraso entre elas. */
  porPalavra?: boolean;
}) {
  return (
    <>
      {lines.map((l, i) => {
        const base = delay + i * step;
        if (porPalavra && typeof l === "string") {
          const palavras = l.split(" ");
          return (
            <span key={i} className="mask-line">
              <span className="mask-words">
                {palavras.map((w, j) => (
                  <span key={j} style={{ transitionDelay: `${base + j * 0.07}s` }}>
                    {w}
                    {j < palavras.length - 1 ? "\u00a0" : ""}
                  </span>
                ))}
              </span>
            </span>
          );
        }
        return (
          <span key={i} className="mask-line">
            <span style={{ transitionDelay: `${base}s` }}>{l}</span>
          </span>
        );
      })}
    </>
  );
}

/** Parallax translateY based on element position in viewport. Disabled for reduced motion / small screens. */
export function Parallax({
  speed = 0.15,
  className = "",
  children,
}: {
  speed?: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let offset = 0;
    const update = () => {
      if (preference.matches) {
        offset = 0;
        el.style.transform = "";
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.bottom < -200 || r.top > window.innerHeight + 200) return;
      const factor = window.innerWidth < 768 ? speed * 0.4 : speed;
      const center = r.top - offset + r.height / 2;
      offset = Math.max(-120, Math.min(120, (center - window.innerHeight / 2) * -factor));
      el.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        update();
      });
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    preference.addEventListener("change", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      preference.removeEventListener("change", onScroll);
    };
  }, [speed]);
  return (
    <div ref={ref} className={`will-change-transform ${className}`}>
      {children}
    </div>
  );
}

/** Subtle 3D tilt on pointer (desktop only). */
export function Tilt({
  className = "",
  children,
  max = 5,
}: {
  className?: string;
  children: ReactNode;
  max?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onMove = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || reduced()) return;
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--pointer-x", `${(x + 0.5) * 100}%`);
    el.style.setProperty("--pointer-y", `${(y + 0.5) * 100}%`);
    el.style.transform = `perspective(1200px) rotateY(${x * max}deg) rotateX(${-y * max}deg)`;
  };
  const reset = () => {
    if (ref.current) {
      ref.current.style.transform = "";
      ref.current.style.removeProperty("--pointer-x");
      ref.current.style.removeProperty("--pointer-y");
    }
  };
  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={reset}
      className={`cine-tilt transition-transform duration-700 ease-[var(--ease-out-expo)] [transform-style:preserve-3d] ${className}`}
    >
      {children}
    </div>
  );
}

/** Decorative scroll choreography only; reading and links stay in normal flow. */
export function ScrollScene({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    const update = () => {
      raf = 0;
      if (preference.matches) {
        el.style.setProperty("--scene-drift", "0px");
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) return;
      const progress = Math.max(
        0,
        Math.min(1, (window.innerHeight - rect.top) / (window.innerHeight + rect.height)),
      );
      el.style.setProperty(
        "--scene-drift",
        `${(progress - 0.5) * (window.innerWidth < 768 ? 24 : 100)}px`,
      );
      el.style.setProperty("--scene-line", `${0.25 + progress * 0.75}`);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    preference.addEventListener("change", schedule);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      preference.removeEventListener("change", schedule);
    };
  }, []);
  return (
    <div ref={ref} className={`scroll-scene ${className}`}>
      {children}
    </div>
  );
}

export function ScrollProgress() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement;
      const p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight);
      if (ref.current) ref.current.style.transform = `scaleY(${p})`;
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <div
      aria-hidden
      className="fixed right-4 top-1/2 z-40 hidden h-40 w-px -translate-y-1/2 bg-border md:block"
    >
      <div
        ref={ref}
        className="h-full w-full origin-top bg-silver"
        style={{ transform: "scaleY(0)" }}
      />
    </div>
  );
}

/** Vídeo em loop, mudo, que toca sozinho. O iPhone e alguns Androids só iniciam sozinhos se o
 *  atributo "muted" estiver no HTML, e o React não o escreve; por isso ele é colocado à mão. */
export function LoopVideo({
  src,
  poster,
  className,
  label,
  onFail,
  preguicoso = false,
}: {
  src: string;
  poster?: string;
  className?: string;
  label?: string;
  /** Só baixa e toca quando a seção aparece na tela (economiza dados no início da página). */
  preguicoso?: boolean;
  /** Chamado se o vídeo não puder ser carregado (aí a página mostra a foto no lugar). */
  onFail?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const aoFalhar = useRef(onFail);
  aoFalhar.current = onFail;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;
    v.setAttribute("muted", "");
    // o erro pode ter acontecido antes de a página montar: confere o estado atual também
    const falhou = () => aoFalhar.current?.();
    v.addEventListener("error", falhou);
    if (v.error) falhou();
    const tocar = () => {
      const tentativa = v.play();
      if (tentativa && typeof tentativa.catch === "function") tentativa.catch(() => {});
    };
    let observador: IntersectionObserver | undefined;
    if (preguicoso && "IntersectionObserver" in window) {
      v.preload = "none";
      observador = new IntersectionObserver(
        (entradas) => {
          if (entradas.some((e) => e.isIntersecting)) {
            v.preload = "auto";
            tocar();
            observador?.disconnect();
          }
        },
        { rootMargin: "200px" },
      );
      observador.observe(v);
    } else {
      tocar();
    }
    return () => {
      v.removeEventListener("error", falhou);
      observador?.disconnect();
    };
  }, [preguicoso]);
  return (
    <video
      ref={ref}
      src={src}
      poster={poster}
      loop
      playsInline
      preload={preguicoso ? "none" : "auto"}
      disablePictureInPicture
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={className}
      onError={onFail}
    />
  );
}
