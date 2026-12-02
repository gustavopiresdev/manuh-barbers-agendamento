import { createFileRoute, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  CircleHelp,
  Cog,
  Crown,
  FileBarChart,
  HandCoins,
  Hourglass,
  LayoutGrid,
  LogOut,
  Package,
  RotateCcw,
  Scissors,
  Ticket,
  UserCog,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Toaster } from "@/components/ui/sonner";
import { isConfigured } from "@/lib/sys/supabase";
import { useAgendaAoVivo } from "@/lib/sys/realtime";
import { BrandLockup } from "@/components/brand/monogram";
import { DemoBar } from "@/components/site/sections";
import { MeProvider, useSession, useSignOut, useStaff } from "@/lib/sys/auth";
import { ErrorState, NotConfigured, Skeleton } from "@/components/sys/ui";
import { useSettings } from "@/lib/sys/queries";
import { barbearia } from "@/config/barbearia";
import type { Staff } from "@/lib/sys/types";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [{ title: `Central — ${barbearia.nome}` }, { name: "robots", content: "noindex" }],
  }),
  ssr: false,
  component: () => (isConfigured ? <Guard /> : <NotConfigured admin />),
});

type NavItem = {
  to: string;
  label: string;
  short?: string;
  icon: typeof BarChart3;
  exact?: boolean;
  owner: boolean;
  /** só para quem é barbeiro (o dono tem a visão completa em Remuneração) */
  barberOnly?: boolean;
  /** some se o proprietário não liberou a permissão correspondente */
  perm?: "ganhos";
  group: "Operação" | "Crescimento" | "Gestão";
};
const NAV: NavItem[] = [
  { to: "/admin", label: "Painel", icon: BarChart3, exact: true, owner: false, group: "Operação" },
  {
    to: "/admin/perfil",
    label: "Minha área",
    short: "Minha área",
    icon: UserRound,
    owner: false,
    barberOnly: true,
    group: "Operação",
  },
  { to: "/admin/agenda", label: "Agenda", icon: CalendarDays, owner: false, group: "Operação" },
  { to: "/admin/clientes", label: "Clientes", icon: Users, owner: false, group: "Operação" },
  {
    to: "/admin/espera",
    label: "Lista de espera",
    short: "Espera",
    icon: Hourglass,
    owner: false,
    group: "Operação",
  },
  {
    to: "/admin/ganhos",
    label: "Meus ganhos",
    short: "Ganhos",
    icon: HandCoins,
    owner: false,
    barberOnly: true,
    perm: "ganhos",
    group: "Operação",
  },
  {
    to: "/admin/clube",
    label: "Clube de assinatura",
    short: "Clube",
    icon: Crown,
    owner: true,
    group: "Crescimento",
  },
  {
    to: "/admin/cupons",
    label: "Cupons",
    icon: Ticket,
    owner: true,
    group: "Crescimento",
  },
  {
    to: "/admin/retorno",
    label: "Aviso de retorno",
    short: "Retorno",
    icon: RotateCcw,
    owner: true,
    group: "Crescimento",
  },
  { to: "/admin/financeiro", label: "Financeiro", icon: Wallet, owner: true, group: "Gestão" },
  {
    to: "/admin/remuneracao",
    label: "Remuneração",
    icon: HandCoins,
    owner: true,
    group: "Gestão",
  },
  {
    to: "/admin/relatorio",
    label: "Relatório mensal",
    short: "Relatório",
    icon: FileBarChart,
    owner: true,
    group: "Gestão",
  },
  { to: "/admin/estoque", label: "Estoque", icon: Package, owner: true, group: "Gestão" },
  { to: "/admin/colaboradores", label: "Equipe", icon: UserCog, owner: true, group: "Gestão" },
  {
    to: "/admin/equipe",
    label: "Serviços e profissionais",
    short: "Serviços",
    icon: Scissors,
    owner: true,
    group: "Gestão",
  },
  {
    to: "/admin/configuracoes",
    label: "Configurações",
    short: "Ajustes",
    icon: Cog,
    owner: true,
    group: "Gestão",
  },
  {
    to: "/admin/ajuda",
    label: "Ajuda",
    short: "Ajuda",
    icon: CircleHelp,
    owner: false,
    group: "Gestão",
  },
];
const GROUPS = ["Operação", "Crescimento", "Gestão"] as const;

/* A proteção real está no banco (RLS + funções). Esta guarda só evita mostrar telas a quem não tem acesso. */
function Guard() {
  const nav = useNavigate();
  const session = useSession();
  const me = useStaff(session);
  const signOut = useSignOut();
  useEffect(() => {
    if (session === null) nav({ to: "/entrar" });
  }, [session, nav]);

  if (session === undefined || (session && me.isLoading))
    return (
      <div className="mx-auto grid max-w-5xl gap-4 p-6">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-40" />
      </div>
    );
  if (!session) return null;
  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  if (me.data && (me.data.disabled_at || me.data.ended_at)) {
    // o banco já bloqueia tudo; aqui só explicamos o que aconteceu
    return (
      <div className="mx-auto max-w-md px-6 py-24 text-center">
        <h1 className="font-display text-3xl uppercase">Acesso desativado</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {me.data.ended_at
            ? "Seu vínculo com a equipe foi encerrado pelo proprietário."
            : "O proprietário desativou o seu acesso por enquanto. Fale com ele para reativar."}
        </p>
        <button onClick={() => signOut()} className="mt-6 text-sm text-gold">
          Sair
        </button>
      </div>
    );
  }
  if (!me.data) {
    return (
      <div className="mx-auto max-w-md px-6 py-24 text-center">
        <h1 className="font-display text-3xl uppercase">Sem acesso</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Este login ainda não foi vinculado à equipe. Peça ao proprietário para liberar o seu
          acesso em Configurações.
        </p>
        <button onClick={() => signOut()} className="mt-6 text-sm text-gold">
          Sair
        </button>
      </div>
    );
  }
  return (
    <MeProvider me={me.data}>
      <Layout me={me.data} email={session.user.email ?? ""} onSignOut={signOut} />
    </MeProvider>
  );
}

function Layout({ me, email, onSignOut }: { me: Staff; email: string; onSignOut: () => void }) {
  const settings = useSettings();
  useAgendaAoVivo(true);
  const items = NAV.filter(
    (i) =>
      (!i.owner || me.role === "dono") &&
      (!i.barberOnly || me.role === "barbeiro") &&
      (i.perm !== "ganhos" || me.perm_ganhos !== false),
  );
  const primary = items.slice(0, items.length > 5 ? 3 : items.length);
  const rest = items.slice(primary.length);
  const [more, setMore] = useState(false);
  return (
    <>
      <Toaster position="top-right" richColors closeButton />
      <DemoBar />
      <div className="min-h-svh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-svh flex-col border-r border-border bg-[#0d1014] lg:flex">
          <div className="px-6 pb-6 pt-7">
            <BrandLockup
              name={settings.data?.nome ?? barbearia.nome}
              size="h-8 w-8"
              className="font-display text-xl uppercase"
            />
            <p className="eyebrow-gold mt-1">Central</p>
          </div>
          <nav className="admin-nav grid gap-4 overflow-y-auto px-3" aria-label="Central">
            {GROUPS.map((g) => {
              const list = items.filter((i) => i.group === g);
              if (!list.length) return null;
              return (
                <div key={g} className="grid gap-1">
                  <p
                    className="px-3 pb-1 text-[10px] uppercase text-muted-foreground/70"
                    style={{ letterSpacing: "0.16em" }}
                  >
                    {g}
                  </p>
                  {list.map((i) => (
                    <Link
                      key={i.to}
                      to={i.to}
                      activeOptions={{ exact: !!i.exact }}
                      className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <i.icon className="h-4 w-4" /> {i.label}
                    </Link>
                  ))}
                </div>
              );
            })}
          </nav>
          <div className="mt-auto border-t border-border p-4">
            <p className="truncate text-sm">{me.display_name || email}</p>
            <p className="text-xs text-muted-foreground">
              {me.role === "dono" ? "Proprietário" : "Barbeiro"}
            </p>
            <button
              onClick={onSignOut}
              className="mt-3 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <LogOut className="h-3.5 w-3.5" /> Sair
            </button>
          </div>
        </aside>

        <div className="min-w-0 pb-24 lg:pb-0">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border px-4 lg:hidden">
            <BrandLockup
              name={settings.data?.nome ?? barbearia.nome}
              size="h-7 w-7"
              className="font-display text-lg uppercase"
            />
            <button
              onClick={onSignOut}
              className="grid h-10 w-10 place-items-center rounded-full hover:bg-secondary"
              aria-label="Sair"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </header>
          <main className="mx-auto max-w-[1400px] px-4 py-6 md:px-8 md:py-8">
            <Outlet />
          </main>
        </div>

        {/* navegação inferior no celular: alcance com o polegar */}
        <nav
          className="bottom-nav fixed inset-x-0 bottom-0 z-40 grid border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
          style={{
            gridTemplateColumns: `repeat(${primary.length + (rest.length ? 1 : 0)}, minmax(0, 1fr))`,
          }}
          aria-label="Central"
        >
          {primary.map((i) => (
            <Link
              key={i.to}
              to={i.to}
              activeOptions={{ exact: !!i.exact }}
              className="flex flex-col items-center gap-1 py-2.5 text-[10px] text-muted-foreground"
            >
              <i.icon className="h-5 w-5" /> {i.short ?? i.label}
            </Link>
          ))}
          {rest.length > 0 && (
            <button
              onClick={() => setMore(true)}
              className="flex flex-col items-center gap-1 py-2.5 text-[10px] text-muted-foreground"
              aria-haspopup="dialog"
            >
              <LayoutGrid className="h-5 w-5" /> Mais
            </button>
          )}
        </nav>
        <Sheet open={more} onOpenChange={setMore}>
          <SheetContent
            side="bottom"
            className="rounded-t-2xl border-border bg-popover pb-[max(20px,env(safe-area-inset-bottom))]"
          >
            <SheetHeader className="text-left">
              <SheetTitle className="font-display text-xl uppercase">Central</SheetTitle>
              <SheetDescription>Todas as áreas</SheetDescription>
            </SheetHeader>
            <div className="more-grid mt-4 grid grid-cols-3 gap-2">
              {rest.map((i) => (
                <Link
                  key={i.to}
                  to={i.to}
                  onClick={() => setMore(false)}
                  className="flex flex-col items-center gap-2 rounded-xl border border-border px-2 py-4 text-center text-xs text-muted-foreground"
                >
                  <i.icon className="h-5 w-5 text-gold" /> {i.short ?? i.label}
                </Link>
              ))}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
