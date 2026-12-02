import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Monogram } from "@/components/brand/monogram";
import { lerLinkConvite } from "@/lib/sys/convite";
import { isConfigured, isDemo, supabaseUrl } from "@/lib/sys/supabase";
import { NotConfigured } from "@/components/sys/ui";
import { barbearia } from "@/config/barbearia";

/* Chegada pelo link de convite compartilhado (WhatsApp). A página não abre nada sozinha:
   quem toca no botão é que segue para o link do Supabase. Assim a prévia do WhatsApp
   não gasta o convite antes da pessoa. */
export const Route = createFileRoute("/convite")({
  head: () => ({
    meta: [{ title: `Criar senha — ${barbearia.nome}` }, { name: "robots", content: "noindex" }],
  }),
  ssr: false,
  component: () => (isConfigured || isDemo ? <Convite /> : <NotConfigured admin />),
});

function Convite() {
  const [link] = useState(() =>
    typeof window === "undefined" ? null : lerLinkConvite(window.location.hash, supabaseUrl),
  );
  return (
    <main className="grid min-h-svh place-items-center px-4">
      <div className="app-page w-full max-w-sm">
        <Link
          to="/"
          className="mb-10 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Início
        </Link>
        <Monogram className="mb-6 h-14 w-14" />
        <p className="eyebrow-gold">Área da equipe</p>
        <h1 className="mt-2 font-display text-4xl uppercase">Criar senha</h1>
        {link ? (
          <div className="mt-6 grid gap-4 text-sm">
            <p className="text-muted-foreground">
              Toque no botão abaixo para criar a sua senha de acesso à Central. O link funciona uma
              vez só.
            </p>
            <a
              href={link}
              className="btn-cine inline-flex h-12 items-center justify-center bg-primary text-sm font-semibold uppercase text-primary-foreground"
            >
              Criar minha senha
            </a>
          </div>
        ) : (
          <p
            role="alert"
            className="mt-6 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            Este link não é válido. Peça um novo link ao proprietário.
          </p>
        )}
      </div>
    </main>
  );
}
