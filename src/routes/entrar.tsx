import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Monogram } from "@/components/brand/monogram";
import * as api from "@/lib/sys/api";
import { isConfigured, isDemo } from "@/lib/sys/supabase";
import { useSession } from "@/lib/sys/auth";
import type { AppError } from "@/lib/sys/errors";
import { Field, NotConfigured, Spinner, inputCls } from "@/components/sys/ui";
import { barbearia } from "@/config/barbearia";

export const Route = createFileRoute("/entrar")({
  head: () => ({
    meta: [{ title: `Entrar — ${barbearia.nome}` }, { name: "robots", content: "noindex" }],
  }),
  ssr: false,
  component: () => (isConfigured ? <Login /> : <NotConfigured admin />),
});

function Login() {
  const nav = useNavigate();
  const session = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const forgot = async () => {
    setError(null);
    setInfo(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))
      return setError("Digite seu e-mail acima e toque de novo em “Esqueci minha senha”.");
    setBusy(true);
    try {
      await api.requestPasswordReset(email.trim());
      // mesma resposta exista ou não a conta: não revela quem tem acesso
      setInfo("Se este e-mail tiver acesso, você vai receber um link para criar uma nova senha.");
    } catch (err) {
      setError((err as AppError).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (session) nav({ to: "/admin" });
  }, [session, nav]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email || !password) return setError("Informe e-mail e senha.");
    setBusy(true);
    try {
      await api.signIn(email.trim(), password);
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
          to="/"
          className="mb-10 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> {barbearia.nome}
        </Link>
        <Monogram className="mb-6 h-14 w-14" />
        <p className="eyebrow-gold">Área da equipe</p>
        <h1 className="mt-2 font-display text-4xl uppercase">Central</h1>
        {isDemo && (
          <p className="mt-6 rounded-md border border-dashed border-amber-400/60 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
            Demonstração: entre com qualquer e-mail e senha. Use um e-mail com “barbeiro” para ver a
            visão do barbeiro.
          </p>
        )}
        <form onSubmit={submit} className="mt-8 grid gap-4" noValidate>
          <Field label="E-mail" htmlFor="l-email">
            <input
              id="l-email"
              className={inputCls}
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Senha" htmlFor="l-pass">
            <input
              id="l-pass"
              className={inputCls}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
            disabled={busy}
            className="btn-cine mt-2 inline-flex h-12 items-center justify-center gap-2 bg-primary text-sm font-semibold uppercase text-primary-foreground disabled:opacity-60"
          >
            {busy ? (
              <>
                <Spinner /> Entrando…
              </>
            ) : (
              "Entrar"
            )}
          </button>
        </form>
        <button
          type="button"
          onClick={forgot}
          disabled={busy}
          className="mt-4 min-h-10 text-sm text-gold underline-offset-4 hover:underline"
        >
          Esqueci minha senha
        </button>
        {info && (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            {info}
          </p>
        )}
        <p className="mt-6 text-xs text-muted-foreground">
          Acesso restrito. Colaboradores recebem o acesso pelo convite do proprietário.
        </p>
      </div>
    </main>
  );
}
