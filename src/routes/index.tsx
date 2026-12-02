import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Reveal,
  MaskText,
  Parallax,
  Tilt,
  ScrollProgress,
  ScrollScene,
  LoopVideo,
} from "@/components/cine/motion";
import { barbearia, linkAgendar } from "@/config/barbearia";
import { useHours, useServices, useSettings } from "@/lib/sys/queries";
import { money } from "@/lib/sys/format";
import { WHATSAPP_EXIBICAO, waBarbearia } from "@/lib/whatsapp";
import { Button } from "@/components/ui/button";
import { Menu, X, ArrowUpRight } from "lucide-react";
import { BrandLockup, Monogram } from "@/components/brand/monogram";
import {
  CurtainLinks,
  Experience,
  HoverPreview,
  Intro,
  ScrubText,
  introBootScript,
  introDelay,
} from "@/components/cine/experience";
import { GoldMarkSection } from "@/components/cine/gold-mark";
import { Ritual } from "@/components/cine/ritual";
import { BeforeAfterSection } from "@/components/cine/before-after";
import {
  Avaliacoes,
  ClubeSection,
  DemoBar,
  FidelidadeBand,
  MapCard,
  Sobre,
} from "@/components/site/sections";
import { conteudo } from "@/config/conteudo";
import { EditorialGallery } from "@/components/cine/editorial-gallery";
import {
  barboterapiaVideo,
  heroPhoto,
  heroVideo,
  servicePhotos,
  storyPhoto,
  storyVideo,
} from "@/config/photography";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Manuhbarbers — Seu estilo. Sua assinatura." },
      {
        name: "description",
        content:
          "Forma, textura e personalidade. Conheça os cortes, degradês e cuidados com a barba da Manuhbarbers e escolha seu próximo visual.",
      },
      { property: "og:title", content: "Manuhbarbers — Seu estilo. Sua assinatura." },
      {
        property: "og:description",
        content:
          "Forma, textura e personalidade. Cortes e barba com a identidade Manuhbarbers. Seu estilo. Sua assinatura.",
      },
      { property: "og:type", content: "website" },
      { property: "og:locale", content: "pt_BR" },
      { property: "og:site_name", content: barbearia.nome },
      { property: "og:image", content: abs("/og.jpg") },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: `${barbearia.nome} — Seu estilo. Sua assinatura.` },
      ...(barbearia.siteUrl ? [{ property: "og:url", content: barbearia.siteUrl }] : []),
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: abs("/og.jpg") },
    ],
    links: barbearia.siteUrl ? [{ rel: "canonical", href: `${barbearia.siteUrl}/` }] : [],
    scripts: [
      { children: introBootScript },
      { type: "application/ld+json", children: JSON.stringify(localBusiness()) },
    ],
  }),
  component: Index,
});

/** URL absoluta quando o endereço do site estiver configurado (exigência das prévias de link). */
function abs(path: string) {
  return barbearia.siteUrl ? `${barbearia.siteUrl}${path}` : path;
}

/** Dados estruturados para o Google (perfil local). Só inclui o que está preenchido de verdade. */
function localBusiness() {
  const dias: Record<string, string[]> = {
    "Segunda a Sexta": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    Sábado: ["Saturday"],
    Domingo: ["Sunday"],
  };
  const horarios = barbearia.horarios.flatMap((h) => {
    const m = /^(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})$/.exec(h.hora.trim());
    const dayOfWeek = dias[h.dia];
    return m && dayOfWeek
      ? [{ "@type": "OpeningHoursSpecification", dayOfWeek, opens: m[1], closes: m[2] }]
      : [];
  });
  return {
    "@context": "https://schema.org",
    "@type": "BarberShop",
    name: barbearia.nome,
    description: "Barbearia em Barreirinhas-MA: corte masculino, degradê, barba e acabamento.",
    telephone: `+${barbearia.whatsapp}`,
    image: abs("/og.jpg"),
    ...(barbearia.siteUrl ? { url: barbearia.siteUrl } : {}),
    address: {
      "@type": "PostalAddress",
      ...(barbearia.endereco ? { streetAddress: barbearia.endereco } : {}),
      addressLocality: barbearia.cidade,
      addressRegion: barbearia.uf,
      addressCountry: "BR",
    },
    ...(barbearia.instagram ? { sameAs: [barbearia.instagram] } : {}),
    ...(horarios.length ? { openingHoursSpecification: horarios } : {}),
  };
}

const mapsLink = (endereco: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(endereco)}`;

/* Dados ao vivo do sistema (quando conectado). Sem conexão, a página usa src/config/barbearia.ts. */
/** Destino dos botões "Agendar": sempre o fluxo /agendar (ou o link externo configurado). Igual no servidor e no navegador. */
const useBookHref = () => linkAgendar();
const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
function useShop() {
  const settings = useSettings();
  const services = useServices();
  const hours = useHours();
  const st = settings.data;
  const live = (services.data ?? []).filter((x) => x.active);
  const servicos = live.length
    ? live.map((x) => ({ nome: x.name, descricao: x.description, preco: money(x.price_cents) }))
    : barbearia.servicos;
  let horarios = barbearia.horarios;
  if (hours.data?.some((h) => !h.closed)) {
    const label = (w: number) => {
      const h = hours.data!.find((x) => x.weekday === w);
      return !h || h.closed ? "Fechado" : `${h.opens?.slice(0, 5)}–${h.closes?.slice(0, 5)}`;
    };
    const order = [1, 2, 3, 4, 5, 6, 0];
    const groups: { de: number; ate: number; hora: string }[] = [];
    for (const w of order) {
      const last = groups.at(-1);
      if (last && last.hora === label(w)) last.ate = w;
      else groups.push({ de: w, ate: w, hora: label(w) });
    }
    horarios = groups.map((g) => ({
      dia: g.de === g.ate ? DIAS[g.de]! : `${DIAS[g.de]} a ${DIAS[g.ate]}`,
      hora: g.hora,
    }));
  }
  return {
    servicos,
    horarios,
    endereco: st?.endereco || barbearia.endereco,
    instagram: st?.instagram || barbearia.instagram,
    wa: waBarbearia(barbearia.mensagemWhatsapp) || null,
  };
}

const isExternal = (h: string) => h.startsWith("http");

function CTA({
  children,
  variant = "solid",
  href,
}: {
  children: React.ReactNode;
  variant?: "solid" | "ghost";
  href?: string;
}) {
  const book = useBookHref();
  const h = href ?? book;
  const base =
    "group inline-grid h-auto min-h-12 max-w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-5 whitespace-normal px-6 py-4 text-xs font-semibold uppercase leading-relaxed shadow-none transition-colors duration-300";
  return (
    <Button asChild variant={variant === "solid" ? "cine" : "cineGhost"} className={base}>
      <a
        href={h}
        data-magnetic="0.22"
        data-cursor={h === book ? "Agendar" : h.includes("wa.me") ? "WhatsApp" : undefined}
        {...(isExternal(h) ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      >
        <span>{children}</span>
        <ArrowUpRight
          aria-hidden
          className="transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
        />
      </a>
    </Button>
  );
}

function Nav() {
  const book = useBookHref();
  const clube = Boolean(useSettings().data?.clube_ativo);
  const [solid, setSolid] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-700 ${solid ? "bg-background/80 py-3 backdrop-blur-md" : "py-6"}`}
    >
      <div className="mx-auto grid max-w-[1500px] grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 sm:flex sm:justify-between md:px-10">
        <a
          href="#top"
          aria-label={`${barbearia.nome} — início`}
          className="brand-mark min-w-0 font-display text-base uppercase sm:text-xl"
        >
          <BrandLockup name={barbearia.nome} size="h-8 w-8 sm:h-10 sm:w-10" />
        </a>
        <nav className="hidden shrink-0 gap-10 text-xs uppercase text-muted-foreground lg:flex">
          {[
            ["Galeria", "#galeria"],
            ["Serviços", "#servicos"],
            ...(conteudo.sobre ? [["Sobre", "#sobre"]] : []),
            ...(clube ? [["Clube", "#clube"]] : []),
            ["Contato", "#agendar"],
          ].map(([l, h]) => (
            <a key={h} href={h} className="nav-link transition-colors hover:text-foreground">
              {l}
            </a>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <Button asChild variant="cineGhost" className="h-10 px-4 text-xs uppercase">
            <a href={book} data-magnetic="0.3">
              Agendar <ArrowUpRight aria-hidden />
            </a>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X /> : <Menu />}
          </Button>
        </div>
      </div>
      {menuOpen && (
        <nav
          id="mobile-navigation"
          aria-label="Navegação"
          className="border-t border-border bg-background px-5 py-6 lg:hidden"
        >
          {[
            ["Galeria", "#galeria"],
            ["Serviços", "#servicos"],
            ...(conteudo.sobre ? [["Sobre", "#sobre"]] : []),
            ...(clube ? [["Clube", "#clube"]] : []),
            ["Contato", "#agendar"],
          ].map(([label, href]) => (
            <a
              key={href}
              href={href}
              className="block py-3 font-display text-2xl uppercase focus-visible:outline focus-visible:outline-silver"
              onClick={() => setMenuOpen(false)}
            >
              {label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}

function Hero() {
  const [ready, setReady] = useState(false);
  const [heroVideoFalhou, setHeroVideoFalhou] = useState(false);
  useEffect(() => {
    let raf = 0;
    const t = window.setTimeout(() => {
      raf = requestAnimationFrame(() => setReady(true));
    }, introDelay());
    return () => {
      window.clearTimeout(t);
      cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <section
      id="top"
      data-exit
      className={`hero-section grain relative overflow-hidden ${ready ? "is-in" : ""}`}
    >
      <div className="hero-media absolute inset-y-0 right-0">
        <div className="hero-img-in h-full w-full">
          {heroVideo && !heroVideoFalhou ? (
            <LoopVideo
              src={heroVideo}
              className="hero-portrait media-video absolute inset-0 h-full w-full object-cover"
              onFail={() => setHeroVideoFalhou(true)}
            />
          ) : (
            <img
              src={heroPhoto.src}
              srcSet={heroPhoto.srcSet}
              sizes="(max-width: 767px) 100vw, 76vw"
              alt={heroPhoto.alt}
              width={heroPhoto.width}
              height={heroPhoto.height}
              fetchPriority="high"
              className="hero-portrait h-full w-full object-cover"
            />
          )}
        </div>
        <div className="hero-photo-shade absolute inset-0" />
        <div className="hero-light pointer-events-none absolute inset-0" />
      </div>
      <div className="hero-content relative z-10 mx-auto flex h-full max-w-[1500px] flex-col justify-end px-5 pb-10 pt-24 md:justify-center md:px-10 md:pb-12">
        <p className="eyebrow fade-up mb-5 text-silver" style={{ transitionDelay: "0.1s" }}>
          Barbearia · Estilo · Identidade
        </p>
        <p
          className="fade-up mb-4 font-display text-xl uppercase text-silver md:text-2xl"
          style={{ transitionDelay: "0.15s" }}
        >
          {barbearia.nome}
        </p>
        <h1 className="hero-heading min-w-0 font-display uppercase">
          <MaskText
            delay={0.18}
            step={0.09}
            lines={[
              "Seu estilo.",
              <span className="text-metal">Sua</span>,
              <span className="text-metal">assinatura.</span>,
            ]}
          />
        </h1>
        <p
          className="fade-up mt-5 max-w-sm text-sm leading-relaxed text-silver md:text-base"
          style={{ transitionDelay: "0.4s" }}
        >
          Precisão nos detalhes. Personalidade em cada corte.
        </p>
        <div
          className="fade-up mt-7 grid gap-3 self-start sm:flex sm:flex-wrap"
          style={{ transitionDelay: "0.5s" }}
        >
          <CTA>Agendar meu horário</CTA>
          <CTA variant="ghost" href="#galeria">
            Explorar a barbearia
          </CTA>
        </div>
      </div>
      <p className="absolute bottom-8 right-10 hidden text-xs uppercase text-silver lg:block">
        Manuhbarbers / Cortes reais
      </p>
    </section>
  );
}

const palavras = ["Corte", "Degradê", "Barba", "Navalha", "Acabamento", "Ritual"];

function Faixa({ duplicada = false }: { duplicada?: boolean }) {
  return (
    <div
      aria-hidden={duplicada || undefined}
      className={`flex shrink-0 items-center ${duplicada ? "marquee-dup" : ""}`}
    >
      {palavras.map((w) => (
        <span key={w} className="flex items-center">
          <span className="px-7 font-display text-3xl uppercase leading-[1.25] tracking-[0.08em] text-steel md:px-12 md:text-5xl">
            {w}
          </span>
          <span aria-hidden className="h-1.5 w-1.5 rotate-45 bg-silver/60" />
        </span>
      ))}
    </div>
  );
}

function Marquee() {
  return (
    <Reveal className="fade-up overflow-hidden border-y border-border py-6 md:py-9">
      <div
        className="marquee"
        data-velocity
        role="group"
        aria-label="Corte, Degradê, Barba, Navalha, Acabamento, Ritual"
        title="Passe o mouse para pausar"
      >
        <div className="marquee-track">
          <Faixa />
          <Faixa duplicada />
        </div>
      </div>
    </Reveal>
  );
}

function Servicos() {
  const shop = useShop();
  const book = useBookHref();
  const [barboVideoFalhou, setBarboVideoFalhou] = useState(false);
  return (
    <section
      id="servicos"
      className="cine-section grain relative overflow-hidden bg-graphite/60 py-20 md:py-32"
    >
      <div
        aria-hidden
        className="scene-number pointer-events-none absolute -left-4 top-10 font-display text-[40vw] leading-none text-foreground/[0.025] md:text-[26vw]"
      >
        03
      </div>
      <div className="relative mx-auto grid max-w-[1500px] gap-16 px-5 md:grid-cols-12 md:px-10">
        <Reveal className="md:col-span-4 md:sticky md:top-32 md:self-start">
          <p className="fade-up mb-6 text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
            02 / Serviços
          </p>
          <h2 className="min-w-0 font-display text-5xl uppercase leading-[1.12] sm:text-6xl md:text-5xl lg:text-6xl xl:text-7xl">
            <MaskText
              lines={[
                "Cuidado",
                <span className="font-serif normal-case italic text-silver">à altura.</span>,
              ]}
            />
          </h2>
          {barboterapiaVideo && !barboVideoFalhou && (
            <figure
              className="fade-up mt-10 w-[170px] md:w-[190px]"
              style={{ transitionDelay: "0.3s" }}
            >
              <div className="shadow-depth relative aspect-[9/16] overflow-hidden">
                <LoopVideo
                  src={barboterapiaVideo}
                  label="Barboterapia"
                  className="absolute inset-0 h-full w-full object-cover"
                  onFail={() => setBarboVideoFalhou(true)}
                  preguicoso
                />
              </div>
              <figcaption className="mt-3 text-[11px] uppercase tracking-[0.3em] text-muted-foreground">
                Barboterapia
              </figcaption>
            </figure>
          )}
          <div className="fade-up mt-10" style={{ transitionDelay: "0.4s" }}>
            <CTA>Agendar</CTA>
          </div>
        </Reveal>
        <HoverPreview photos={servicePhotos} className="md:col-span-7 md:col-start-6">
          {(bind) => (
            <ul>
              {shop.servicos.map((s, i) => (
                <Reveal as="li" key={s.nome} className="service-row group relative">
                  <div
                    className="draw-line h-px w-full bg-gradient-to-r from-silver/50 via-steel/30 to-transparent"
                    style={{ transitionDelay: `${i * 0.08}s` }}
                  />
                  <a
                    href={`${book}${book.startsWith("/") ? `?servico=${encodeURIComponent(s.nome)}` : ""}`}
                    data-cursor="Agendar"
                    aria-label={`Agendar ${s.nome}`}
                    {...bind(i)}
                    className="service-link fade-up items-baseline gap-3 py-8 transition-transform duration-700 ease-[var(--ease-out-expo)] md:gap-6 md:group-hover:translate-x-3"
                    style={{ transitionDelay: `${0.1 + i * 0.08}s` }}
                  >
                    <span className="font-display text-sm text-steel">0{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <h3 className="service-title break-words font-display text-2xl uppercase leading-snug sm:text-3xl lg:text-4xl">
                        {s.nome}
                      </h3>
                      <span className="mt-2 block text-sm leading-relaxed text-muted-foreground">
                        {s.descricao}
                      </span>
                    </div>
                    {s.preco && (
                      <span className="shrink-0 whitespace-nowrap font-serif text-xl italic text-ice md:text-2xl">
                        {s.preco}
                      </span>
                    )}
                  </a>
                </Reveal>
              ))}
              <li aria-hidden className="h-px w-full bg-border" />
            </ul>
          )}
        </HoverPreview>
      </div>
    </section>
  );
}

function Filosofia() {
  const [storyVideoFalhou, setStoryVideoFalhou] = useState(false);
  return (
    <section
      id="filosofia"
      className="relative mx-auto max-w-[1500px] overflow-hidden px-5 py-32 md:px-10 md:py-48"
    >
      <div className="grid items-center gap-16 md:grid-cols-12">
        <Reveal className="relative md:col-span-5" threshold={0.1}>
          <Parallax speed={0.08} className="razor-host">
            <Tilt max={3}>
              <div className="reveal-img shadow-depth relative aspect-[4/5] overflow-hidden">
                {storyVideo && !storyVideoFalhou ? (
                  <LoopVideo
                    src={storyVideo}
                    label={storyPhoto.alt}
                    className="media-video h-full w-full object-cover"
                    onFail={() => setStoryVideoFalhou(true)}
                    preguicoso
                  />
                ) : (
                  <img
                    src={storyPhoto.src}
                    alt={storyPhoto.alt}
                    width={storyPhoto.width}
                    height={storyPhoto.height}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
            </Tilt>
            <span className="razor-line" aria-hidden />
          </Parallax>
          <p className="fade-up mt-5 text-xs text-muted-foreground">
            Contorno, proporção e identidade. Manuhbarbers.
          </p>
        </Reveal>
        <Reveal className="md:col-span-6 md:col-start-7">
          <p className="fade-up mb-6 text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
            03 / Essência
          </p>
          <h2 className="philosophy-heading font-display text-5xl uppercase leading-[1.15] lg:text-7xl">
            <MaskText
              lines={["Não é só", "um corte.", <span className="text-metal">É presença.</span>]}
            />
          </h2>
          <ScrubText
            className="mt-8 max-w-xl text-xl leading-relaxed text-foreground md:text-2xl"
            text="O degradê que acompanha a forma do rosto. A barba que define o perfil. O volume que encontra seu lugar. Nosso olhar está na harmonia do conjunto."
          />
          <div className="mt-10 grid gap-8 sm:grid-cols-2">
            {[
              [
                "Identidade",
                "O melhor corte não muda quem você é. Dá forma ao que você quer expressar.",
              ],
              [
                "Equilíbrio",
                "Comprimento, volume e contorno conversam entre si. Nenhum detalhe existe sozinho.",
              ],
              [
                "Precisão",
                "Uma linha bem definida. Uma transição quase imperceptível. A diferença está no olhar atento.",
              ],
              [
                "Presença",
                "Mais do que seguir uma referência, encontrar um visual em que você se reconheça.",
              ],
            ].map(([t, d], i) => (
              <Reveal key={t} className="value-reveal">
                <div className="draw-line mb-4 h-px w-10 bg-silver" />
                <div className="fade-up" style={{ transitionDelay: `${i * 0.08}s` }}>
                  <h3 className="font-display text-xl uppercase tracking-wider">{t}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

function Agendar() {
  const shop = useShop();
  const temHorario = shop.horarios.some((h) => h.hora);

  return (
    <section
      id="agendar"
      className="booking-section grain relative overflow-hidden border-t border-border pb-24 md:pb-0"
    >
      <Reveal className="relative mx-auto max-w-[1500px] px-5 py-32 text-center md:px-10 md:py-48">
        <p className="fade-up mb-8 text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
          04 / Seu próximo corte
        </p>
        <h2 className="min-w-0 font-display text-5xl uppercase leading-[1.12] sm:text-[4rem] md:text-[5rem] lg:text-[6rem] xl:text-[8rem]">
          <MaskText lines={["Seu próximo", <span className="text-metal">capítulo.</span>]} />
        </h2>
        <p className="fade-up mx-auto mt-6 max-w-md text-sm leading-relaxed text-muted-foreground">
          Um novo corte. A mesma personalidade. Escolha o cuidado que combina com você.
        </p>
        <div
          className="fade-up mt-8 grid justify-center gap-3 sm:flex"
          style={{ transitionDelay: "0.5s" }}
        >
          <CTA>Agendar meu horário</CTA>
          <CTA
            variant="ghost"
            href={waBarbearia(`Olá! Tenho uma dúvida sobre os serviços da ${barbearia.nome}.`)}
          >
            Tirar dúvidas no WhatsApp
          </CTA>
        </div>

        <div
          className="fade-up mx-auto mt-24 grid max-w-4xl gap-10 border-t border-border pt-12 text-left sm:grid-cols-3"
          style={{ transitionDelay: "0.7s" }}
        >
          <div>
            <h3 className="mb-3 text-[11px] uppercase tracking-[0.3em] text-steel">Onde estamos</h3>
            {shop.endereco ? (
              <>
                <p className="text-sm text-foreground/80">{shop.endereco}</p>
                <a
                  className="mt-3 inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.2em] text-silver underline-offset-4 hover:underline"
                  href={mapsLink(shop.endereco)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Como chegar <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
                </a>
              </>
            ) : (
              <p className="text-sm text-foreground/80">
                {barbearia.cidade} · {barbearia.uf}
                <span className="mt-1 block text-muted-foreground">
                  Peça a localização pelo WhatsApp.
                </span>
              </p>
            )}
          </div>
          {temHorario ? (
            <div>
              <h3 className="mb-3 text-[11px] uppercase tracking-[0.3em] text-steel">Horários</h3>
              <ul className="space-y-1 text-sm text-foreground/80">
                {shop.horarios
                  .filter((h) => h.hora)
                  .map((h) => (
                    <li key={h.dia} className="flex justify-between gap-4">
                      <span>{h.dia}</span>
                      <span className="num text-muted-foreground">{h.hora}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ) : (
            <div>
              <h3 className="mb-3 text-[11px] uppercase tracking-[0.3em] text-steel">Horários</h3>
              <p className="text-sm text-foreground/80">
                Consulte pelo WhatsApp ou veja os horários livres ao agendar.
              </p>
            </div>
          )}
          <div>
            <h3 className="mb-3 text-[11px] uppercase tracking-[0.3em] text-steel">Contato</h3>
            <p className="text-sm text-foreground/80">
              {shop.wa ? (
                <a
                  className="underline-offset-4 hover:underline"
                  href={shop.wa}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-wa="barbearia"
                >
                  WhatsApp <span className="num text-muted-foreground">{WHATSAPP_EXIBICAO}</span>
                </a>
              ) : (
                "WhatsApp a definir"
              )}
            </p>
            {shop.instagram && (
              <a
                className="mt-1 block text-sm text-foreground/80 underline-offset-4 hover:underline"
                href={shop.instagram}
                target="_blank"
                rel="noopener noreferrer"
              >
                Instagram
              </a>
            )}
          </div>
        </div>
        {shop.endereco && (
          <div
            className="fade-up mx-auto mt-10 max-w-4xl text-left"
            style={{ transitionDelay: "0.8s" }}
          >
            <MapCard endereco={shop.endereco} />
          </div>
        )}
      </Reveal>
      <div className="wordmark" data-scrub data-scrub-start="1" data-scrub-end="page" aria-hidden>
        <span className="wordmark-outline">{barbearia.nome}</span>
        <span className="wordmark-fill">{barbearia.nome}</span>
      </div>
      <footer className="relative flex flex-col items-center justify-between gap-3 border-t border-border px-5 py-8 text-[10px] uppercase tracking-[0.3em] text-muted-foreground md:flex-row md:px-10">
        <span className="inline-flex items-center gap-3">
          <Monogram className="h-6 w-6" />
          {barbearia.nome}
        </span>
        {/* Só navegação: a proteção da central está no login (/entrar), na guarda de /admin e no RLS do banco. */}
        <a
          href="/entrar"
          rel="nofollow"
          className="inline-flex items-center py-3.5 md:-my-3.5 decoration-silver/60 underline-offset-[6px] transition-colors duration-300 hover:text-foreground hover:underline focus-visible:text-foreground focus-visible:underline active:text-silver"
        >
          Área do proprietário
        </a>
        <a
          href="/privacidade"
          className="inline-flex items-center py-3.5 underline-offset-[6px] transition-colors duration-300 hover:text-foreground hover:underline md:-my-3.5"
        >
          Privacidade
        </a>
        <span>© {new Date().getFullYear()}</span>
      </footer>
    </section>
  );
}

function MobileBookBar() {
  const book = useBookHref();
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > window.innerHeight * 0.8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <div
      className={`fixed inset-x-4 bottom-4 z-50 transition-all duration-700 md:hidden ${show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-24 opacity-0"}`}
    >
      <a
        href={book}
        tabIndex={show ? 0 : -1}
        aria-hidden={!show}
        className="block bg-primary py-4 text-center text-xs font-semibold uppercase text-primary-foreground shadow-depth"
      >
        Agendar meu horário
      </a>
    </div>
  );
}

function Index() {
  return (
    <main>
      <Intro />
      <Experience />
      <CurtainLinks />
      <Nav />
      <ScrollProgress />
      <Hero />
      <Marquee />
      <GoldMarkSection />
      <ScrollScene>
        <EditorialGallery />
      </ScrollScene>
      <BeforeAfterSection />
      <Ritual />
      <ScrollScene>
        <Servicos />
      </ScrollScene>
      <ClubeSection />
      <FidelidadeBand />
      <Sobre />
      <Avaliacoes />
      <ScrollScene>
        <Filosofia />
      </ScrollScene>
      <ScrollScene>
        <Agendar />
      </ScrollScene>
      <MobileBookBar />
      <DemoBar />
    </main>
  );
}
