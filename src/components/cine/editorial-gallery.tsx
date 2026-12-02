import { useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Expand } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { portfolioStories } from "@/config/photography";
import { linkAgendar } from "@/config/barbearia";
import { MaskText, Reveal, Tilt } from "./motion";

export function EditorialGallery() {
  const [selected, setSelected] = useState<number | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const photo = selected === null ? undefined : portfolioStories[selected];
  const total = portfolioStories.length;
  const move = (d: number) => setSelected((c) => (c === null ? null : (c + d + total) % total));
  const href = linkAgendar();
  const external = href.startsWith("http");

  return (
    <section
      id="galeria"
      className="cine-section relative mx-auto max-w-[1440px] px-5 py-20 md:px-10 md:py-32"
    >
      <Reveal className="portfolio-intro mb-20 md:mb-32">
        <p className="eyebrow fade-up mb-6">Portfólio • Identidade • Precisão</p>
        <h2 className="section-heading font-display uppercase">
          <MaskText
            lines={["Mais que um corte.", <span className="text-metal">Uma assinatura.</span>]}
          />
        </h2>
        <div className="portfolio-intro-foot mt-10 md:mt-14">
          <p
            className="fade-up max-w-md text-base leading-relaxed text-muted-foreground"
            style={{ transitionDelay: "0.2s" }}
          >
            Cada detalhe comunica. Do desenho do degradê à textura dos fios, do contorno da barba à
            proporção do conjunto, o resultado está na precisão de cada escolha.
          </p>
          <a href="#story-1" className="portfolio-cue fade-up" style={{ transitionDelay: "0.35s" }}>
            <span className="font-display text-steel">0{total}</span>
            <span className="text-xs uppercase text-muted-foreground">composições</span>
            <ArrowDown size={14} aria-hidden className="scroll-cue" />
          </a>
        </div>
      </Reveal>

      <div className="portfolio-stories">
        {portfolioStories.map((s, i) => (
          <Reveal
            as="article"
            id={`story-${i + 1}`}
            key={s.src}
            className={`story ${s.layout}`}
            threshold={0.12}
          >
            <div className="story-media razor-host">
              <Tilt max={2.5}>
                <Button
                  variant="photo"
                  className="story-photo reveal-img relative block h-full w-full overflow-hidden p-0"
                  aria-label={`Ampliar foto: ${s.title}`}
                  data-cursor="Ver"
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    setSelected(i);
                  }}
                >
                  <img
                    src={s.src}
                    alt={s.alt}
                    width={s.width}
                    height={s.height}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                    style={{ objectPosition: s.position }}
                  />
                  <span className="photo-expand absolute bottom-4 right-4 grid size-10 place-items-center bg-background/80 backdrop-blur-sm">
                    <Expand size={16} aria-hidden />
                  </span>
                </Button>
              </Tilt>
              <span className="razor-line" aria-hidden />
            </div>
            <div className="story-copy">
              <span className="story-number font-display fade-up" aria-hidden>
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="draw-line story-rule" aria-hidden />
              <h3 className="font-display text-3xl uppercase leading-[1.1] md:text-5xl">
                <MaskText lines={[s.title]} />
              </h3>
              <p
                className="fade-up mt-5 max-w-sm text-sm leading-relaxed text-muted-foreground md:text-base"
                style={{ transitionDelay: "0.15s" }}
              >
                {s.text}
              </p>
              <ul
                className="story-tags fade-up mt-6"
                style={{ transitionDelay: "0.25s" }}
                aria-label="Características"
              >
                {s.tags.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          </Reveal>
        ))}
      </div>

      <Reveal className="portfolio-cta mt-24 md:mt-36">
        <h3 className="cta-heading font-display text-4xl uppercase leading-[1.15] md:text-6xl">
          <MaskText
            lines={["Seu próximo visual", <span className="text-metal">começa aqui.</span>]}
          />
        </h3>
        <div className="fade-up flex flex-col gap-6" style={{ transitionDelay: "0.2s" }}>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground md:text-base">
            Encontre o estilo que combina com você e converse com a barbearia para conhecer os
            serviços e agendar seu horário.
          </p>
          <Button asChild variant="cine" className="w-fit max-w-full">
            <a
              href={href}
              data-magnetic="0.22"
              data-cursor="Agendar"
              {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            >
              AGENDAR MEU HORÁRIO <ArrowUpRight size={16} aria-hidden />
            </a>
          </Button>
        </div>
      </Reveal>

      <Dialog
        open={selected !== null}
        onOpenChange={(o) => {
          if (!o) setSelected(null);
        }}
      >
        {photo && (
          <DialogContent
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              opener.current?.focus();
            }}
            className="z-[70] w-[calc(100%-2rem)] max-w-4xl border-0 bg-background p-4 pt-12 sm:rounded-none"
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") move(-1);
              if (e.key === "ArrowRight") move(1);
            }}
          >
            <DialogTitle className="sr-only">{photo.title}</DialogTitle>
            <DialogDescription className="sr-only">
              Fotografia real de um trabalho da Manuhbarbers.
            </DialogDescription>
            <img
              src={photo.src}
              alt={photo.alt}
              className="mx-auto max-h-[72svh] w-full object-contain"
            />
            <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Foto anterior"
                onClick={() => move(-1)}
              >
                <ArrowLeft />
              </Button>
              <p className="min-w-0 text-center text-sm">
                {photo.title}
                <span className="ml-3 text-muted-foreground">
                  {(selected ?? 0) + 1} / {total}
                </span>
              </p>
              <Button variant="ghost" size="icon" aria-label="Próxima foto" onClick={() => move(1)}>
                <ArrowRight />
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
