import { createFileRoute, Link } from "@tanstack/react-router";
import { CurtainOut } from "@/components/cine/experience";
import { Ceremony } from "@/components/cine/ceremony";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  ChevronRight,
  Clock,
  Copy,
  MessageCircle,
  Scissors,
  User,
  Users,
  Hourglass,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PERIOD_LABEL, type Period } from "@/lib/sys/types";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import * as api from "@/lib/sys/api";
import { isConfigured } from "@/lib/sys/supabase";
import { useBarberServices, useBarbers, useServices, useSettings } from "@/lib/sys/queries";
import {
  DEFAULT_TZ,
  addDays,
  fmtDayLong,
  fmtDayShort,
  fmtTime,
  todayKey,
  weekdayOf,
} from "@/lib/sys/time";
import { durationLabel, maskPhone, money, phoneDigitsOk, download } from "@/lib/sys/format";
import { icsFor } from "@/lib/sys/ics";
import type { AppError } from "@/lib/sys/errors";
import {
  EmptyState,
  ErrorState,
  Field,
  Skeleton,
  Spinner,
  WhatsAppLink,
  inputCls,
} from "@/components/sys/ui";
import { barbearia } from "@/config/barbearia";
import { msgPedido, msgSobreReserva, waBarbearia } from "@/lib/whatsapp";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";

export const Route = createFileRoute("/agendar")({
  head: () => ({
    meta: [
      { title: `Agendar horário — ${barbearia.nome}` },
      {
        name: "description",
        content: `Escolha serviço, profissional e horário disponível na ${barbearia.nome}.`,
      },
    ],
  }),
  ssr: false,
  component: Agendar,
});

const STEPS = ["Serviço", "Profissional", "Data e horário", "Seus dados"];
const FORM_KEY = "manuh-reserva-dados";
const MINE_KEY = "manuh-minhas-reservas";

type Form = { name: string; phone: string; email: string; note: string };
const loadForm = (): Form => {
  try {
    return {
      name: "",
      phone: "",
      email: "",
      note: "",
      ...JSON.parse(sessionStorage.getItem(FORM_KEY) || "{}"),
    };
  } catch {
    return { name: "", phone: "", email: "", note: "" };
  }
};
export const initials = (n: string) =>
  n
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
const WEEK_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function Agendar() {
  // Com o Supabase conectado: horários reais. Sem ele: pedido de horário enviado pelo WhatsApp.
  return (
    <>
      <CurtainOut />
      {isConfigured ? <Flow /> : <RequestFlow />}
    </>
  );
}

/* ---------------------------------------------------------------------------
   Pedido de horário pelo WhatsApp (modo sem banco de dados).
   Não consulta disponibilidade: o cliente informa a preferência e a barbearia confirma na conversa.
   --------------------------------------------------------------------------- */
const PERIODOS = ["Manhã", "Tarde", "Noite"] as const;
const REQ_STEPS = 3;
function RequestFlow() {
  const [step, setStep] = useState(0);
  const [service, setService] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [period, setPeriod] = useState<string | null>(null);
  const [time, setTime] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const today = todayKey();
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
  const svc = barbearia.servicos.find((s) => s.nome === service);
  useEffect(() => {
    const want = presetService();
    const found = want && barbearia.servicos.find((s) => s.nome.toLowerCase() === want);
    if (found) {
      setService(found.nome);
      setStep(1);
    }
  }, []);
  const nameErr = name.trim().length < 2 ? "Informe seu nome." : null;
  const message = msgPedido({
    servico: service,
    data: day ? fmtDayLong(day) : null,
    hora: time || null,
    periodo: period,
    nome: name,
    observacao: note,
  });
  const wa = waBarbearia(message);
  const [opened, setOpened] = useState(false);
  const [sent, setSent] = useState(0);
  const canNext = [!!service, !!day && (!!period || !!time), true][step] ?? false;
  const next = () => {
    if (step < 2) return setStep(step + 1);
    setTouched(true);
    if (nameErr || !wa) return;
    window.open(wa, "_blank", "noopener,noreferrer");
    setOpened(true);
    setSent((n) => n + 1);
  };

  return (
    <Shell step={step} total={REQ_STEPS} onBack={step > 0 ? () => setStep(step - 1) : undefined}>
      {opened && <Ceremony key={sent} label="Pedido enviado" />}
      <div key={step} className="app-page pb-36">
        {step === 0 && (
          <section aria-labelledby="r0">
            <StepTitle id="r0" eyebrow="Etapa 1" title="Qual serviço?" />
            <div className="stagger grid gap-3" role="radiogroup" aria-label="Serviços">
              {barbearia.servicos.map((s) => (
                <button
                  key={s.nome}
                  type="button"
                  role="radio"
                  aria-checked={service === s.nome}
                  className="choice"
                  onClick={() => setService(s.nome)}
                >
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="font-display text-xl uppercase">{s.nome}</span>
                    {s.preco && <span className="num shrink-0 text-gold">{s.preco}</span>}
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">{s.descricao}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {step === 1 && (
          <section aria-labelledby="r1">
            <StepTitle id="r1" eyebrow="Etapa 2" title="Quando prefere?" />
            <p className="-mt-3 mb-5 text-sm text-muted-foreground">
              É uma preferência: a barbearia confirma a disponibilidade pelo WhatsApp.
            </p>
            <DayStrip
              days={days.map((d) => ({ day: d, slots: 0 }))}
              value={day}
              onChange={setDay}
            />
            <p className="mb-2 mt-6 text-xs uppercase text-muted-foreground">Período</p>
            <div
              className="grid grid-cols-3 gap-2"
              role="group"
              aria-label="Período de preferência"
            >
              {PERIODOS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="slot"
                  aria-pressed={period === p}
                  onClick={() => {
                    setPeriod(p);
                    setTime("");
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="mt-4">
              <Field label="Ou um horário específico (opcional)" htmlFor="r-time">
                <input
                  id="r-time"
                  type="time"
                  step={900}
                  className={inputCls}
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value);
                    if (e.target.value) setPeriod(null);
                  }}
                />
              </Field>
            </div>
          </section>
        )}
        {step === 2 && (
          <section aria-labelledby="r2">
            <StepTitle id="r2" eyebrow="Etapa 3" title="Seus dados" />
            <div className="panel divide-y divide-border">
              <div className="flex justify-between gap-4 px-4 py-3 text-sm">
                <span className="text-muted-foreground">Serviço</span>
                <span className="text-right font-medium">{svc?.nome}</span>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 text-sm">
                <span className="text-muted-foreground">Preferência</span>
                <span className="text-right font-medium first-letter:uppercase">
                  {day ? fmtDayShort(day) : ""} · {time || period}
                </span>
              </div>
            </div>
            <form
              className="mt-6 grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                next();
              }}
              noValidate
            >
              <Field label="Nome" htmlFor="r-name" error={touched ? nameErr : null}>
                <input
                  id="r-name"
                  className={inputCls}
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  aria-invalid={touched && !!nameErr}
                />
              </Field>
              <Field label="Observação (opcional)" htmlFor="r-note">
                <textarea
                  id="r-note"
                  className={cn(inputCls, "h-24 py-3")}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={300}
                />
              </Field>
              {wa && opened ? (
                <div role="status" className="panel border-gold/40 p-4 text-sm">
                  <p className="font-medium">Conversa aberta no WhatsApp</p>
                  <p className="mt-1 text-muted-foreground">
                    Envie a mensagem para a barbearia. O horário só fica reservado depois que ela
                    responder confirmando.
                  </p>
                  <a
                    href={wa}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-gold underline-offset-4 hover:underline"
                  >
                    Não abriu? Abrir o WhatsApp novamente
                  </a>
                </div>
              ) : wa ? (
                <p className="text-xs text-muted-foreground">
                  Ao continuar, o WhatsApp abre com o pedido pronto. É só enviar a mensagem; a
                  barbearia responde confirmando o horário.
                </p>
              ) : (
                <p
                  role="alert"
                  className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
                >
                  O agendamento online ainda não está disponível. Fale com a barbearia pelos
                  contatos da página inicial.
                  {import.meta.env.DEV && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Desenvolvimento: informe o número em src/config/barbearia.ts (whatsapp) ou
                      conecte o Supabase em public/config.js para ativar a agenda com horários
                      reais.
                    </span>
                  )}
                </p>
              )}
            </form>
          </section>
        )}
      </div>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/90 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-4 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <div className="min-w-0 flex-1 truncate text-xs text-foreground">{service}</div>
          <button
            type="button"
            disabled={!canNext || (step === 2 && !wa)}
            onClick={next}
            className="btn-cine inline-flex h-12 min-w-40 items-center justify-center gap-2 bg-primary px-6 text-sm font-semibold uppercase text-primary-foreground transition-opacity disabled:opacity-40"
          >
            {step === 2 ? (
              <>
                Enviar pelo WhatsApp <MessageCircle className="h-4 w-4" />
              </>
            ) : (
              <>
                Continuar <ChevronRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </Shell>
  );
}

function Flow() {
  const settings = useSettings();
  const services = useServices();
  const barbers = useBarbers();
  const links = useBarberServices();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;

  const [step, setStep] = useState(0);
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [barber, setBarber] = useState<string | null | undefined>(undefined); // null = qualquer
  const [coupon, setCoupon] = useState("");
  const [couponAplicado, setCouponAplicado] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [form, setForm] = useState<Form>({ name: "", phone: "", email: "", note: "" });
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<api.BookResult | null>(null);
  const honeypot = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => setForm(loadForm()), []);
  useEffect(() => {
    try {
      sessionStorage.setItem(FORM_KEY, JSON.stringify(form));
    } catch {
      /* armazenamento indisponível */
    }
  }, [form]);
  useEffect(() => {
    top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [step]);

  const activeServices = (services.data ?? []).filter((s) => s.active);
  const svcs = activeServices.filter((s) => escolhidos.includes(s.id));
  const svcNames = svcs.map((s) => s.name).join(" + ");
  const duracaoTotal = svcs.reduce((soma, s) => soma + s.duration_min, 0);
  // preço de cada profissional (ou o padrão, se ele não tiver preço próprio)
  const precoDe = (barberId: string | null) =>
    escolhidos.reduce((soma, id) => {
      const sv = activeServices.find((x) => x.id === id);
      const link = (links.data ?? []).find((l) => l.service_id === id && l.barber_id === barberId);
      return soma + (link?.price_cents ?? sv?.price_cents ?? 0);
    }, 0);
  // serviço escolhido na página inicial (?servico=Degradê): já começa na etapa seguinte
  const preset = useRef(false);
  useEffect(() => {
    if (preset.current || !activeServices.length) return;
    preset.current = true;
    const want = presetService();
    const found = want && activeServices.find((s) => s.name.toLowerCase() === want);
    if (found) {
      setEscolhidos([found.id]);
      setStep(1);
    }
  }, [activeServices]);
  const [waiting, setWaiting] = useState(false);
  const prosForService = useMemo(() => {
    const contagem = new Map<string, number>();
    for (const l of links.data ?? [])
      if (escolhidos.includes(l.service_id))
        contagem.set(l.barber_id, (contagem.get(l.barber_id) ?? 0) + 1);
    return (barbers.data ?? []).filter(
      (b) => b.active && escolhidos.length > 0 && contagem.get(b.id) === escolhidos.length,
    );
  }, [links.data, barbers.data, escolhidos]);
  const pro = prosForService.find((b) => b.id === barber);

  const days = useQuery({
    queryKey: ["days", escolhidos.join(","), barber ?? null],
    queryFn: () => api.availableDays(escolhidos, barber ?? null),
    enabled: step >= 2 && escolhidos.length > 0 && barber !== undefined,
  });
  const slots = useQuery({
    queryKey: ["slots", escolhidos.join(","), barber ?? null, day],
    queryFn: () => api.availableSlots(escolhidos, day!, barber ?? null),
    enabled: step >= 2 && escolhidos.length > 0 && !!day && barber !== undefined,
  });
  const quote = useQuery({
    queryKey: ["quote", escolhidos.join(","), barber ?? null, couponAplicado],
    queryFn: () => api.quoteBooking(escolhidos, barber ?? null, couponAplicado || null),
    enabled: step >= 3 && escolhidos.length > 0 && barber !== undefined,
  });
  const cupomErro =
    couponAplicado && quote.data?.error ? (quote.data.detail ?? "Cupom inválido.") : null;
  useEffect(() => {
    const first = days.data?.[0];
    if (step === 2 && !day && first) setDay(first.day);
  }, [step, day, days.data]);

  const errs = {
    name: form.name.trim().length < 2 ? "Informe seu nome." : null,
    phone: !phoneDigitsOk(form.phone) ? "Telefone com DDD, ex.: (98) 99999-0000." : null,
    email: form.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email) ? "E-mail inválido." : null,
  };
  const formOk = !errs.name && !errs.phone && !errs.email;

  async function submit() {
    setTouched(true);
    if (!formOk || !escolhidos.length || !slot) return;
    if (honeypot.current?.value) return; // robô preencheu o campo invisível
    setSending(true);
    try {
      const r = await api.book({
        services: escolhidos,
        coupon: couponAplicado || undefined,
        barber: barber ?? null,
        starts_at: slot,
        name: form.name.trim(),
        phone: form.phone,
        email: form.email.trim(),
        note: form.note.trim(),
      });
      setDone(r);
      track("Reserva concluída", { servico: r.service });
      try {
        const mine = JSON.parse(localStorage.getItem(MINE_KEY) || "[]");
        localStorage.setItem(
          MINE_KEY,
          JSON.stringify(
            [{ token: r.token, starts_at: r.starts_at, service: r.service }, ...mine].slice(0, 5),
          ),
        );
      } catch {
        /* sem armazenamento local */
      }
    } catch (e) {
      const err = e as AppError;
      toast.error(err.message);
      if (
        [
          "HORARIO_INDISPONIVEL",
          "ANTECEDENCIA_MINIMA",
          "FORA_DO_EXPEDIENTE",
          "HORARIO_BLOQUEADO",
        ].includes(err.code)
      ) {
        setSlot(null);
        await Promise.all([slots.refetch(), days.refetch()]);
        setStep(2);
      }
    } finally {
      setSending(false);
    }
  }

  if (done)
    return (
      <Shell step={4}>
        <Success r={done} tz={tz} settings={settings.data} />
      </Shell>
    );

  const loading = settings.isLoading || services.isLoading || barbers.isLoading || links.isLoading;
  const loadErr = settings.error || services.error || barbers.error || links.error;
  const closed = settings.data && !settings.data.booking_enabled;

  const canNext = [escolhidos.length > 0, barber !== undefined, !!slot, true][step] ?? false;
  const next = () => {
    if (step === 3) {
      void submit();
      return;
    }
    const only = prosForService.length === 1 ? prosForService[0] : undefined;
    if (step === 0 && only) setBarber(only.id);
    setStep(step + 1);
  };

  return (
    <Shell step={step} onBack={step > 0 ? () => setStep(step - 1) : undefined}>
      <div ref={top} className="scroll-mt-24" />
      {loadErr ? (
        <ErrorState
          error={loadErr}
          onRetry={() => {
            settings.refetch();
            services.refetch();
            barbers.refetch();
            links.refetch();
          }}
        />
      ) : loading ? (
        <div className="grid gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : closed ? (
        <EmptyState
          title="Agendamento online pausado"
          text="A barbearia pausou as reservas pelo site no momento. Você pode pedir um horário pelo WhatsApp."
          action={<WhatsAppLink texto={msgPedido({})} />}
        />
      ) : (
        <div key={step} className="app-page pb-36">
          {step === 0 && (
            <section aria-labelledby="t0">
              <StepTitle id="t0" eyebrow="Etapa 1" title="Quais serviços?" />
              {activeServices.length > 0 && (
                <p className="mb-5 text-sm text-muted-foreground">
                  Pode escolher mais de um para fazer no mesmo horário.
                </p>
              )}
              {activeServices.length === 0 ? (
                <EmptyState
                  title="Nenhum serviço disponível"
                  text="Os serviços ainda estão sendo configurados. Enquanto isso, peça seu horário pelo WhatsApp."
                  action={<WhatsAppLink texto={msgPedido({})} />}
                />
              ) : (
                <div className="stagger grid gap-3" role="group" aria-label="Serviços">
                  {activeServices.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="checkbox"
                      aria-checked={escolhidos.includes(s.id)}
                      className="choice"
                      onClick={() => {
                        setEscolhidos((atual) =>
                          atual.includes(s.id)
                            ? atual.filter((x) => x !== s.id)
                            : [...atual, s.id].slice(0, 5),
                        );
                        setBarber(undefined);
                        setDay(null);
                        setSlot(null);
                      }}
                    >
                      <span className="flex items-baseline justify-between gap-4">
                        <span className="font-display text-xl uppercase">{s.name}</span>
                        <span className="num shrink-0 text-gold">{money(s.price_cents)}</span>
                      </span>
                      {s.description && (
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {s.description}
                        </span>
                      )}
                      <span className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Clock className="h-3.5 w-3.5" /> {durationLabel(s.duration_min)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {step === 1 && (
            <section aria-labelledby="t1">
              <StepTitle id="t1" eyebrow="Etapa 2" title="Com quem?" />
              {prosForService.length === 0 ? (
                <EmptyState
                  title="Sem profissional para este serviço"
                  text="Escolha outro serviço ou peça o horário pelo WhatsApp."
                  action={
                    <div className="flex flex-col items-center gap-3">
                      <button className="text-sm text-gold" onClick={() => setStep(0)}>
                        Trocar serviço
                      </button>
                      <button
                        className="inline-flex min-h-12 items-center gap-2 bg-primary px-5 text-sm font-semibold text-primary-foreground"
                        onClick={() => setWaiting(true)}
                      >
                        <Hourglass className="h-4 w-4" /> Entrar na lista de espera
                      </button>
                      <WhatsAppLink texto={msgPedido({ servico: svcNames })} />
                    </div>
                  }
                />
              ) : (
                <div className="stagger grid gap-3" role="radiogroup" aria-label="Profissionais">
                  {prosForService.length > 1 && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={barber === null}
                      className="choice"
                      onClick={() => {
                        setBarber(null);
                        setDay(null);
                        setSlot(null);
                      }}
                    >
                      <span className="flex items-center gap-4">
                        <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--gold-soft)] text-gold">
                          <Users className="h-5 w-5" />
                        </span>
                        <span>
                          <span className="block font-medium">Primeiro disponível</span>
                          <span className="text-sm text-muted-foreground">
                            Mais opções de horário
                          </span>
                        </span>
                        <span className="num ml-auto shrink-0 text-gold">
                          a partir de {money(Math.min(...prosForService.map((b) => precoDe(b.id))))}
                        </span>
                      </span>
                    </button>
                  )}
                  {prosForService.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      role="radio"
                      aria-checked={barber === b.id}
                      className="choice"
                      onClick={() => {
                        setBarber(b.id);
                        setDay(null);
                        setSlot(null);
                      }}
                    >
                      <span className="flex items-center gap-4">
                        {b.photo_url ? (
                          <img
                            src={b.photo_url}
                            alt=""
                            className="h-12 w-12 rounded-full object-cover"
                          />
                        ) : (
                          <span className="grid h-12 w-12 place-items-center rounded-full bg-secondary font-display text-lg text-gold">
                            {initials(b.name)}
                          </span>
                        )}
                        <span>
                          <span className="block font-medium">{b.name}</span>
                          {b.bio && <span className="text-sm text-muted-foreground">{b.bio}</span>}
                        </span>
                        <span className="num ml-auto shrink-0 text-gold">
                          {money(precoDe(b.id))}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {step === 2 && (
            <section aria-labelledby="t2">
              <StepTitle id="t2" eyebrow="Etapa 3" title="Quando?" />
              {days.isLoading ? (
                <Skeleton className="h-20" />
              ) : days.error ? (
                <ErrorState error={days.error} onRetry={() => days.refetch()} />
              ) : !days.data?.length ? (
                <EmptyState
                  title="Sem horários livres"
                  text={`Não há horários disponíveis nos próximos ${settings.data?.max_days_ahead ?? 30} dias${pro ? ` com ${pro.name}` : ""}.`}
                  action={
                    <div className="flex flex-col items-center gap-3">
                      {prosForService.length > 1 && barber && (
                        <button
                          className="text-sm text-gold"
                          onClick={() => {
                            setBarber(null);
                          }}
                        >
                          Ver qualquer profissional
                        </button>
                      )}
                      <WhatsAppLink texto={msgPedido({ servico: svcNames })} />
                    </div>
                  }
                />
              ) : (
                <>
                  <DayStrip
                    days={days.data}
                    value={day}
                    onChange={(d) => {
                      setDay(d);
                      setSlot(null);
                    }}
                  />
                  <div className="mt-6" aria-live="polite">
                    {slots.isLoading ? (
                      <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                        {Array.from({ length: 10 }, (_, i) => (
                          <Skeleton key={i} className="h-12" />
                        ))}
                      </div>
                    ) : slots.error ? (
                      <ErrorState error={slots.error} onRetry={() => slots.refetch()} />
                    ) : !slots.data?.length ? (
                      <EmptyState title="Esse dia lotou" text="Escolha outra data." />
                    ) : (
                      <SlotGrid slots={slots.data} tz={tz} value={slot} onChange={setSlot} />
                    )}
                  </div>
                  <button className="waitlist-cta mt-6" onClick={() => setWaiting(true)}>
                    <Hourglass className="h-4 w-4 text-gold" aria-hidden />
                    <span>
                      Não achou o horário que queria?{" "}
                      <span className="text-gold underline-offset-4">Entre na lista de espera</span>
                    </span>
                  </button>
                </>
              )}
            </section>
          )}

          <WaitlistDialog
            open={waiting}
            onClose={() => setWaiting(false)}
            service={svcs[0] ? { id: svcs[0].id, name: svcNames } : null}
            barber={barber ?? null}
            day={day}
            maxDays={settings.data?.max_days_ahead ?? 30}
            tz={tz}
            name={form.name}
            phone={form.phone}
          />
          {step === 3 && (
            <section aria-labelledby="t3">
              <StepTitle id="t3" eyebrow="Etapa 4" title="Seus dados" />
              <Summary
                nomes={svcNames}
                duracao={duracaoTotal}
                preco={quote.data?.total_cents ?? precoDe(barber ?? null)}
                desconto={quote.data?.discount_cents ?? 0}
                sinal={quote.data?.deposit_cents ?? 0}
                cupom={quote.data?.coupon_code ?? null}
                proName={pro?.name ?? "Primeiro disponível"}
                slot={slot!}
                tz={tz}
                onEdit={(s) => setStep(s)}
              />
              <form
                className="mt-6 grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
                noValidate
              >
                <input
                  ref={honeypot}
                  name="empresa"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden
                  className="absolute -left-[9999px] h-0 w-0 opacity-0"
                />
                <Field label="Nome" htmlFor="f-name" error={touched ? errs.name : null}>
                  <input
                    id="f-name"
                    className={inputCls}
                    autoComplete="name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    maxLength={80}
                    aria-invalid={touched && !!errs.name}
                  />
                </Field>
                <Field
                  label="WhatsApp / telefone"
                  htmlFor="f-phone"
                  error={touched ? errs.phone : null}
                  hint="Usado só para falar sobre a sua reserva."
                >
                  <input
                    id="f-phone"
                    className={inputCls}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    placeholder="(98) 99999-0000"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: maskPhone(e.target.value) })}
                    aria-invalid={touched && !!errs.phone}
                  />
                </Field>
                <Field
                  label="E-mail (opcional)"
                  htmlFor="f-email"
                  error={touched ? errs.email : null}
                >
                  <input
                    id="f-email"
                    className={inputCls}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    maxLength={120}
                  />
                </Field>
                <Field label="Observação (opcional)" htmlFor="f-note">
                  <textarea
                    id="f-note"
                    className={cn(inputCls, "h-24 py-3")}
                    value={form.note}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                    maxLength={300}
                    placeholder="Ex.: referência de corte"
                  />
                </Field>
                <Field label="Cupom de desconto (opcional)" htmlFor="f-cupom" error={cupomErro}>
                  <div className="flex gap-2">
                    <input
                      id="f-cupom"
                      className={cn(inputCls, "uppercase")}
                      value={coupon}
                      onChange={(e) => setCoupon(e.target.value.toUpperCase())}
                      maxLength={20}
                      placeholder="Ex.: INSTA10"
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      onClick={() => setCouponAplicado(coupon.trim())}
                      className="h-12 shrink-0 border border-border px-4 text-sm hover:bg-secondary"
                    >
                      Aplicar
                    </button>
                  </div>
                </Field>
                {settings.data?.politica_cancelamento && (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {settings.data.politica_cancelamento}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Ao confirmar, seus dados são usados apenas para gerenciar o atendimento. Veja a{" "}
                  <a href="/privacidade" className="text-gold underline-offset-4 hover:underline">
                    política de privacidade
                  </a>
                  .
                </p>
              </form>
            </section>
          )}
        </div>
      )}

      {!loading && !loadErr && !closed && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/90 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-4 backdrop-blur-md">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <div className="min-w-0 flex-1 text-xs text-muted-foreground">
              {svcs.length > 0 && (
                <p className="truncate text-foreground">
                  {svcNames} · <span className="text-gold">{money(precoDe(barber ?? null))}</span>
                </p>
              )}
              {slot && day && (
                <p className="truncate first-letter:uppercase">
                  {fmtDayShort(day)} · {fmtTime(slot, tz)}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={!canNext || sending}
              onClick={next}
              className="btn-cine inline-flex h-12 min-w-40 items-center justify-center gap-2 bg-primary px-6 text-sm font-semibold uppercase text-primary-foreground transition-opacity disabled:opacity-40"
            >
              {sending ? (
                <>
                  <Spinner /> Reservando…
                </>
              ) : step === 3 ? (
                <>
                  Confirmar reserva <Check className="h-4 w-4" />
                </>
              ) : (
                <>
                  Continuar <ChevronRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </Shell>
  );
}

function Shell({
  step,
  onBack,
  children,
  total = STEPS.length,
}: {
  step: number;
  onBack?: (() => void) | undefined;
  children: React.ReactNode;
  total?: number;
}) {
  return (
    <main className="min-h-svh">
      <Toaster position="top-center" richColors />
      <header className="sticky top-0 z-40 border-b border-border">
        <div className="mx-auto flex h-16 max-w-xl items-center gap-3 px-4">
          {onBack ? (
            <button
              onClick={onBack}
              className="grid h-10 w-10 place-items-center rounded-full hover:bg-secondary"
              aria-label="Voltar etapa"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : (
            <Link
              to="/"
              className="grid h-10 w-10 place-items-center rounded-full hover:bg-secondary"
              aria-label="Voltar ao início"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
          )}
          <Link to="/" className="font-display text-lg uppercase">
            {barbearia.nome}
          </Link>
          {step >= 0 && step < total && (
            <span className="ml-auto text-xs text-muted-foreground num">
              {step + 1} / {total}
            </span>
          )}
        </div>
        {step >= 0 && step < total && (
          <div className="steps-bar mx-auto max-w-xl">
            <span style={{ transform: `scaleX(${(step + 1) / total})` }} />
          </div>
        )}
      </header>
      <div className="mx-auto max-w-xl px-4 pt-8">{children}</div>
    </main>
  );
}

const StepTitle = ({ id, eyebrow, title }: { id: string; eyebrow: string; title: string }) => (
  <div className="mb-6">
    <p className="eyebrow-gold">{eyebrow}</p>
    <h1 id={id} className="mt-2 font-display text-4xl uppercase leading-tight">
      {title}
    </h1>
  </div>
);

function DayStrip({
  days,
  value,
  onChange,
}: {
  days: { day: string; slots: number }[];
  value: string | null;
  onChange: (d: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [value]);
  const today = todayKey();
  return (
    <div
      ref={ref}
      className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none]"
      role="group"
      aria-label="Datas disponíveis"
    >
      {days.map(({ day, slots }) => {
        const [, m = "01", d = ""] = day.split("-");
        return (
          <button
            key={day}
            type="button"
            aria-pressed={value === day}
            onClick={() => onChange(day)}
            aria-label={`${fmtDayLong(day)}, ${slots} horários`}
            className={cn(
              "slot flex w-[4.5rem] shrink-0 snap-start flex-col items-center gap-0.5 py-3",
            )}
          >
            <span className="text-[11px] uppercase opacity-80">
              {day === today
                ? "Hoje"
                : day === addDays(today, 1)
                  ? "Amanhã"
                  : WEEK_SHORT[weekdayOf(day)]}
            </span>
            <span className="font-display text-2xl leading-none">{d}</span>
            <span className="text-[10px] opacity-70">
              {
                [
                  "jan",
                  "fev",
                  "mar",
                  "abr",
                  "mai",
                  "jun",
                  "jul",
                  "ago",
                  "set",
                  "out",
                  "nov",
                  "dez",
                ][+m - 1]
              }
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SlotGrid({
  slots,
  tz,
  value,
  onChange,
}: {
  slots: { starts_at: string }[];
  tz: string;
  value: string | null;
  onChange: (s: string) => void;
}) {
  const groups: [string, typeof slots][] = [
    ["Manhã", []],
    ["Tarde", []],
    ["Noite", []],
  ];
  for (const s of slots) {
    const h = +fmtTime(s.starts_at, tz).slice(0, 2);
    groups[h < 12 ? 0 : h < 18 ? 1 : 2]![1].push(s);
  }
  return (
    <div className="grid gap-5">
      {groups
        .filter(([, g]) => g.length)
        .map(([label, g]) => (
          <div key={label}>
            <p className="mb-2 text-xs uppercase text-muted-foreground">{label}</p>
            <div
              className="grid grid-cols-4 gap-2 sm:grid-cols-5"
              role="group"
              aria-label={`Horários da ${label.toLowerCase()}`}
            >
              {g.map((s) => (
                <button
                  key={s.starts_at}
                  type="button"
                  className="slot"
                  aria-pressed={value === s.starts_at}
                  onClick={() => onChange(s.starts_at)}
                >
                  {fmtTime(s.starts_at, tz)}
                </button>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}

function Summary({
  nomes,
  duracao,
  preco,
  desconto,
  sinal,
  cupom,
  proName,
  slot,
  tz,
  onEdit,
}: {
  nomes: string;
  duracao: number;
  preco: number;
  desconto: number;
  sinal: number;
  cupom: string | null;
  proName: string;
  slot: string;
  tz: string;
  onEdit: (s: number) => void;
}) {
  const rows: [React.ReactNode, string, string, number][] = [
    [<Scissors className="h-4 w-4" />, nomes, `${money(preco)} · ${durationLabel(duracao)}`, 0],
    [<User className="h-4 w-4" />, proName, "Profissional", 1],
    [
      <Clock className="h-4 w-4" />,
      `${fmtDayLong(slotDay(slot, tz))}`,
      `às ${fmtTime(slot, tz)}`,
      2,
    ],
  ];
  return (
    <div className="panel divide-y divide-border">
      {rows.map(([icon, a, b, s]) => (
        <div key={s} className="flex items-center gap-3 px-4 py-3">
          <span className="text-gold">{icon}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium first-letter:uppercase">{a}</p>
            <p className="text-xs text-muted-foreground">{b}</p>
          </div>
          <button
            type="button"
            className="text-xs text-gold underline-offset-4 hover:underline"
            onClick={() => onEdit(s)}
          >
            Alterar
          </button>
        </div>
      ))}
      {desconto > 0 && (
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <span className="text-muted-foreground">Cupom {cupom ?? ""}</span>
          <span className="num text-gold">− {money(desconto)}</span>
        </div>
      )}
      {sinal > 0 && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
          <span className="text-muted-foreground">Sinal para garantir o horário</span>
          <span className="num font-medium">{money(sinal)}</span>
        </div>
      )}
    </div>
  );
}
const slotDay = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

function Success({
  r,
  tz,
  settings,
}: {
  r: api.BookResult;
  tz: string;
  settings?: { nome: string; whatsapp: string; endereco: string } | undefined;
}) {
  const link = typeof window !== "undefined" ? `${window.location.origin}/reserva/${r.token}` : "";
  const day = slotDay(r.starts_at, tz);
  const nome = settings?.nome ?? barbearia.nome;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copiado. Guarde para consultar ou alterar a reserva.");
    } catch {
      toast.error("Não foi possível copiar. Selecione o link e copie manualmente.");
    }
  };
  const ics = () =>
    download(
      "reserva-manuhbarbers.ics",
      icsFor({
        uid: `${r.id}@manuhbarbers`,
        title: `${r.service} — ${nome}`,
        start: r.starts_at,
        end: r.ends_at,
        location: settings?.endereco,
        description: `Profissional: ${r.barber}\nGerenciar: ${link}`,
      }),
      "text/calendar;charset=utf-8",
    );
  const msg = msgSobreReserva(
    {
      servico: r.service,
      barbeiro: r.barber,
      data: fmtDayLong(day),
      hora: fmtTime(r.starts_at, tz),
      situacao: r.status,
    },
    "a reserva que fiz pelo site",
  );
  return (
    <div className="app-page pb-16 text-center">
      <Ceremony label={r.status === "confirmado" ? "Reservado" : "Pedido recebido"} />
      <div className="success-ring mx-auto">
        <svg
          width="40"
          height="40"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#22c55e"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12l5 5L20 7" />
        </svg>
      </div>
      <p className="eyebrow-gold mt-6">
        {r.status === "confirmado" ? "Reserva confirmada" : "Reserva recebida"}
      </p>
      <h1 className="mt-2 font-display text-4xl uppercase">
        {r.status === "confirmado" ? "Horário garantido" : "Pedido recebido"}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground first-letter:uppercase">
        {fmtDayLong(day)} às {fmtTime(r.starts_at, tz)}
      </p>
      {r.status === "pendente" && (
        <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
          A barbearia vai confirmar o seu horário em breve.
        </p>
      )}
      <div className="panel mx-auto mt-8 max-w-sm divide-y divide-border text-left">
        <Row k="Serviço" v={r.service} />
        <Row k="Profissional" v={r.barber} />
        <Row k="Data" v={fmtDayLong(day)} />
        <Row k="Horário" v={`${fmtTime(r.starts_at, tz)} – ${fmtTime(r.ends_at, tz)}`} />
        {r.discount_cents > 0 && <Row k="Desconto" v={`− ${money(r.discount_cents)}`} />}
        <Row k="Valor" v={money(r.price_cents)} />
        {r.deposit_cents > 0 && (
          <Row k="Sinal para garantir o horário" v={money(r.deposit_cents)} />
        )}
      </div>
      {r.deposit_cents > 0 && r.status !== "cancelado" && (
        <p className="mx-auto mt-4 max-w-sm text-sm text-muted-foreground">
          Para garantir o horário, pague o sinal
          {r.payment_due_at
            ? ` até ${fmtDayLong(slotDay(r.payment_due_at, tz))}, às ${fmtTime(r.payment_due_at, tz)}`
            : ""}
          . Sem o pagamento até esse prazo, o horário volta a ficar livre. A barbearia vai te passar
          as instruções do pagamento.
        </p>
      )}
      <div className="mx-auto mt-6 grid max-w-sm gap-3">
        <button
          onClick={copy}
          className="inline-flex h-12 items-center justify-center gap-2 border border-gold/50 text-sm font-semibold uppercase hover:bg-[var(--gold-soft)]"
        >
          <Copy className="h-4 w-4" /> Copiar link da reserva
        </button>
        <button
          onClick={ics}
          className="inline-flex h-12 items-center justify-center gap-2 border border-border text-sm hover:bg-secondary"
        >
          <CalendarPlus className="h-4 w-4" /> Adicionar à minha agenda
        </button>
        <WhatsAppLink texto={msg} className="h-12">
          Falar com a barbearia no WhatsApp
        </WhatsAppLink>
        <Link
          to="/reserva/$token"
          params={{ token: r.token }}
          className="mt-2 text-sm text-gold underline-offset-4 hover:underline"
        >
          Ver, reagendar ou cancelar
        </Link>
      </div>
    </div>
  );
}
const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between gap-4 px-4 py-3 text-sm">
    <span className="text-muted-foreground">{k}</span>
    <span className="text-right font-medium first-letter:uppercase">{v}</span>
  </div>
);

/** Serviço vindo da página inicial (?servico=Nome), em minúsculas. */
function presetService() {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("servico");
  return v ? v.trim().toLowerCase() : null;
}

/* Lista de espera: quando não há horário bom, o cliente deixa o contato e a barbearia avisa se abrir vaga. */
function WaitlistDialog({
  open,
  onClose,
  service,
  barber,
  day,
  maxDays,
  tz,
  name: name0,
  phone: phone0,
}: {
  open: boolean;
  onClose: () => void;
  service: { id: string; name: string } | null;
  barber: string | null;
  day: string | null;
  maxDays: number;
  tz: string;
  name: string;
  phone: string;
}) {
  const today = todayKey(tz);
  const [d, setD] = useState(day ?? addDays(today, 1));
  const [period, setPeriod] = useState<Period>("qualquer");
  const [name, setName] = useState(name0);
  const [phone, setPhone] = useState(phone0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setD(day ?? addDays(today, 1));
      setName(name0);
      setPhone(phone0);
      setOk(false);
      setTouched(false);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const errName = name.trim().length < 2 ? "Informe seu nome." : null;
  const errPhone = !phoneDigitsOk(phone) ? "Telefone com DDD." : null;
  const send = async () => {
    setTouched(true);
    if (errName || errPhone) return;
    setBusy(true);
    try {
      await api.joinWaitlist({
        name: name.trim(),
        phone,
        day: d,
        period,
        service: service?.id ?? null,
        barber,
        note: note.trim(),
      });
      setOk(true);
      track("Lista de espera", { periodo: period });
    } catch (e) {
      toast.error((e as AppError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl uppercase">Lista de espera</DialogTitle>
          <DialogDescription>
            {ok
              ? "Pronto! Se abrir uma vaga nesse dia, a barbearia te chama no WhatsApp."
              : `Diga o dia e o período que prefere${service ? ` para ${service.name.toLowerCase()}` : ""}. Se alguém desmarcar, você é avisado.`}
          </DialogDescription>
        </DialogHeader>
        {ok ? (
          <div className="grid gap-4 py-2 text-center">
            <div className="success-ring mx-auto">
              <Check className="h-8 w-8 text-success" />
            </div>
            <p className="text-sm text-muted-foreground first-letter:uppercase">
              {fmtDayLong(d)} · {PERIOD_LABEL[period]}
            </p>
            <button className="text-sm text-gold" onClick={onClose}>
              Voltar aos horários
            </button>
          </div>
        ) : (
          <div className="grid gap-3">
            <Field label="Dia" htmlFor="wl-d">
              <input
                id="wl-d"
                type="date"
                className={inputCls}
                min={today}
                max={addDays(today, maxDays)}
                value={d}
                onChange={(e) => setD(e.target.value)}
              />
            </Field>
            <div
              role="radiogroup"
              aria-label="Período"
              className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            >
              {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
                <button
                  key={p}
                  role="radio"
                  aria-checked={period === p}
                  className="choice px-2 py-2.5 text-center text-xs"
                  onClick={() => setPeriod(p)}
                >
                  {PERIOD_LABEL[p]}
                </button>
              ))}
            </div>
            <Field label="Nome" htmlFor="wl-n" error={touched ? errName : null}>
              <input
                id="wl-n"
                className={inputCls}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
            </Field>
            <Field label="WhatsApp" htmlFor="wl-p" error={touched ? errPhone : null}>
              <input
                id="wl-p"
                className={inputCls}
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(maskPhone(e.target.value))}
                placeholder="(98) 99999-0000"
              />
            </Field>
            <Field label="Observação (opcional)" htmlFor="wl-o">
              <input
                id="wl-o"
                className={inputCls}
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex.: depois das 17h"
              />
            </Field>
            <p className="text-xs text-muted-foreground">
              Usamos seus dados só para avisar sobre a vaga. Veja a{" "}
              <a href="/privacidade" className="text-gold underline-offset-4 hover:underline">
                política de privacidade
              </a>
              .
            </p>
            <button
              disabled={busy}
              onClick={send}
              className="btn-cine inline-flex h-12 items-center justify-center gap-2 bg-primary text-sm font-semibold uppercase text-primary-foreground disabled:opacity-60"
            >
              {busy ? <Spinner /> : <Hourglass className="h-4 w-4" />} Entrar na lista
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
