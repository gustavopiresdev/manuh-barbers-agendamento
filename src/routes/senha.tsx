import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { Monogram } from "@/components/brand/monogram";
import * as api from "@/lib/sys/api";
import { isConfigured } from "@/lib/sys/supabase";
import { useSession } from "@/lib/sys/auth";
import type { AppError } from "@/lib/sys/errors";
import { Field, NotConfigured, Spinner, inputCls } from "@/components/sys/ui";
import { barbearia } from "@/config/barbearia";

/* Chegada pelo link de convite ou de recuperação: o Supabase cria a sessão a partir do link
   (o token nunca passa pelo nosso código) e aqui a pessoa define a própria senha. */
export const Route = createFileRoute("/senha")({
  head: () => ({
    meta: [{ title: `Criar senha — ${barbearia.nome}` }, { name: "robots", content: "noindex" }],
  }),
  ssr: false,
  component: () => (isConfigured ? <Senha /> : <NotConfigured admin />),
});

function Senha() {
  const session = useSession();
  const nav = useNavigate();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [confirmou, setConfirmou] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linkError =
    typeof window !== "undefined" &&
    /error_code=|error=/.test(window.location.hash + window.location.search);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!confirmou) return setError("Confirme que esta é a sua conta antes de salvar.");
    if (pw.length < 8) return setError("A senha precisa ter pelo menos 8 caracteres.");
    if (pw !== pw2) return setError("As duas senhas não são iguais.");
    setBusy(true);
    try {
      await api.setPassword(pw);
      nav({ to: "/admin" });
    } catch (err) {
      setError((err as AppError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-svh place-items-center px-4">
      <div className="app-page w-full max-w-sm">
        <Link
          to="/entrar"
          className="mb-10 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Entrar
        </Link>
        <Monogram className="mb-6 h-14 w-14" />
        <p className="eyebrow-gold">Área da equipe</p>
        <h1 className="mt-2 font-display text-4xl uppercase">Criar senha</h1>
        {session === undefined ? (
          <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner /> Conferindo o link…
          </p>
        ) : !session ? (
          <div className="mt-6 grid gap-3 text-sm">
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive"
            >
              {linkError
                ? "Este link expirou ou já foi usado."
                : "Abra esta página pelo link de convite que você recebeu."}
            </p>
            <p className="text-muted-foreground">
              Peça ao proprietário um novo link, ou use “Esqueci minha senha” na tela de entrada.
            </p>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-8 grid gap-4" noValidate>
            <div className="rounded-md border border-border bg-card px-3 py-3 text-sm">
              <p className="text-muted-foreground">A senha será criada para a conta:</p>
              <p className="mt-1 break-all font-semibold" data-testid="conta-senha">
                {session.user.email}
              </p>
              <button
                type="button"
                className="mt-2 text-xs text-gold underline"
                onClick={async () => {
                  await api.signOut();
                  nav({ to: "/entrar" });
                }}
              >
                Não é esta conta? Sair
              </button>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={confirmou}
                onChange={(e) => setConfirmou(e.target.checked)}
              />
              <span>Confirmo que esta é a minha conta e que a senha é só minha.</span>
            </label>
            <Field
              label="Nova senha"
              htmlFor="pw1"
              hint="Pelo menos 8 caracteres. Use uma senha só sua."
            >
              <div className="relative">
                <input
                  id="pw1"
                  className={inputCls}
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                />
                <button
                  type="button"
                  className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center text-muted-foreground"
                  aria-label={show ? "Ocultar senha" : "Mostrar senha"}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            <Field label="Repita a senha" htmlFor="pw2">
              <input
                id="pw2"
                className={inputCls}
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={pw2}
                onChange={(e) => setPw2(e.target.value)}
              />
            </Field>
            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            )}
            <button
              disabled={busy || !confirmou}
              className="btn-cine mt-2 inline-flex h-12 items-center justify-center gap-2 bg-primary text-sm font-semibold uppercase text-primary-foreground disabled:opacity-60"
            >
              {busy ? (
                <>
                  <Spinner /> Salvando…
                </>
              ) : (
                "Salvar senha e entrar"
              )}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
