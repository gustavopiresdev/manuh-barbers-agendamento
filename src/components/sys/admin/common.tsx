import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { AGENDA_KEYS } from "@/lib/sys/queries";
import type { AppError } from "@/lib/sys/errors";
import { cn } from "@/lib/utils";

export function PageHeader({
  eyebrow,
  title,
  text,
  actions,
}: {
  eyebrow?: string | undefined;
  title: string;
  text?: string | undefined;
  actions?: ReactNode;
}) {
  return (
    <div className="app-page mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow-gold">{eyebrow}</p>}
        <h1 className="mt-1 font-display text-3xl uppercase leading-tight md:text-4xl">{title}</h1>
        {text && <p className="mt-1 text-sm text-muted-foreground">{text}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export const selectCls =
  "h-10 rounded-md border border-input bg-[#0f1216] px-3 text-sm text-foreground focus:border-gold focus:outline-none";
export const smallInputCls =
  "h-10 w-full rounded-md border border-input bg-[#0f1216] px-3 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-gold focus:outline-none";

export function Btn({
  children,
  variant = "solid",
  className,
  ...p
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "solid" | "outline" | "ghost" | "danger";
}) {
  return (
    <button
      {...p}
      className={cn(
        "inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:h-4 [&_svg]:w-4",
        variant === "solid" && "bg-primary text-primary-foreground hover:bg-[#d4b06b]",
        variant === "outline" &&
          "border border-border bg-transparent hover:border-gold/50 hover:bg-[var(--gold-soft)]",
        variant === "ghost" && "hover:bg-secondary",
        variant === "danger" &&
          "border border-destructive/40 text-destructive hover:bg-destructive/10",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-md border border-border bg-[#0f1216] p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-9 rounded px-3 text-sm transition-colors duration-200",
            value === o.value
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Mutação com feedback visual e atualização de agenda, painel e financeiro juntos. */
export function useAction<A, R = unknown>(
  fn: (a: A) => Promise<R>,
  ok?: string | ((r: R, a: A) => string),
  extraKeys: unknown[][] = [],
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, a) => {
      if (ok) toast.success(typeof ok === "function" ? ok(r, a) : ok);
      for (const k of [...AGENDA_KEYS, ...extraKeys]) qc.invalidateQueries({ queryKey: k });
    },
    onError: (e) => toast.error((e as AppError).message),
  });
}

export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("panel p-4 md:p-5", className)}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && (
            <h2
              className="text-sm font-semibold uppercase text-muted-foreground"
              style={{ letterSpacing: "0.12em" }}
            >
              {title}
            </h2>
          )}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
