import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarClock,
  Check,
  CircleDollarSign,
  MessageCircle,
  RotateCcw,
  Trash2,
  UserX,
  X,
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
import { useIsOwner, useMe } from "@/lib/sys/auth";
import { useBarberServices, useBarbers, useServices, useSettings } from "@/lib/sys/queries";
import {
  DEFAULT_TZ,
  addDays,
  dayKey,
  fmtDayLong,
  fmtDateTime,
  fmtTime,
  hhmm,
  todayKey,
  zoned,
} from "@/lib/sys/time";
import { centsToInput, formatPhone, maskPhone, money, parseMoney } from "@/lib/sys/format";
import { msgParaCliente, waCliente } from "@/lib/whatsapp";
import {
  BLOCK_LABEL,
  METHOD_LABEL,
  type Appointment,
  type BlockKind,
  type PayMethod,
} from "@/lib/sys/types";
import { Confirm, Field, Spinner, StatusChip } from "@/components/sys/ui";
import { Btn, selectCls, smallInputCls, useAction } from "./common";

/* ---------------- detalhes do agendamento ---------------- */
export function AppointmentSheet({
  appt,
  onClose,
}: {
  appt: Appointment | null;
  onClose: () => void;
}) {
  const owner = useIsOwner();
  const settings = useSettings();
  const services = useServices();
  const barbers = useBarbers();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const [confirm, setConfirm] = useState<null | "cancelar" | "remover" | "falta">(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [moving, setMoving] = useState(false);
  const [paying, setPaying] = useState(false);
  useEffect(() => {
    setNote(appt?.internal_note ?? "");
    setMoving(false);
    setReason("");
  }, [appt?.id, appt?.internal_note]);

  const pays = useQuery({
    queryKey: ["payments", "appt", appt?.id],
    queryFn: () => api.paymentsFor([appt!.id]),
    enabled: !!appt && owner,
  });
  const status = useAction(
    ({ id, s, r }: { id: string; s: Appointment["status"]; r?: string }) =>
      api.setStatus(id, s, r ?? ""),
    "Agendamento atualizado.",
  );
  const del = useAction((id: string) => api.deleteAppointment(id), "Agendamento removido.");
  const sinal = useAction(
    ({ id, paid }: { id: string; paid: boolean }) => api.setDeposit(id, paid),
    (_r, a) => (a.paid ? "Sinal marcado como recebido." : "Sinal desmarcado."),
  );
  const saveNote = useAction(
    ({ id, n }: { id: string; n: string }) => api.updateNote(id, n),
    "Observação salva.",
  );

  if (!appt)
    return (
      <Sheet open={false} onOpenChange={() => onClose()}>
        <SheetContent />
      </Sheet>
    );
  const svc = services.data?.find((s) => s.id === appt.service_id);
  // reserva com mais de um serviço: lista todos, na ordem em que foram escolhidos
  const itens = [...(appt.items ?? [])].sort((a, b) => a.ordem - b.ordem);
  const bar = barbers.data?.find((b) => b.id === appt.barber_id);
  const started = new Date(appt.starts_at) <= new Date();
  const paid = (pays.data ?? [])
    .filter((p) => !p.voided_at)
    .reduce((a, p) => a + p.amount_cents, 0);
  const phone = appt.customer?.phone;
  // Mensagem coerente com a situação real do agendamento (não diz "confirmado" se não está)
  const waHref = waCliente(
    phone,
    msgParaCliente({
      nome: appt.customer?.name,
      servico: svc?.name,
      barbeiro: bar?.name,
      data: fmtDayLong(dayKey(appt.starts_at, tz)),
      hora: fmtTime(appt.starts_at, tz),
      situacao: appt.status,
    }),
  );
  const busy = status.isPending || del.isPending;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto border-border bg-popover sm:max-w-md"
      >
        <SheetHeader className="text-left">
          <div className="flex items-center gap-2">
            <StatusChip status={appt.status} />
            {appt.source === "site" && (
              <span className="text-xs text-muted-foreground">Reserva pelo site</span>
            )}
          </div>
          <SheetTitle className="font-display text-2xl uppercase">
            {appt.customer?.name ?? "Cliente"}
          </SheetTitle>
          <SheetDescription>{phone ? formatPhone(phone) : "Sem telefone"}</SheetDescription>
        </SheetHeader>

        <dl className="mt-6 grid grid-cols-[110px_minmax(0,1fr)] gap-y-3 text-sm">
          <dt className="text-muted-foreground">Serviço</dt>
          <dd>
            {itens.length > 1
              ? itens.map((i) => i.name).join(" + ")
              : (itens[0]?.name ?? svc?.name ?? "—")}{" "}
            <span className="text-muted-foreground">· {appt.duration_min} min</span>
          </dd>
          <dt className="text-muted-foreground">Profissional</dt>
          <dd>{bar?.name ?? "—"}</dd>
          <dt className="text-muted-foreground">Quando</dt>
          <dd className="first-letter:uppercase">
            {fmtDayLong(dayKey(appt.starts_at, tz))}, {fmtTime(appt.starts_at, tz)}–
            {fmtTime(appt.ends_at, tz)}
          </dd>
          <dt className="text-muted-foreground">Valor</dt>
          <dd className="num">
            {money(appt.price_cents)}
            {owner && paid > 0 && <span className="ml-2 text-success">pago {money(paid)}</span>}
            {(appt.discount_cents ?? 0) > 0 && (
              <span className="ml-2 text-xs text-muted-foreground">
                cupom {appt.coupon_code} (− {money(appt.discount_cents)})
              </span>
            )}
          </dd>
          {(appt.deposit_cents ?? 0) > 0 && (
            <>
              <dt className="text-muted-foreground">Sinal</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <span className="num">{money(appt.deposit_cents)}</span>
                {appt.deposit_paid ? (
                  <span className="text-success">recebido</span>
                ) : (
                  <span className="text-muted-foreground">
                    {appt.payment_due_at
                      ? `pendente até ${fmtTime(appt.payment_due_at, tz)}`
                      : "pendente"}
                  </span>
                )}
                {appt.status !== "cancelado" && (
                  <Btn
                    variant="outline"
                    className="h-8 px-3 text-xs"
                    disabled={sinal.isPending}
                    onClick={() => sinal.mutate({ id: appt.id, paid: !appt.deposit_paid })}
                  >
                    {appt.deposit_paid ? "Desmarcar" : "Marcar como recebido"}
                  </Btn>
                )}
              </dd>
            </>
          )}
          {appt.customer_note && (
            <>
              <dt className="text-muted-foreground">Obs. do cliente</dt>
              <dd>{appt.customer_note}</dd>
            </>
          )}
          {appt.status === "cancelado" && (
            <>
              <dt className="text-muted-foreground">Cancelado</dt>
              <dd>
                {appt.cancelled_by === "cliente" ? "pelo cliente" : "pela equipe"}
                {appt.cancel_reason && ` — ${appt.cancel_reason}`}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">Criado em</dt>
          <dd className="text-muted-foreground">{fmtDateTime(appt.created_at, tz)}</dd>
        </dl>

        <div className="mt-6 grid grid-cols-2 gap-2">
          {appt.status === "pendente" && (
            <Btn disabled={busy} onClick={() => status.mutate({ id: appt.id, s: "confirmado" })}>
              <Check /> Confirmar
            </Btn>
          )}
          {appt.status === "confirmado" && started && (
            <Btn disabled={busy} onClick={() => status.mutate({ id: appt.id, s: "concluido" })}>
              <Check /> Concluir
            </Btn>
          )}
          {appt.status === "confirmado" && started && (
            <Btn variant="outline" disabled={busy} onClick={() => setConfirm("falta")}>
              <UserX /> Faltou
            </Btn>
          )}
          {["pendente", "confirmado"].includes(appt.status) && (
            <Btn variant="outline" disabled={busy} onClick={() => setMoving((m) => !m)}>
              <CalendarClock /> Reagendar
            </Btn>
          )}
          {["pendente", "confirmado"].includes(appt.status) && (
            <Btn variant="danger" disabled={busy} onClick={() => setConfirm("cancelar")}>
              <X /> Cancelar
            </Btn>
          )}
          {["cancelado", "falta"].includes(appt.status) && (
            <Btn
              variant="outline"
              disabled={busy}
              onClick={() => status.mutate({ id: appt.id, s: "confirmado" })}
            >
              <RotateCcw /> Reativar
            </Btn>
          )}
          {owner && appt.status === "concluido" && paid < appt.price_cents && (
            <Btn onClick={() => setPaying(true)}>
              <CircleDollarSign /> Registrar pagamento
            </Btn>
          )}
          {owner && (
            <Btn variant="danger" disabled={busy} onClick={() => setConfirm("remover")}>
              <Trash2 /> Remover
            </Btn>
          )}
          {waHref ? (
            <a
              className="col-span-2 inline-flex h-10 items-center justify-center gap-2 rounded-md border border-border text-sm hover:bg-secondary"
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              data-wa="cliente"
            >
              <MessageCircle className="h-4 w-4" /> Mensagem no WhatsApp do cliente
            </a>
          ) : (
            <p className="col-span-2 text-center text-xs text-muted-foreground">
              Cliente sem telefone válido cadastrado — não é possível abrir o WhatsApp.
            </p>
          )}
        </div>

        {moving && <Reschedule appt={appt} onDone={() => setMoving(false)} />}

        {owner && (pays.data?.length ?? 0) > 0 && (
          <div className="mt-6">
            <p className="mb-2 text-xs uppercase text-muted-foreground">Pagamentos</p>
            <ul className="grid gap-1 text-sm">
              {pays.data!.map((p) => (
                <li
                  key={p.id}
                  className={`flex justify-between ${p.voided_at ? "text-muted-foreground line-through" : ""}`}
                >
                  <span>
                    {METHOD_LABEL[p.method]} · {fmtDateTime(p.paid_at, tz)}
                  </span>
                  <span className="num">{money(p.amount_cents)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6">
          <Field label="Observação interna (só equipe)" htmlFor="appt-note">
            <textarea
              id="appt-note"
              className={`${smallInputCls} h-24 py-2`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
            />
          </Field>
          <Btn
            variant="outline"
            className="mt-2"
            disabled={note === appt.internal_note || saveNote.isPending}
            onClick={() => saveNote.mutate({ id: appt.id, n: note })}
          >
            Salvar observação
          </Btn>
        </div>

        <Confirm
          open={confirm === "cancelar"}
          onOpenChange={(o) => !o && setConfirm(null)}
          title="Cancelar agendamento?"
          text="O horário volta a ficar disponível para reservas."
          destructive
          confirmLabel="Cancelar agendamento"
          onConfirm={() => {
            status.mutate({ id: appt.id, s: "cancelado", r: reason });
            setConfirm(null);
          }}
        >
          <input
            className={smallInputCls}
            placeholder="Motivo (opcional)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
          />
        </Confirm>
        <Confirm
          open={confirm === "falta"}
          onOpenChange={(o) => !o && setConfirm(null)}
          title="Marcar falta?"
          text="O cliente não compareceu. Isso entra na taxa de faltas do painel."
          onConfirm={() => {
            status.mutate({ id: appt.id, s: "falta" });
            setConfirm(null);
          }}
          confirmLabel="Marcar falta"
        />
        <Confirm
          open={confirm === "remover"}
          onOpenChange={(o) => !o && setConfirm(null)}
          title="Remover definitivamente?"
          text="O registro some da agenda e o horário fica livre. A remoção fica na trilha de auditoria e não pode ser desfeita. Se quiser manter o histórico de falta, use Marcar falta."
          destructive
          confirmLabel="Remover"
          onConfirm={() => {
            del.mutate(appt.id, { onSuccess: onClose });
            setConfirm(null);
          }}
        />
        <PaymentDialog
          open={paying}
          onOpenChange={setPaying}
          appointment={appt}
          suggested={Math.max(appt.price_cents - paid, 0)}
        />
      </SheetContent>
    </Sheet>
  );
}

function Reschedule({ appt, onDone }: { appt: Appointment; onDone: () => void }) {
  const me = useMe();
  const settings = useSettings();
  const barbers = useBarbers();
  const links = useBarberServices();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const [day, setDay] = useState(dayKey(appt.starts_at, tz));
  const [time, setTime] = useState(hhmm(appt.starts_at, tz));
  const [barber, setBarber] = useState(appt.barber_id);
  const [force, setForce] = useState(false);
  const act = useAction(
    () => api.staffReschedule(appt.id, zoned(day, time, tz), barber, null, force),
    "Agendamento reagendado.",
  );
  const options = (barbers.data ?? []).filter(
    (b) =>
      b.active &&
      (links.data ?? []).some((l) => l.barber_id === b.id && l.service_id === appt.service_id) &&
      (me.role === "dono" || b.id === me.barber_id),
  );
  return (
    <div className="panel app-page mt-4 grid gap-3 p-4">
      <p className="text-sm font-medium">Novo horário</p>
      <div className="grid grid-cols-2 gap-2">
        <input
          type="date"
          className={smallInputCls}
          value={day}
          min={todayKey(tz)}
          onChange={(e) => setDay(e.target.value)}
          aria-label="Data"
        />
        <input
          type="time"
          step={300}
          className={smallInputCls}
          value={time}
          onChange={(e) => setTime(e.target.value)}
          aria-label="Hora"
        />
      </div>
      <select
        className={selectCls}
        value={barber}
        onChange={(e) => setBarber(e.target.value)}
        aria-label="Profissional"
      >
        {options.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />{" "}
        Encaixe fora do expediente (nunca sobrepõe outro atendimento)
      </label>
      <Btn disabled={act.isPending} onClick={() => act.mutate(undefined, { onSuccess: onDone })}>
        {act.isPending ? <Spinner /> : <Check />} Salvar novo horário
      </Btn>
    </div>
  );
}

/* ---------------- pagamento ---------------- */
export function PaymentDialog({
  open,
  onOpenChange,
  appointment,
  suggested,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  appointment: Appointment | null;
  suggested: number;
}) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PayMethod>("pix");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) {
      setAmount(centsToInput(suggested || null));
      setNote("");
    }
  }, [open, suggested]);
  const act = useAction(
    () => api.recordPayment(appointment?.id ?? null, parseMoney(amount) ?? 0, method, note),
    "Pagamento registrado.",
    [["payments"]],
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-popover sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Registrar pagamento</DialogTitle>
          <DialogDescription>
            {appointment
              ? `${appointment.customer?.name ?? "Cliente"} · valor do serviço ${money(appointment.price_cents)}`
              : "Recebimento avulso (sem agendamento)"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Valor (R$)" htmlFor="pay-amount">
            <input
              id="pay-amount"
              inputMode="decimal"
              className={smallInputCls}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
            />
          </Field>
          <Field label="Forma" htmlFor="pay-method">
            <select
              id="pay-method"
              className={selectCls}
              value={method}
              onChange={(e) => setMethod(e.target.value as PayMethod)}
            >
              {Object.entries(METHOD_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Observação" htmlFor="pay-note">
            <input
              id="pay-note"
              className={smallInputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={300}
            />
          </Field>
          <Btn
            disabled={act.isPending || !parseMoney(amount)}
            onClick={() => act.mutate(undefined, { onSuccess: () => onOpenChange(false) })}
          >
            {act.isPending ? <Spinner /> : <Check />} Registrar
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- novo agendamento ---------------- */
export function NewAppointmentDialog({
  open,
  onOpenChange,
  preset,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  preset?:
    | { day?: string; time?: string; barber?: string; customer?: { id: string; name: string } }
    | undefined;
}) {
  const me = useMe();
  const settings = useSettings();
  const services = useServices();
  const barbers = useBarbers();
  const links = useBarberServices();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const [service, setService] = useState("");
  const [barber, setBarber] = useState("");
  const [day, setDay] = useState(todayKey(tz));
  const [time, setTime] = useState("");
  const [q, setQ] = useState("");
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [force, setForce] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDay(preset?.day ?? todayKey(tz));
    setTime(preset?.time ?? "");
    setBarber(preset?.barber ?? (me.role === "barbeiro" ? (me.barber_id ?? "") : ""));
    setCustomer(preset?.customer ?? null);
    setQ("");
    setName("");
    setPhone("");
    setNote("");
    setForce(false);
    setService("");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const svcList = (services.data ?? []).filter((s) => s.active || me.role === "dono");
  const pros = useMemo(
    () =>
      (barbers.data ?? []).filter(
        (b) =>
          b.active &&
          (!service ||
            (links.data ?? []).some((l) => l.barber_id === b.id && l.service_id === service)) &&
          (me.role === "dono" || b.id === me.barber_id),
      ),
    [barbers.data, links.data, service, me],
  );
  const found = useQuery({
    queryKey: ["customers", "pick", q],
    queryFn: () => api.searchCustomers(q, 0, 6),
    enabled: open && q.trim().length >= 2 && !customer,
  });
  const slots = useQuery({
    queryKey: ["slots", service, barber, day],
    queryFn: () => api.availableSlots(service, day, barber),
    enabled: open && !!service && !!barber && !!day,
  });

  const act = useAction(
    () =>
      api.staffCreate({
        service,
        barber,
        starts_at: zoned(day, time, tz),
        customer: customer?.id ?? null,
        name,
        phone,
        note,
        force,
      }),
    "Agendamento criado.",
  );
  const ready =
    service && barber && day && /^\d\d:\d\d$/.test(time) && (customer || name.trim().length >= 2);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto border-border bg-popover sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Novo agendamento</DialogTitle>
          <DialogDescription>
            Conflitos com outros atendimentos são sempre bloqueados.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Serviço" htmlFor="na-svc">
              <select
                id="na-svc"
                className={selectCls}
                value={service}
                onChange={(e) => setService(e.target.value)}
              >
                <option value="">Escolha…</option>
                {svcList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {!s.active ? " (inativo)" : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Profissional" htmlFor="na-bar">
              <select
                id="na-bar"
                className={selectCls}
                value={barber}
                onChange={(e) => setBarber(e.target.value)}
              >
                <option value="">Escolha…</option>
                {pros.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Data" htmlFor="na-day">
              <input
                id="na-day"
                type="date"
                className={smallInputCls}
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
            </Field>
            <Field label="Hora" htmlFor="na-time">
              <input
                id="na-time"
                type="time"
                step={300}
                className={smallInputCls}
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </Field>
          </div>
          {service && barber && (
            <div>
              <p className="mb-1.5 text-xs text-muted-foreground">Horários livres neste dia</p>
              {slots.isLoading ? (
                <Spinner />
              ) : slots.data?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {slots.data.slice(0, 24).map((s) => {
                    const t = hhmm(s.starts_at, tz);
                    return (
                      <button
                        key={s.starts_at}
                        type="button"
                        className="slot h-9 min-h-0 px-2.5 text-xs"
                        aria-pressed={time === t}
                        onClick={() => setTime(t)}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Sem horários livres pelas regras do site. Você pode digitar a hora (encaixe).
                </p>
              )}
            </div>
          )}
          <Field label="Cliente" htmlFor="na-q">
            {customer ? (
              <div className="flex h-10 items-center justify-between rounded-md border border-gold/40 bg-[var(--gold-soft)] px-3 text-sm">
                {customer.name}
                <button
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setCustomer(null)}
                >
                  trocar
                </button>
              </div>
            ) : (
              <>
                <input
                  id="na-q"
                  className={smallInputCls}
                  placeholder="Buscar por nome ou telefone"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                {found.data?.rows.length ? (
                  <ul className="mt-1 grid gap-1">
                    {found.data.rows.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-secondary"
                          onClick={() => setCustomer({ id: c.id, name: c.name })}
                        >
                          {c.name}{" "}
                          <span className="text-muted-foreground">{formatPhone(c.phone)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            )}
          </Field>
          {!customer && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nome (novo cliente)" htmlFor="na-name">
                <input
                  id="na-name"
                  className={smallInputCls}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                />
              </Field>
              <Field label="Telefone" htmlFor="na-phone">
                <input
                  id="na-phone"
                  type="tel"
                  className={smallInputCls}
                  value={phone}
                  onChange={(e) => setPhone(maskPhone(e.target.value))}
                  placeholder="(98) 99999-0000"
                />
              </Field>
            </div>
          )}
          <Field label="Observação interna" htmlFor="na-note">
            <input
              id="na-note"
              className={smallInputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
            />
          </Field>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />{" "}
            Encaixe fora do expediente ou em horário bloqueado
          </label>
          <Btn
            disabled={!ready || act.isPending}
            onClick={() => act.mutate(undefined, { onSuccess: () => onOpenChange(false) })}
          >
            {act.isPending ? <Spinner /> : <Check />} Criar agendamento
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- bloqueio de agenda ---------------- */
export function BlockDialog({
  open,
  onOpenChange,
  preset,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  preset?: { day?: string; barber?: string } | undefined;
}) {
  const me = useMe();
  const settings = useSettings();
  const barbers = useBarbers();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const [barber, setBarber] = useState("");
  const [kind, setKind] = useState<BlockKind>("bloqueio");
  const [allDay, setAllDay] = useState(false);
  const [d1, setD1] = useState(todayKey(tz));
  const [d2, setD2] = useState(todayKey(tz));
  const [t1, setT1] = useState("12:00");
  const [t2, setT2] = useState("13:00");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!open) return;
    const d = preset?.day ?? todayKey(tz);
    setD1(d);
    setD2(d);
    setBarber(preset?.barber ?? (me.role === "barbeiro" ? (me.barber_id ?? "") : ""));
    setKind("bloqueio");
    setAllDay(false);
    setNote("");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (["folga", "ferias", "feriado"].includes(kind)) setAllDay(true);
  }, [kind]);
  const start = allDay ? zoned(d1, "00:00", tz) : zoned(d1, t1, tz);
  const end = allDay ? zoned(addDays(d2 < d1 ? d1 : d2, 1), "00:00", tz) : zoned(d1, t2, tz);
  const valid = new Date(end) > new Date(start);
  const act = useAction(
    () =>
      api.createBlock({ barber_id: barber || null, kind, starts_at: start, ends_at: end, note }),
    "Bloqueio criado. Esses horários saíram do site.",
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Bloquear horário</DialogTitle>
          <DialogDescription>
            Pausas, folgas, férias e feriados. Reservas já marcadas não são afetadas.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo" htmlFor="bl-kind">
              <select
                id="bl-kind"
                className={selectCls}
                value={kind}
                onChange={(e) => setKind(e.target.value as BlockKind)}
              >
                {Object.entries(BLOCK_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Para" htmlFor="bl-bar">
              <select
                id="bl-bar"
                className={selectCls}
                value={barber}
                onChange={(e) => setBarber(e.target.value)}
                disabled={me.role === "barbeiro"}
              >
                {me.role === "dono" && <option value="">Toda a barbearia</option>}
                {(barbers.data ?? [])
                  .filter((b) => me.role === "dono" || b.id === me.barber_id)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />{" "}
            Dia inteiro
          </label>
          {allDay ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="De" htmlFor="bl-d1">
                <input
                  id="bl-d1"
                  type="date"
                  className={smallInputCls}
                  value={d1}
                  onChange={(e) => setD1(e.target.value)}
                />
              </Field>
              <Field label="Até" htmlFor="bl-d2">
                <input
                  id="bl-d2"
                  type="date"
                  className={smallInputCls}
                  value={d2}
                  min={d1}
                  onChange={(e) => setD2(e.target.value)}
                />
              </Field>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <Field label="Dia" htmlFor="bl-day">
                <input
                  id="bl-day"
                  type="date"
                  className={smallInputCls}
                  value={d1}
                  onChange={(e) => setD1(e.target.value)}
                />
              </Field>
              <Field label="Início" htmlFor="bl-t1">
                <input
                  id="bl-t1"
                  type="time"
                  step={300}
                  className={smallInputCls}
                  value={t1}
                  onChange={(e) => setT1(e.target.value)}
                />
              </Field>
              <Field label="Fim" htmlFor="bl-t2">
                <input
                  id="bl-t2"
                  type="time"
                  step={300}
                  className={smallInputCls}
                  value={t2}
                  onChange={(e) => setT2(e.target.value)}
                />
              </Field>
            </div>
          )}
          <Field label="Observação" htmlFor="bl-note">
            <input
              id="bl-note"
              className={smallInputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
            />
          </Field>
          {!valid && (
            <p className="text-xs text-destructive">O fim precisa ser depois do início.</p>
          )}
          <Btn
            disabled={!valid || act.isPending}
            onClick={() => act.mutate(undefined, { onSuccess: () => onOpenChange(false) })}
          >
            {act.isPending ? <Spinner /> : <Check />} Bloquear
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}
