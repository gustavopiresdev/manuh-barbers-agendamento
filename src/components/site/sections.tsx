import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowUpRight, MapPin, Star } from "lucide-react";
import * as api from "@/lib/sys/api";
import { isConfigured, isDemo } from "@/lib/sys/supabase";
import { useSettings } from "@/lib/sys/queries";
import { money } from "@/lib/sys/format";
import { waBarbearia } from "@/lib/whatsapp";
import { barbearia } from "@/config/barbearia";
import { conteudo } from "@/config/conteudo";
import { Monogram } from "@/components/brand/monogram";
import { MaskText, Reveal } from "@/components/cine/motion";

/** Etiqueta "exemplo" — aparece só na demonstração, ao lado de conteúdo fictício. */
export const DemoTag = () => (isDemo ? <span className="demo-tag">exemplo</span> : null);

/* ---------------- Sobre o Emanuel ---------------- */
export function Sobre() {
  const s = conteudo.sobre;
  if (!s) return null;
  return (
    <section
      id="sobre"
      className="cine-section relative mx-auto max-w-[1440px] px-5 py-24 md:px-10 md:py-36"
    >
      <div className="grid items-center gap-12 md:grid-cols-12">
        <Reveal className="md:col-span-5" threshold={0.15}>
          <div className="about-photo reveal-img razor-host">
            {s.foto ? (
              <img
                src={s.foto}
                alt={`${s.nome}, ${s.titulo}`}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="about-placeholder" aria-hidden>
                <Monogram className="h-24 w-24 opacity-60" />
                {isDemo && (
                  <p className="mt-4 text-xs uppercase tracking-[0.3em] text-muted-foreground">
                    Foto do {s.nome}
                  </p>
                )}
              </div>
            )}
            <span className="razor-line" aria-hidden />
          </div>
        </Reveal>
        <Reveal className="md:col-span-6 md:col-start-7">
          <p className="eyebrow fade-up mb-5">
            Quem assina o corte <DemoTag />
          </p>
          <h2 className="section-heading font-display uppercase">
            <MaskText lines={[s.nome, <span className="text-metal">{s.titulo}</span>]} />
          </h2>
          {s.paragrafos.map((p, i) => (
            <p
              key={i}
              className="fade-up mt-5 max-w-lg text-base leading-relaxed text-muted-foreground"
              style={{ transitionDelay: `${0.15 + i * 0.08}s` }}
            >
              {p}
            </p>
          ))}
          {s.destaques.length > 0 && (
            <dl
              className="fade-up mt-10 grid grid-cols-3 gap-4 border-t border-border pt-6"
              style={{ transitionDelay: "0.35s" }}
            >
              {s.destaques.map((d) => (
                <div key={d.rotulo}>
                  <dt className="sr-only">{d.rotulo}</dt>
                  <dd className="font-display text-3xl text-gold md:text-4xl">{d.valor}</dd>
                  <dd className="mt-1 text-xs text-muted-foreground">{d.rotulo}</dd>
                </div>
              ))}
            </dl>
          )}
        </Reveal>
      </div>
    </section>
  );
}

/* ---------------- Clube de assinatura ---------------- */
export function ClubeSection() {
  const settings = useSettings();
  const plans = useQuery({
    queryKey: ["plans", "site"],
    queryFn: api.listPlans,
    enabled: isConfigured,
    staleTime: 60_000,
  });
  const list = (plans.data ?? []).filter((p) => p.active);
  if (!settings.data?.clube_ativo || !list.length) return null;
  return (
    <section
      id="clube"
      className="cine-section grain relative overflow-hidden border-t border-border bg-graphite/40 py-24 md:py-36"
    >
      <div className="relative mx-auto max-w-[1440px] px-5 md:px-10">
        <Reveal className="mb-14 md:mb-20">
          <p className="eyebrow fade-up mb-5">Clube {barbearia.nome}</p>
          <h2 className="section-heading font-display uppercase">
            <MaskText lines={["Visual em dia,", <span className="text-metal">todo mês.</span>]} />
          </h2>
          <p
            className="fade-up mt-6 max-w-md text-sm text-muted-foreground md:text-base"
            style={{ transitionDelay: "0.2s" }}
          >
            Um valor fixo por mês e você volta quando quiser, sem pensar no preço a cada corte.
          </p>
        </Reveal>
        <div className="grid gap-4 md:grid-cols-3">
          {list.map((p, i) => (
            <Reveal
              key={p.id}
              className={`club-card ${p.highlight ? "is-highlight" : ""}`}
              threshold={0.2}
            >
              <div
                className="fade-up flex h-full flex-col"
                style={{ transitionDelay: `${i * 0.08}s` }}
              >
                {p.highlight ? (
                  <p className="club-badge">Mais escolhido</p>
                ) : (
                  <p className="club-badge opacity-0">·</p>
                )}
                <h3 className="font-display text-3xl uppercase">{p.name}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{p.description}</p>
                <p className="mt-6 font-display text-5xl text-gold num">
                  {money(p.price_cents).replace(",00", "")}
                  <span className="ml-1 font-sans text-sm text-muted-foreground">/mês</span>
                </p>
                <ul className="mt-6 grid gap-2 text-sm">
                  {p.perks.map((x) => (
                    <li key={x} className="flex gap-2">
                      <span className="text-gold" aria-hidden>
                        —
                      </span>
                      {x}
                    </li>
                  ))}
                </ul>
                <a
                  href={waBarbearia(
                    `Olá! Quero saber mais sobre o ${p.name} (${money(p.price_cents)}/mês).`,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-wa="clube"
                  data-cursor="Assinar"
                  className={`club-cta mt-auto ${p.highlight ? "is-solid" : ""}`}
                >
                  Quero assinar <ArrowUpRight className="h-4 w-4" aria-hidden />
                </a>
              </div>
            </Reveal>
          ))}
        </div>
        {isDemo && (
          <p className="mt-6 text-xs text-muted-foreground">
            Planos e preços de exemplo — o Emanuel define os valores reais na central.
          </p>
        )}
      </div>
    </section>
  );
}

/* ---------------- Cartão fidelidade ---------------- */
export function FidelidadeBand() {
  const settings = useSettings();
  const s = settings.data;
  if (!s?.fidelidade_ativa) return null;
  const n = Math.min(s.fidelidade_meta, 12);
  return (
    <section className="relative border-y border-border py-16 md:py-20">
      <Reveal className="mx-auto grid max-w-[1440px] items-center gap-10 px-5 md:grid-cols-2 md:px-10">
        <div>
          <p className="eyebrow fade-up mb-4">Cartão fidelidade digital</p>
          <h2 className="font-display text-4xl uppercase leading-tight md:text-6xl">
            <MaskText
              lines={[
                `A cada ${s.fidelidade_meta} cortes,`,
                <span className="text-metal">{s.fidelidade_premio.toLowerCase()}.</span>,
              ]}
            />
          </h2>
          <p
            className="fade-up mt-5 max-w-md text-sm text-muted-foreground"
            style={{ transitionDelay: "0.2s" }}
          >
            Sem cartão de papel: cada atendimento concluído vira um selo automaticamente. Você
            acompanha pelo link da sua reserva.
          </p>
        </div>
        <div className="fade-up stamp-card" style={{ transitionDelay: "0.25s" }} aria-hidden>
          <div className="flex items-center justify-between">
            <Monogram className="h-9 w-9" />
            <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
              {barbearia.nome}
            </p>
          </div>
          <div
            className="stamp-grid mt-6"
            style={{ gridTemplateColumns: `repeat(${Math.ceil(n / 2)}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: n }, (_, i) => (
              <span
                key={i}
                style={{ ["--i" as string]: i }}
                className={i < Math.ceil(n * 0.6) ? "is-on" : ""}
              />
            ))}
          </div>
          <p className="mt-5 text-xs text-muted-foreground">Selos ilustrativos</p>
        </div>
      </Reveal>
    </section>
  );
}

/* ---------------- Avaliações ---------------- */
export function Avaliacoes() {
  const list = conteudo.avaliacoes;
  if (!list.length) return null;
  return (
    <section
      id="avaliacoes"
      className="relative mx-auto max-w-[1440px] px-5 py-24 md:px-10 md:py-32"
    >
      <Reveal className="mb-12 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="eyebrow fade-up mb-5">
            Quem já sentou na cadeira <DemoTag />
          </p>
          <h2 className="section-heading font-display uppercase">
            <MaskText lines={["O que dizem", <span className="text-metal">no Google.</span>]} />
          </h2>
        </div>
        {conteudo.googlePerfil && (
          <div className="fade-up flex flex-wrap gap-3" style={{ transitionDelay: "0.2s" }}>
            <a
              href={conteudo.googlePerfil}
              target="_blank"
              rel="noopener noreferrer"
              className="club-cta"
            >
              Ver no Google <ArrowUpRight className="h-4 w-4" aria-hidden />
            </a>
            {conteudo.googleAvaliar && (
              <a
                href={conteudo.googleAvaliar}
                target="_blank"
                rel="noopener noreferrer"
                className="club-cta is-solid"
              >
                Avaliar <Star className="h-4 w-4" aria-hidden />
              </a>
            )}
          </div>
        )}
      </Reveal>
      <div className="grid gap-4 md:grid-cols-3">
        {list.map((a, i) => (
          <Reveal key={i} as="figure" className="review-card" threshold={0.2}>
            <div className="fade-up" style={{ transitionDelay: `${i * 0.08}s` }}>
              <div className="flex gap-0.5 text-gold" aria-label={`${a.nota} de 5 estrelas`}>
                {Array.from({ length: 5 }, (_, k) => (
                  <Star
                    key={k}
                    className={`h-4 w-4 ${k < a.nota ? "fill-current" : "opacity-30"}`}
                    aria-hidden
                  />
                ))}
              </div>
              <blockquote className="mt-4 text-base leading-relaxed">“{a.texto}”</blockquote>
              <figcaption className="mt-5 text-xs text-muted-foreground">
                {a.autor}
                {a.quando ? ` · ${a.quando}` : ""}
              </figcaption>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ---------------- Mapa (carrega só quando a pessoa pede: mais leve e sem rastreio) ---------------- */
export function MapCard({ endereco }: { endereco: string }) {
  const [on, setOn] = useState(false);
  const q = encodeURIComponent(endereco);
  return (
    <div className="map-card">
      {on ? (
        <iframe
          title={`Mapa: ${endereco}`}
          src={`https://maps.google.com/maps?q=${q}&z=16&output=embed`}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          className="h-full w-full"
        />
      ) : (
        <button className="map-placeholder" onClick={() => setOn(true)} data-cursor="Mapa">
          <MapPin className="h-6 w-6 text-gold" aria-hidden />
          <span className="mt-3 text-sm">{endereco}</span>
          <span className="mt-1 text-xs text-muted-foreground">Toque para carregar o mapa</span>
        </button>
      )}
    </div>
  );
}

/* ---------------- Faixa da demonstração ---------------- */
export function DemoBar() {
  if (!isDemo) return null;
  return (
    <div className="demo-bar" role="note">
      <span className="demo-dot" aria-hidden /> Demonstração · dados de exemplo
      <button
        onClick={async () => {
          if (import.meta.env.VITE_DEMO === "1") {
            const m = await import("@/lib/sys/demo/client");
            m.resetDemo();
            window.location.reload();
          }
        }}
      >
        Restaurar
      </button>
    </div>
  );
}
