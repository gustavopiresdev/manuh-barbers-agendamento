import { useEffect, useRef, useState } from "react";
import { Monogram } from "@/components/brand/monogram";

/* Cerimônia de reserva: a navalha corta a tela, a poeira de ouro explode a partir do corte
   e o monograma desce como um selo. Não bloqueia nada (só decoração) e dura ~2,6 s. */
export function Ceremony({ label = "Reservado" }: { label?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(true);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setOn(false);
      return;
    }
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    const end = window.setTimeout(() => setOn(false), 2900);
    if (!cv || !ctx) return () => window.clearTimeout(end);

    const dpr = Math.min(window.devicePixelRatio, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    cv.width = W * dpr;
    cv.height = H * dpr;
    ctx.scale(dpr, dpr);

    type P = {
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      life: number;
      max: number;
      tw: number;
    };
    const ps: P[] = [];
    const cy = H / 2;
    const burst = (n: number, delay: number) =>
      window.setTimeout(() => {
        for (let i = 0; i < n; i++) {
          const x = Math.random() * W;
          const up = Math.random() < 0.5 ? -1 : 1;
          ps.push({
            x,
            y: cy + (Math.random() - 0.5) * 6,
            vx: (Math.random() - 0.5) * 2.2,
            vy: up * (1.5 + Math.random() * 6.5),
            r: 0.6 + Math.random() * 2.2,
            life: 0,
            max: 70 + Math.random() * 80,
            tw: Math.random() * 6,
          });
        }
      }, delay);
    const timers = [burst(W < 600 ? 140 : 260, 520), burst(W < 600 ? 60 : 120, 760)];

    let raf = 0;
    const loop = () => {
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i]!;
        p.life++;
        p.vy += 0.06;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        const k = 1 - p.life / p.max;
        if (k <= 0) {
          ps.splice(i, 1);
          continue;
        }
        const a = k * (0.55 + 0.45 * Math.sin(p.life * 0.3 + p.tw));
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3);
        g.addColorStop(0, `rgba(255, 240, 200, ${a})`);
        g.addColorStop(0.4, `rgba(226, 187, 114, ${a * 0.6})`);
        g.addColorStop(1, "rgba(198, 161, 91, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      window.clearTimeout(end);
      timers.forEach((t) => window.clearTimeout(t));
      cancelAnimationFrame(raf);
    };
  }, []);

  if (!on) return null;
  return (
    <div className="ceremony" aria-hidden>
      <div className="ceremony-veil" />
      <div className="ceremony-blade" />
      <canvas ref={canvas} className="ceremony-dust" />
      <div className="ceremony-seal">
        <span className="ceremony-ring" />
        <Monogram className="ceremony-mark" />
        <span className="ceremony-label">{label}</span>
      </div>
    </div>
  );
}
