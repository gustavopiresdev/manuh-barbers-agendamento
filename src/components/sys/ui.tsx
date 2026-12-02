import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Inbox, Loader2, MessageCircle, PlugZap, RotateCcw } from "lucide-react";
import { WHATSAPP_EXIBICAO, waBarbearia } from "@/lib/whatsapp";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { STATUS_LABEL, type Status } from "@/lib/sys/types";
import { cn } from "@/lib/utils";

export function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setR(m.matches);
    on();
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);
  return r;
}

/** Número que sobe suavemente até o valor (sem animação com redução de movimento). */
export function AnimatedNumber({
  value,
  format = (n) => Math.round(n).toLocaleString("pt-BR"),
  duration = 700,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
}) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduced) {
      setShown(value);
      from.current = value;
      return;
    }
    const start = performance.now(),
      a = from.current,
      b = value;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / duration),
        e = 1 - Math.pow(1 - k, 3);
      setShown(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced, duration]);
  return <span className="num">{format(shown)}</span>;
}

export const StatusChip = ({ status }: { status: Status }) => (
  <span className={cn("st-chip", `st-${status}`)}>{STATUS_LABEL[status]}</span>
);

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

export function EmptyState({
  title,
  text,
  action,
  icon,
}: {
  title: string;
  text?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="app-page flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-[var(--gold-soft)] text-gold">
        {icon ?? <Inbox className="h-5 w-5" />}
      </div>
      <p className="font-medium">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted-foreground">{text}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = (error as Error)?.message ?? "Não foi possível carregar.";
  return (
    <div role="alert" className="app-page flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-destructive/15 text-destructive">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <p className="max-w-sm text-sm">{msg}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCcw /> Tentar de novo
        </Button>
      )}
    </div>
  );
}

export function NotConfigured({ admin = false }: { admin?: boolean }) {
  return (
    <div className="mx-auto max-w-lg px-6 py-20 text-center">
      <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full bg-[var(--gold-soft)] text-gold">
        <PlugZap />
      </div>
      <h1 className="font-display text-3xl uppercase">Agenda em preparação</h1>
      <p className="mt-3 text-sm text-muted-foreground">
        {admin
          ? "Conecte o Supabase definindo VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no ambiente de build. O passo a passo está em SISTEMA.md."
          : "O agendamento online com horários em tempo real ainda não foi ativado. Você pode falar direto com a barbearia pelo WhatsApp."}
      </p>
      {!admin && (
        <div className="mt-6 flex justify-center">
          <WhatsAppLink texto="Olá! Quero falar sobre um agendamento na Manuhbarbers." showNumber />
        </div>
      )}
      <a
        href="/"
        className="mt-6 inline-block text-sm text-gold underline-offset-4 hover:underline"
      >
        Voltar ao início
      </a>
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-4 w-4 animate-spin", className)} aria-hidden />;
}

export function Confirm({
  open,
  onOpenChange,
  title,
  text,
  confirmLabel = "Confirmar",
  destructive = false,
  onConfirm,
  children,
  confirmDisabled = false,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  text?: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
  confirmDisabled?: boolean;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="border-border bg-popover">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {text && <AlertDialogDescription>{text}</AlertDialogDescription>}
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>Voltar</AlertDialogCancel>
          <AlertDialogAction
            disabled={confirmDisabled}
            className={destructive ? "bg-destructive text-white hover:bg-destructive/90" : ""}
            onClick={onConfirm}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  error?: string | null;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <label
        htmlFor={htmlFor}
        className="text-xs font-medium uppercase text-muted-foreground tracking-wide-x"
        style={{ letterSpacing: "0.12em" }}
      >
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export const inputCls =
  "h-12 w-full rounded-md border border-input bg-[#0f1216] px-3.5 text-base text-foreground placeholder:text-muted-foreground/70 transition-colors duration-200 focus:border-gold focus:outline-none focus-visible:outline-none focus:ring-2 focus:ring-[rgb(198_161_91/0.25)] disabled:opacity-60";

/** Link real para o WhatsApp oficial da barbearia, com mensagem opcional de contexto. */
export function WhatsAppLink({
  texto,
  children = "Falar no WhatsApp",
  className,
  showNumber = false,
}: {
  texto?: string | null | undefined;
  children?: ReactNode;
  className?: string;
  showNumber?: boolean;
}) {
  const href = waBarbearia(texto);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-wa="barbearia"
      className={cn(
        "inline-flex min-h-12 items-center justify-center gap-2 border border-border px-5 text-sm transition-colors hover:border-gold/50 hover:bg-[var(--gold-soft)]",
        className,
      )}
    >
      <MessageCircle className="h-4 w-4" aria-hidden /> {children}
      {showNumber && <span className="text-muted-foreground num">{WHATSAPP_EXIBICAO}</span>}
    </a>
  );
}
