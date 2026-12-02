import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  CalendarDays,
  Check,
  Copy,
  KeyRound,
  Mail,
  MessageCircle,
  Power,
  ShieldCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import * as api from "@/lib/sys/api";
import { useIsOwner } from "@/lib/sys/auth";
import { useHours, useServices, useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, fmtDateTime } from "@/lib/sys/time";
import { isDemo } from "@/lib/sys/supabase";
import type { AppError } from "@/lib/sys/errors";
import type { HourRow, InviteResult, MemberStatus, Perms, TeamMember } from "@/lib/sys/types";
import { Confirm, EmptyState, ErrorState, Field, Skeleton, Spinner } from "@/components/sys/ui";
import {
  Btn,
  Card,
  PageHeader,
  Segmented,
  smallInputCls,
  useAction,
} from "@/components/sys/admin/common";
import { HoursEditor, hoursProblem } from "@/components/sys/admin/hours-editor";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/colaboradores")({ component: Colaboradores });

const KEYS = [["team"], ["barbers"], ["barber_services"], ["barber_hours"], ["staff"]];

const STATUS: Record<MemberStatus, { label: string; cls: string; help: string }> = {
  convite_pendente: {
    label: "Aguardando primeiro acesso",
    cls: "border-amber-400/50 text-amber-300",
    help: "O convite foi criado. Assim que a pessoa definir a senha e entrar, a conta fica ativa.",
  },
  ativo: {
    label: "Ativo",
    cls: "border-success/50 text-success",
    help: "Entra normalmente na própria área.",
  },
  desativado: {
    label: "Desativado",
    cls: "border-destructive/50 text-destructive",
    help: "Não acessa nada. Continua ocupando a vaga e pode ser reativado.",
  },
  encerrado: {
    label: "Vínculo encerrado",
    cls: "border-border text-muted-foreground",
    help: "Saiu da equipe. Histórico preservado; a vaga foi liberada.",
  },
};
const PERM_TEXT: Record<keyof Perms, { label: string; help: string }> = {
  perfil: {
    label: "Editar o próprio perfil",
    help: "Nome de exibição, apresentação e foto que aparecem no site.",
  },
  horarios: {
    label: "Cuidar dos próprios horários",
    help: "Dias de trabalho, turnos, intervalos, folgas e bloqueios da própria agenda.",
  },
  ganhos: {
    label: "Ver os próprios ganhos",
    help: "Remuneração calculada, aprovada e repasses recebidos. Nunca os valores dos colegas.",
  },
};

function Colaboradores() {
  const owner = useIsOwner();
  const team = useQuery({ queryKey: ["team"], queryFn: api.teamOverview, enabled: owner });
  const [wizard, setWizard] = useState(false);
  const [perms, setPerms] = useState<TeamMember | null>(null);
  if (!owner)
    return (
      <EmptyState title="Área do proprietário" text="Somente o proprietário administra a equipe." />
    );
  const d = team.data;
  const current = (d?.membros ?? []).filter((m) => m.status !== "encerrado");
  const past = (d?.membros ?? []).filter((m) => m.status === "encerrado");
  const full = !!d && d.usados >= d.limite;
  return (
    <div className="min-w-0">
      <PageHeader
        eyebrow="Gestão"
        title="Equipe"
        text="Cadastre os colaboradores, acompanhe o acesso de cada um e defina o que cada um pode fazer."
        actions={
          <Btn onClick={() => setWizard(true)} disabled={!d || full}>
            <UserPlus /> Cadastrar colaborador
          </Btn>
        }
      />
      {team.isLoading ? (
        <Skeleton className="h-64" />
      ) : team.error ? (
        <ErrorState error={team.error} onRetry={() => team.refetch()} />
      ) : (
        <div className="app-page grid gap-4">
          <section
            className="panel flex flex-wrap items-center justify-between gap-3 p-4"
            aria-live="polite"
          >
            <div>
              <p className="font-medium">
                Barbeiros com acesso: {d!.usados} de {d!.limite}. Com o proprietário, são{" "}
                {d!.usados + 1} usuários.
              </p>
              <p className="text-sm text-muted-foreground">
                {full
                  ? "As 2 vagas de barbeiro estão ocupadas. Contas desativadas continuam ocupando a vaga; encerrar o vínculo de quem saiu libera uma vaga."
                  : `${d!.limite - d!.usados} vaga(s) livre(s) para barbeiro. O proprietário é o 3º usuário e não ocupa vaga.`}
              </p>
            </div>
            <div className="flex gap-1.5" aria-hidden>
              {Array.from({ length: d!.limite }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    "h-2.5 w-10 rounded-full",
                    i < d!.usados ? "bg-primary" : "bg-secondary",
                  )}
                />
              ))}
            </div>
          </section>

          {current.length === 0 ? (
            <Card>
              <EmptyState
                icon={<UserPlus className="h-5 w-5" />}
                title="Nenhum colaborador ainda"
                text="Cadastre quem trabalha com você. Cada pessoa recebe o próprio acesso, sem precisar da sua senha."
                action={
                  <Btn onClick={() => setWizard(true)}>
                    <UserPlus /> Cadastrar o primeiro
                  </Btn>
                }
              />
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {current.map((m) => (
                <MemberCard key={m.user_id} m={m} onPerms={() => setPerms(m)} />
              ))}
            </div>
          )}

          {past.length > 0 && (
            <Card title="Ex-colaboradores">
              <ul className="grid gap-2 text-sm">
                {past.map((m) => (
                  <li
                    key={m.user_id}
                    className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0"
                  >
                    <span>
                      {m.nome} <span className="text-muted-foreground">· {m.email}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      encerrado em {m.ended_at ? fmtDateTime(m.ended_at, DEFAULT_TZ) : "—"} ·{" "}
                      {m.ended_reason}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">
                Agendamentos, pagamentos e remunerações dessas pessoas continuam no histórico. Para
                trazer alguém de volta, faça um novo cadastro com o mesmo e-mail.
              </p>
            </Card>
          )}
        </div>
      )}
      <InviteWizard open={wizard} onClose={() => setWizard(false)} />
      <PermsDialog member={perms} onClose={() => setPerms(null)} />
    </div>
  );
}

function StatusChip({ s }: { s: MemberStatus }) {
  return (
    <span className={cn("rounded-full border px-2 py-0.5 text-[11px] leading-none", STATUS[s].cls)}>
      {STATUS[s].label}
    </span>
  );
}

function MemberCard({ m, onPerms }: { m: TeamMember; onPerms: () => void }) {
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const [act, setAct] = useState<"disable" | "end" | null>(null);
  const [reason, setReason] = useState("");
  const [sent, setSent] = useState<InviteResult | null>(null);
  const disable = useAction(
    () => api.disableMember(m.user_id, reason),
    "Acesso desativado. A pessoa perdeu o acesso na hora.",
    KEYS,
  );
  const enable = useAction(() => api.enableMember(m.user_id), "Acesso reativado.", KEYS);
  const end = useAction(
    () => api.endMember(m.user_id, reason),
    "Vínculo encerrado. A vaga foi liberada.",
    KEYS,
  );
  const resend = useAction(
    (modo: "email" | "link") => api.resendInvite(m.user_id, modo),
    (r) => (r.status === "link_gerado" ? "Novo link gerado." : "Convite reenviado."),
    KEYS,
  );
  const pending: string[] = [];
  if (!m.servicos) pending.push("nenhum serviço autorizado");
  if (m.status === "convite_pendente") pending.push("aguardando o primeiro acesso");
  return (
    <section className="panel grid gap-4 p-4 md:p-5" aria-label={`Colaborador ${m.nome}`}>
      <div className="flex items-start gap-3">
        {m.photo_url ? (
          <img src={m.photo_url} alt="" className="h-12 w-12 rounded-full object-cover" />
        ) : (
          <span
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--gold-soft)] font-display text-lg text-gold"
            aria-hidden
          >
            {m.nome.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{m.nome}</p>
          <p className="truncate text-xs text-muted-foreground">{m.email}</p>
          <div className="mt-1.5">
            <StatusChip s={m.status} />
          </div>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{STATUS[m.status].help}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Próximo atendimento</dt>
        <dd>
          {m.proximo ? `${fmtDateTime(m.proximo.starts_at, tz)} · ${m.proximo.servico}` : "—"}
        </dd>
        <dt className="text-muted-foreground">Serviços</dt>
        <dd>{m.servicos}</dd>
        <dt className="text-muted-foreground">Expediente</dt>
        <dd>{m.turnos ? `${m.turnos} turno(s) na semana` : "horário da barbearia"}</dd>
        <dt className="text-muted-foreground">No site</dt>
        <dd>{m.no_site ? "aparece para reservas" : "oculto"}</dd>
      </dl>
      {pending.length > 0 && (
        <p className="rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          Pendente: {pending.join("; ")}.{" "}
          {!m.servicos && (
            <Link to="/admin/equipe" className="underline">
              Autorizar serviços
            </Link>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Link
          to="/admin/agenda"
          className="inline-flex h-10 items-center gap-2 rounded-md border border-border px-3 text-sm hover:border-gold/50"
        >
          <CalendarDays className="h-4 w-4" /> Agenda
        </Link>
        <Btn variant="outline" onClick={onPerms} disabled={m.status === "encerrado"}>
          <ShieldCheck /> Permissões
        </Btn>
        {m.status === "convite_pendente" && (
          <>
            <Btn
              variant="outline"
              disabled={resend.isPending}
              onClick={() => resend.mutate("email", { onSuccess: setSent })}
            >
              <Mail /> Reenviar e-mail
            </Btn>
            <Btn
              variant="outline"
              disabled={resend.isPending}
              onClick={() => resend.mutate("link", { onSuccess: setSent })}
            >
              <KeyRound /> Novo link
            </Btn>
          </>
        )}
        {m.status === "desativado" ? (
          <Btn
            variant="outline"
            disabled={enable.isPending}
            onClick={() => enable.mutate(undefined)}
          >
            <Power /> Reativar
          </Btn>
        ) : (
          <Btn
            variant="outline"
            onClick={() => {
              setReason("");
              setAct("disable");
            }}
          >
            <Power /> Desativar acesso
          </Btn>
        )}
        <Btn
          variant="danger"
          onClick={() => {
            setReason("");
            setAct("end");
          }}
        >
          <UserX /> Encerrar vínculo
        </Btn>
      </div>
      {sent?.link && <LinkBox link={sent.link} nome={m.nome} />}
      <Confirm
        open={act === "disable"}
        onOpenChange={(o) => !o && setAct(null)}
        title={`Desativar o acesso de ${m.nome}?`}
        text="A pessoa perde o acesso na hora, mesmo que esteja com o sistema aberto. Agenda, histórico e a vaga continuam. Você pode reativar depois."
        confirmLabel="Desativar"
        destructive
        onConfirm={() => disable.mutate(undefined)}
      >
        <Field label="Motivo (opcional)" htmlFor={`dis-${m.user_id}`}>
          <input
            id={`dis-${m.user_id}`}
            className={smallInputCls}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            placeholder="Ex.: férias"
          />
        </Field>
      </Confirm>
      <Confirm
        open={act === "end"}
        onOpenChange={(o) => !o && setAct(null)}
        title={`Encerrar o vínculo de ${m.nome}?`}
        text={
          m.futuros > 0
            ? `Há ${m.futuros} agendamento(s) futuro(s) com ${m.nome}. Remarque ou cancele na Agenda antes: nada é transferido sozinho.`
            : "O acesso é encerrado, o profissional sai do site e a vaga é liberada. Agendamentos, pagamentos e remunerações ficam no histórico. Não dá para desfazer: para voltar, é preciso um novo cadastro."
        }
        confirmLabel="Encerrar vínculo"
        destructive
        confirmDisabled={m.futuros > 0 || reason.trim().length < 3}
        onConfirm={() => end.mutate(undefined)}
      >
        {m.futuros === 0 && (
          <Field label="Motivo (obrigatório)" htmlFor={`end-${m.user_id}`}>
            <input
              id={`end-${m.user_id}`}
              className={smallInputCls}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
            />
          </Field>
        )}
      </Confirm>
    </section>
  );
}

function LinkBox({ link, nome }: { link: string; nome: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Olá, ${nome.split(" ")[0]}! Este é o seu acesso à central da barbearia. Abra o link para criar sua senha: ${link}`;
  return (
    <div className="grid gap-2 rounded-lg border border-gold/40 bg-[var(--gold-soft)] p-3">
      <p className="text-sm font-medium">Link de acesso de {nome}</p>
      <label className="sr-only" htmlFor="invite-link">
        Link de acesso
      </label>
      <input
        id="invite-link"
        readOnly
        className={smallInputCls}
        value={link}
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="flex flex-wrap gap-2">
        <Btn
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copiado" : "Copiar link"}
        </Btn>
        <a
          className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircle className="h-4 w-4" /> Enviar pelo WhatsApp
        </a>
      </div>
      <p className="text-xs text-muted-foreground">
        Envie só para a própria pessoa. O link é de uso único e expira; se vencer, gere outro aqui.
      </p>
    </div>
  );
}

function PermsDialog({ member, onClose }: { member: TeamMember | null; onClose: () => void }) {
  const [p, setP] = useState<Perms>({ perfil: true, horarios: true, ganhos: true });
  useEffect(() => {
    if (member) setP(member.perms);
  }, [member]);
  const save = useAction(() => api.setMemberPerms(member!.user_id, p), "Permissões salvas.", KEYS);
  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Permissões de {member?.nome}</DialogTitle>
          <DialogDescription>
            Vale na hora. A agenda própria e os clientes atendidos são sempre visíveis.
          </DialogDescription>
        </DialogHeader>
        <PermsFields value={p} onChange={setP} idPrefix="pd" />
        <Btn
          disabled={save.isPending}
          onClick={() => save.mutate(undefined, { onSuccess: onClose })}
        >
          {save.isPending && <Spinner />} Salvar permissões
        </Btn>
      </DialogContent>
    </Dialog>
  );
}

function PermsFields({
  value,
  onChange,
  idPrefix,
}: {
  value: Perms;
  onChange: (p: Perms) => void;
  idPrefix: string;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="sr-only">Permissões</legend>
      {(Object.keys(PERM_TEXT) as (keyof Perms)[]).map((k) => (
        <label
          key={k}
          htmlFor={`${idPrefix}-${k}`}
          className="flex cursor-pointer gap-3 rounded-md border border-border p-3"
        >
          <input
            id={`${idPrefix}-${k}`}
            type="checkbox"
            className="mt-0.5 h-4 w-4"
            checked={value[k]}
            onChange={(e) => onChange({ ...value, [k]: e.target.checked })}
          />
          <span>
            <span className="block text-sm font-medium">{PERM_TEXT[k].label}</span>
            <span className="block text-xs text-muted-foreground">{PERM_TEXT[k].help}</span>
          </span>
        </label>
      ))}
      <p className="text-xs text-muted-foreground">
        Sempre bloqueado para colaboradores: dados de outros profissionais, financeiro da barbearia,
        regras de remuneração, equipe e configurações.
      </p>
    </fieldset>
  );
}

/* ---------------- cadastro em 3 etapas ---------------- */
const DRAFT = "manuh-rascunho-colaborador"; // sem e-mail: só o que não é dado sensível
type Draft = {
  nome: string;
  bio: string;
  servicos: string[];
  follow: boolean;
  horarios: HourRow[];
  perms: Perms;
};

function InviteWizard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const services = useServices();
  const shop = useHours();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState("");
  const [f, setF] = useState<Draft>({
    nome: "",
    bio: "",
    servicos: [],
    follow: true,
    horarios: [],
    perms: { perfil: true, horarios: true, ganhos: true },
  });
  const [modo, setModo] = useState<"email" | "link">("link");
  const [result, setResult] = useState<InviteResult | null>(null);
  const [touched, setTouched] = useState(false);
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setStep(1);
      setEmail("");
      setResult(null);
      setTouched(false);
      let draft: Draft | null = null;
      try {
        const raw = sessionStorage.getItem(DRAFT);
        draft = raw ? (JSON.parse(raw) as Draft) : null;
      } catch {
        draft = null;
      }
      setF(
        draft ?? {
          nome: "",
          bio: "",
          servicos: (services.data ?? []).filter((s) => s.active).map((s) => s.id),
          follow: true,
          horarios: [],
          perms: { perfil: true, horarios: true, ganhos: true },
        },
      );
    }
  }
  useEffect(() => {
    if (!open || result) return;
    try {
      sessionStorage.setItem(DRAFT, JSON.stringify(f));
    } catch {
      /* sem armazenamento: segue sem rascunho */
    }
  }, [f, open, result]);
  const send = useAction(
    () =>
      api.inviteMember({
        nome: f.nome.trim(),
        email: email.trim(),
        bio: f.bio.trim(),
        modo,
        servicos: f.servicos,
        horarios: f.follow ? [] : f.horarios,
        permissoes: f.perms,
      }),
    undefined,
    KEYS,
  );
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const nameOk = f.nome.trim().length >= 2;
  const hoursErr = hoursProblem(f.horarios, f.follow);
  const steps = ["Dados", "Configuração", "Acesso"];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto border-border bg-popover sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{result ? "Colaborador cadastrado" : "Cadastrar colaborador"}</DialogTitle>
          <DialogDescription>
            {result ? "Veja o próximo passo abaixo." : `Etapa ${step} de 3 · ${steps[step - 1]}`}
          </DialogDescription>
        </DialogHeader>
        {!result && (
          <ol className="mb-1 grid grid-cols-3 gap-2" aria-label="Etapas">
            {steps.map((s, i) => (
              <li
                key={s}
                aria-current={step === i + 1 ? "step" : undefined}
                className={cn("h-1.5 rounded-full", i < step ? "bg-primary" : "bg-secondary")}
              >
                <span className="sr-only">{s}</span>
              </li>
            ))}
          </ol>
        )}

        {result ? (
          <div className="grid gap-4">
            <p className="flex items-start gap-2 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
              <span>
                {result.demo
                  ? "Demonstração: o cadastro foi criado, mas nenhum convite real é enviado neste modo."
                  : result.status === "convite_enviado"
                    ? `Convite enviado para ${email}. A pessoa abre o e-mail, cria a senha e já entra na própria área.`
                    : result.status === "link_gerado"
                      ? "Cadastro feito. Envie o link abaixo para a pessoa criar a senha."
                      : "Cadastro feito, mas o envio do acesso falhou. Use “Reenviar” ou “Novo link” no cartão do colaborador."}
              </span>
            </p>
            {result.link && <LinkBox link={result.link} nome={f.nome} />}
            <p className="text-sm text-muted-foreground">
              Situação agora: <strong>aguardando primeiro acesso</strong>. Ao entrar, a pessoa vê
              uma lista curta de primeiros passos para revisar perfil, horários e serviços.
            </p>
            <Btn onClick={onClose}>Concluir</Btn>
          </div>
        ) : step === 1 ? (
          <div className="grid gap-3">
            <Field
              label="Nome do profissional"
              htmlFor="wz-nome"
              error={touched && !nameOk ? "Informe o nome (mínimo 2 letras)." : null}
            >
              <input
                id="wz-nome"
                className={smallInputCls}
                value={f.nome}
                onChange={(e) => setF({ ...f, nome: e.target.value })}
                maxLength={80}
                placeholder="Ex.: Leonardo Souza"
                autoComplete="off"
              />
            </Field>
            <Field
              label="E-mail de acesso"
              htmlFor="wz-email"
              hint="É o login da pessoa. Não é mostrado no site."
              error={touched && !emailOk ? "Informe um e-mail válido, como nome@gmail.com." : null}
            >
              <input
                id="wz-email"
                type="email"
                inputMode="email"
                className={smallInputCls}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={120}
                placeholder="nome@gmail.com"
                autoComplete="off"
              />
            </Field>
            <Field label="Especialidade (opcional, aparece no site)" htmlFor="wz-bio">
              <input
                id="wz-bio"
                className={smallInputCls}
                value={f.bio}
                onChange={(e) => setF({ ...f, bio: e.target.value })}
                maxLength={400}
                placeholder="Ex.: Degradê e barba"
              />
            </Field>
            <Btn
              onClick={() => {
                setTouched(true);
                if (nameOk && emailOk) setStep(2);
              }}
            >
              Continuar
            </Btn>
          </div>
        ) : step === 2 ? (
          <div className="grid gap-4">
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Serviços que pode atender</legend>
              <div className="grid grid-cols-2 gap-2">
                {(services.data ?? [])
                  .filter((s) => s.active)
                  .map((s) => (
                    <label
                      key={s.id}
                      className="flex min-h-11 items-center gap-2 rounded-md border border-border px-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        checked={f.servicos.includes(s.id)}
                        onChange={(e) =>
                          setF({
                            ...f,
                            servicos: e.target.checked
                              ? [...f.servicos, s.id]
                              : f.servicos.filter((x) => x !== s.id),
                          })
                        }
                      />
                      <span className="truncate">{s.name}</span>
                    </label>
                  ))}
              </div>
              {f.servicos.length === 0 && (
                <p className="text-xs text-amber-300">
                  Sem serviço autorizado, o profissional não aparece para reservas.
                </p>
              )}
            </fieldset>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Dias e horários</legend>
              <HoursEditor
                idPrefix="wz"
                rows={f.horarios}
                follow={f.follow}
                shop={(shop.data ?? []).map((h) => ({
                  weekday: h.weekday,
                  closed: h.closed,
                  opens: h.opens,
                  closes: h.closes,
                }))}
                onChange={(rows, follow) => setF({ ...f, horarios: rows, follow })}
              />
            </fieldset>
            <div className="grid gap-2">
              <p className="text-sm font-medium">O que a pessoa pode fazer sozinha</p>
              <PermsFields
                value={f.perms}
                onChange={(perms) => setF({ ...f, perms })}
                idPrefix="wz-p"
              />
            </div>
            <div className="flex gap-2">
              <Btn variant="outline" onClick={() => setStep(1)}>
                Voltar
              </Btn>
              <Btn className="flex-1" disabled={!!hoursErr} onClick={() => setStep(3)}>
                Continuar
              </Btn>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            <Segmented
              label="Como enviar o acesso"
              value={modo}
              onChange={setModo}
              options={[
                { value: "link", label: "Link para WhatsApp" },
                { value: "email", label: "Convite por e-mail" },
              ]}
            />
            <p className="text-sm text-muted-foreground">
              {modo === "link"
                ? "Geramos um link seguro para a pessoa criar a própria senha. Você envia pelo WhatsApp. Funciona mesmo sem e-mail configurado."
                : "O Supabase envia um e-mail de convite. Exige o envio de e-mails configurado no projeto (veja SISTEMA.md)."}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-border p-3 text-sm">
              <dt className="text-muted-foreground">Nome</dt>
              <dd>{f.nome}</dd>
              <dt className="text-muted-foreground">E-mail</dt>
              <dd className="break-all">{email}</dd>
              <dt className="text-muted-foreground">Serviços</dt>
              <dd>{f.servicos.length}</dd>
              <dt className="text-muted-foreground">Horário</dt>
              <dd>
                {f.follow
                  ? "o da barbearia"
                  : `${new Set(f.horarios.map((h) => h.weekday)).size} dia(s) por semana`}
              </dd>
              <dt className="text-muted-foreground">Pode</dt>
              <dd>
                {(Object.keys(f.perms) as (keyof Perms)[])
                  .filter((k) => f.perms[k])
                  .map((k) => PERM_TEXT[k].label.toLowerCase())
                  .join(", ") || "só ver a própria agenda"}
              </dd>
            </dl>
            <div className="flex gap-2">
              <Btn variant="outline" onClick={() => setStep(2)}>
                Voltar
              </Btn>
              <Btn
                className="flex-1"
                disabled={send.isPending}
                onClick={() =>
                  send.mutate(undefined, {
                    onSuccess: (r) => {
                      setResult(r);
                      try {
                        sessionStorage.removeItem(DRAFT);
                      } catch {
                        /* ignora */
                      }
                    },
                  })
                }
              >
                {send.isPending ? <Spinner /> : <UserPlus />} Cadastrar e{" "}
                {modo === "link" ? "gerar link" : "enviar convite"}
              </Btn>
            </div>
            {send.error && (
              <p role="alert" className="text-sm text-destructive">
                {(send.error as AppError).message}
              </p>
            )}
            {isDemo && (
              <p className="text-xs text-muted-foreground">
                Demonstração: nenhum convite real é enviado.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
