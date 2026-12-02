import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  ShieldOff,
  UserRound,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import * as api from "@/lib/sys/api";
import { useIsOwner } from "@/lib/sys/auth";
import { useBarbers, useServices, useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, fmtDateTime } from "@/lib/sys/time";
import { formatPhone, maskPhone, money, phoneDigitsOk } from "@/lib/sys/format";
import type { Customer } from "@/lib/sys/types";
import {
  Confirm,
  EmptyState,
  ErrorState,
  Field,
  Skeleton,
  Spinner,
  StatusChip,
} from "@/components/sys/ui";
import { Btn, PageHeader, smallInputCls, useAction } from "@/components/sys/admin/common";
import { NewAppointmentDialog } from "@/components/sys/admin/appointment";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/clientes")({ component: Clientes });
const SIZE = 30;

function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

function Clientes() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const dq = useDebounced(q);
  useEffect(() => setPage(0), [dq]);
  const list = useQuery({
    queryKey: ["customers", dq, page],
    queryFn: () => api.searchCustomers(dq, page, SIZE),
    placeholderData: keepPreviousData,
  });
  const [open, setOpen] = useState<Customer | null>(null);
  const [creating, setCreating] = useState(false);
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / SIZE));

  return (
    <div>
      <PageHeader
        eyebrow="Clientes"
        title="Clientes"
        text={list.data ? `${list.data.total} cadastrados` : undefined}
        actions={
          <Btn onClick={() => setCreating(true)}>
            <Plus /> Novo cliente
          </Btn>
        }
      />
      <div className="relative mb-4 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          className={cn(smallInputCls, "h-11 pl-9")}
          placeholder="Buscar por nome ou telefone"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Buscar clientes"
        />
      </div>
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <Skeleton className="h-80" />
      ) : !list.data?.rows.length ? (
        <EmptyState
          icon={<UserRound className="h-5 w-5" />}
          title={dq ? "Nenhum cliente encontrado" : "Nenhum cliente ainda"}
          text={
            dq
              ? "Tente outro nome ou parte do telefone."
              : "Clientes entram aqui ao reservar pelo site ou quando a equipe agenda."
          }
        />
      ) : (
        <div className="panel app-page overflow-hidden">
          <ul className="divide-y divide-border">
            {list.data.rows.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => setOpen(c)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-secondary"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-secondary font-display text-gold">
                    {c.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="text-xs text-muted-foreground">{formatPhone(c.phone)}</span>
                  </span>
                  {c.notes && (
                    <span className="hidden text-xs text-muted-foreground md:inline">
                      tem observação
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-border px-4 py-2 text-sm">
              <Btn variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <ChevronLeft /> Anterior
              </Btn>
              <span className="text-muted-foreground num">
                {page + 1} / {pages}
              </span>
              <Btn variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>
                Próxima <ChevronRight />
              </Btn>
            </div>
          )}
        </div>
      )}
      <CustomerSheet c={open} onClose={() => setOpen(null)} onChanged={(c) => setOpen(c)} />
      <CustomerForm open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function CustomerForm({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  useEffect(() => {
    if (open) {
      setName("");
      setPhone("");
      setEmail("");
      setNotes("");
    }
  }, [open]);
  const digits = phone.replace(/\D/g, "");
  const act = useAction(
    () =>
      api.createCustomer({
        name: name.trim(),
        phone: digits ? "55" + digits : null,
        email: email.trim() || null,
        notes,
      }),
    "Cliente cadastrado.",
    [["customers"]],
  );
  const ok = name.trim().length >= 2 && (!digits || phoneDigitsOk(phone));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Novo cliente</DialogTitle>
          <DialogDescription>Guarde só o necessário para o atendimento.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Nome" htmlFor="c-name">
            <input
              id="c-name"
              className={smallInputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
            />
          </Field>
          <Field
            label="Telefone"
            htmlFor="c-phone"
            error={digits && !phoneDigitsOk(phone) ? "Telefone com DDD." : null}
          >
            <input
              id="c-phone"
              type="tel"
              className={smallInputCls}
              value={phone}
              onChange={(e) => setPhone(maskPhone(e.target.value))}
            />
          </Field>
          <Field label="E-mail (opcional)" htmlFor="c-email">
            <input
              id="c-email"
              type="email"
              className={smallInputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={120}
            />
          </Field>
          <Field label="Observação interna" htmlFor="c-notes">
            <textarea
              id="c-notes"
              className={`${smallInputCls} h-20 py-2`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
            />
          </Field>
          <Btn
            disabled={!ok || act.isPending}
            onClick={() => act.mutate(undefined, { onSuccess: () => onOpenChange(false) })}
          >
            {act.isPending && <Spinner />} Salvar
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CustomerSheet({
  c,
  onClose,
  onChanged,
}: {
  c: Customer | null;
  onClose: () => void;
  onChanged: (c: Customer | null) => void;
}) {
  const owner = useIsOwner();
  const settings = useSettings();
  const services = useServices();
  const barbers = useBarbers();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [booking, setBooking] = useState(false);
  const [anon, setAnon] = useState(false);
  useEffect(() => {
    if (c) {
      setName(c.name);
      setPhone(c.phone ? maskPhone(c.phone.replace(/^55/, "")) : "");
      setEmail(c.email ?? "");
      setNotes(c.notes);
    }
  }, [c]);
  const hist = useQuery({
    queryKey: ["customer_appts", c?.id],
    queryFn: () => api.customerAppointments(c!.id),
    enabled: !!c,
  });
  const digits = phone.replace(/\D/g, "");
  const save = useAction(
    () =>
      api.updateCustomer(c!.id, {
        name: name.trim(),
        phone: digits ? "55" + digits : null,
        email: email.trim() || null,
        notes,
      }),
    "Cliente atualizado.",
    [["customers"]],
  );
  const anonymize = useAction(
    () => api.anonymizeCustomer(c!.id),
    "Dados pessoais removidos (LGPD).",
    [["customers"]],
  );
  if (!c)
    return (
      <Sheet open={false} onOpenChange={() => onClose()}>
        <SheetContent />
      </Sheet>
    );
  const rows = hist.data ?? [];
  const now = new Date();
  const future = rows
    .filter((a) => new Date(a.starts_at) >= now && ["pendente", "confirmado"].includes(a.status))
    .reverse();
  const past = rows.filter((a) => !future.includes(a));
  const count = (s: string) => rows.filter((a) => a.status === s).length;
  const dirty =
    name !== c.name ||
    notes !== c.notes ||
    (email || null) !== c.email ||
    (digits ? "55" + digits : null) !== c.phone;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto border-border bg-popover sm:max-w-md"
      >
        <SheetHeader className="text-left">
          <SheetTitle className="font-display text-2xl uppercase">{c.name}</SheetTitle>
          <SheetDescription>
            Cliente desde {fmtDateTime(c.created_at, tz).slice(0, 10)}
          </SheetDescription>
        </SheetHeader>
        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          {[
            ["Visitas", count("concluido")],
            ["Cancel.", count("cancelado")],
            ["Faltas", count("falta")],
          ].map(([k, v]) => (
            <div key={k} className="rounded-md border border-border py-2">
              <p className="num text-xl font-semibold">{v}</p>
              <p className="text-[11px] text-muted-foreground">{k}</p>
            </div>
          ))}
        </div>
        <LoyaltyCard customer={c.id} />
        <div className="mt-5 grid gap-3">
          <Field label="Nome" htmlFor="cs-name">
            <input
              id="cs-name"
              className={smallInputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
            />
          </Field>
          <Field label="Telefone" htmlFor="cs-phone">
            <input
              id="cs-phone"
              type="tel"
              className={smallInputCls}
              value={phone}
              onChange={(e) => setPhone(maskPhone(e.target.value))}
            />
          </Field>
          <Field label="E-mail" htmlFor="cs-email">
            <input
              id="cs-email"
              type="email"
              className={smallInputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Observação interna (só equipe)" htmlFor="cs-notes">
            <textarea
              id="cs-notes"
              className={`${smallInputCls} h-20 py-2`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
            />
          </Field>
          <div className="flex gap-2">
            <Btn
              disabled={
                !dirty ||
                save.isPending ||
                name.trim().length < 2 ||
                (!!digits && !phoneDigitsOk(phone))
              }
              onClick={() =>
                save.mutate(undefined, {
                  onSuccess: () =>
                    onChanged({
                      ...c,
                      name: name.trim(),
                      notes,
                      email: email || null,
                      phone: digits ? "55" + digits : null,
                    }),
                })
              }
            >
              Salvar
            </Btn>
            <Btn variant="outline" onClick={() => setBooking(true)}>
              <CalendarPlus /> Agendar
            </Btn>
          </div>
        </div>

        <section className="mt-6">
          <p className="mb-2 text-xs uppercase text-muted-foreground">Próximos</p>
          {hist.isLoading ? (
            <Skeleton className="h-16" />
          ) : future.length ? (
            <History
              rows={future}
              tz={tz}
              services={services.data ?? []}
              barbers={barbers.data ?? []}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum.</p>
          )}
          <p className="mb-2 mt-5 text-xs uppercase text-muted-foreground">Histórico</p>
          {hist.isLoading ? (
            <Skeleton className="h-24" />
          ) : past.length ? (
            <History
              rows={past}
              tz={tz}
              services={services.data ?? []}
              barbers={barbers.data ?? []}
            />
          ) : (
            <p className="text-sm text-muted-foreground">Sem visitas anteriores.</p>
          )}
        </section>

        {owner && (
          <section className="mt-8 border-t border-border pt-5">
            <p className="text-sm font-medium">Privacidade (LGPD)</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Remove nome, telefone, e-mail e observações. O histórico financeiro permanece, sem
              dados pessoais.
            </p>
            <Btn variant="danger" className="mt-3" onClick={() => setAnon(true)}>
              <ShieldOff /> Anonimizar cliente
            </Btn>
          </section>
        )}
        <Confirm
          open={anon}
          onOpenChange={setAnon}
          title="Anonimizar este cliente?"
          text="Os dados pessoais serão apagados de forma permanente. Reservas futuras precisam ser canceladas antes."
          destructive
          confirmLabel="Anonimizar"
          onConfirm={() => {
            anonymize.mutate(undefined, { onSuccess: () => onChanged(null) });
            setAnon(false);
          }}
        />
        <NewAppointmentDialog
          open={booking}
          onOpenChange={setBooking}
          preset={{ customer: { id: c.id, name: c.name } }}
        />
      </SheetContent>
    </Sheet>
  );
}

function History({
  rows,
  tz,
  services,
  barbers,
}: {
  rows: api.Appointment[];
  tz: string;
  services: { id: string; name: string }[];
  barbers: { id: string; name: string }[];
}) {
  return (
    <ul className="grid gap-1.5">
      {rows.slice(0, 30).map((a) => (
        <li
          key={a.id}
          className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
        >
          <span className="min-w-0">
            <span className="block truncate">
              {services.find((s) => s.id === a.service_id)?.name} ·{" "}
              {barbers.find((b) => b.id === a.barber_id)?.name}
            </span>
            <span className="text-xs text-muted-foreground">
              {fmtDateTime(a.starts_at, tz)} · {money(a.price_cents)}
            </span>
          </span>
          <StatusChip status={a.status} />
        </li>
      ))}
    </ul>
  );
}

/* Cartão fidelidade digital: selos = atendimentos concluídos desde o último prêmio. */
function LoyaltyCard({ customer }: { customer: string }) {
  const q = useQuery({
    queryKey: ["loyalty", customer],
    queryFn: () => api.staffLoyalty(customer),
  });
  const subs = useQuery({
    queryKey: ["subscriptions"],
    queryFn: api.listSubscriptions,
    retry: false,
  });
  const redeem = useAction(() => api.redeemLoyalty(customer), "Prêmio entregue. Cartão zerado.", [
    ["loyalty", customer],
  ]);
  const sub = (subs.data ?? []).find((s) => s.customer_id === customer && s.status !== "cancelada");
  const l = q.data;
  return (
    <div className="mt-4 grid gap-2">
      {sub && (
        <div className="flex items-center gap-2 rounded-md border border-gold/40 bg-[var(--gold-soft)] px-3 py-2 text-sm">
          <span className="text-gold">♛</span> Assinante {sub.plan?.name}
          {sub.status === "pausada" && (
            <span className="text-xs text-muted-foreground">(pausada)</span>
          )}
        </div>
      )}
      {l?.ativo && (
        <div className="loyalty-card">
          <div className="flex items-center justify-between">
            <p
              className="text-xs uppercase text-muted-foreground"
              style={{ letterSpacing: "0.12em" }}
            >
              Cartão fidelidade
            </p>
            <p className="num text-xs text-muted-foreground">
              {Math.min(l.selos, l.meta)}/{l.meta}
            </p>
          </div>
          <div
            className="loyalty-stamps mt-2"
            style={{ gridTemplateColumns: `repeat(${Math.min(l.meta, 10)}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: l.meta }, (_, i) => (
              <span key={i} className={i < l.selos ? "is-on" : ""} aria-hidden />
            ))}
          </div>
          {l.pode_resgatar ? (
            <button
              className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-md bg-primary text-sm font-medium text-primary-foreground"
              disabled={redeem.isPending}
              onClick={() => redeem.mutate(undefined)}
            >
              Entregar prêmio: {l.premio}
            </button>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">
              Faltam {Math.max(0, l.meta - l.selos)} para: {l.premio}
              {l.resgates ? ` · ${l.resgates} prêmio(s) já entregue(s)` : ""}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
