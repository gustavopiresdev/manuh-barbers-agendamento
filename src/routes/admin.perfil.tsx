import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { CalendarDays, Check, CircleDashed, Lock, Plus, Save, Trash2 } from "lucide-react";
import * as api from "@/lib/sys/api";
import { useMe } from "@/lib/sys/auth";
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, fmtDateTime, todayKey, zoned } from "@/lib/sys/time";
import { money, durationLabel } from "@/lib/sys/format";
import {
  BLOCK_LABEL,
  STATUS_LABEL,
  type BlockKind,
  type ChecklistItem,
  type Conflict,
  type HourRow,
  type MyProfile,
} from "@/lib/sys/types";
import { Confirm, EmptyState, ErrorState, Field, Skeleton, Spinner } from "@/components/sys/ui";
import {
  Btn,
  Card,
  PageHeader,
  selectCls,
  smallInputCls,
  useAction,
} from "@/components/sys/admin/common";
import { HoursEditor, hoursProblem } from "@/components/sys/admin/hours-editor";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/perfil")({ component: MinhaArea });

const KEYS = [["meu-perfil"], ["barbers"], ["barber_hours"], ["blocks"], ["me"]];
const STEP: Record<ChecklistItem, { t: string; d: string; href: string }> = {
  perfil: { t: "Conferir o perfil", d: "Nome de exibição, apresentação e foto.", href: "#perfil" },
  dias: {
    t: "Definir os dias de trabalho",
    d: "Marque os dias em que você atende.",
    href: "#horarios",
  },
  horarios: {
    t: "Configurar horários e intervalos",
    d: "Turnos de cada dia e a pausa do almoço.",
    href: "#horarios",
  },
  servicos: {
    t: "Conferir os serviços autorizados",
    d: "Veja o que você pode atender.",
    href: "#servicos",
  },
  disponibilidade: {
    t: "Revisar a disponibilidade",
    d: "Fica pronta quando há serviço autorizado e horário livre nos próximos 14 dias.",
    href: "#horarios",
  },
  agenda: { t: "Consultar a agenda", d: "Abra sua agenda pelo menos uma vez.", href: "#agenda" },
};

function MinhaArea() {
  const me = useMe();
  const q = useQuery({ queryKey: ["meu-perfil"], queryFn: api.myProfile, enabled: !!me.barber_id });
  if (!me.barber_id)
    return (
      <EmptyState
        title="Acesso sem profissional vinculado"
        text="Peça ao proprietário para vincular o seu acesso a um profissional."
      />
    );
  if (q.isLoading) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return <Body p={q.data!} />;
}

function Body({ p }: { p: MyProfile }) {
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const nav = useNavigate();
  const done = p.checklist.filter((c) => c.feito).length;
  const markAgenda = useAction(() => api.markOnboarding("agenda"), undefined, KEYS);
  return (
    <div className="min-w-0">
      <PageHeader
        eyebrow="Minha área"
        title={`Olá, ${(p.display_name || p.barber.name).split(" ")[0]}`}
        text="Sua agenda, seus horários e seu perfil. As mudanças valem na hora para as reservas do site."
      />
      <div className="app-page grid gap-4">
        <Card
          title={
            done === p.checklist.length
              ? "Tudo configurado"
              : `Primeiros passos · ${done} de ${p.checklist.length}`
          }
        >
          <div
            className="mb-4 h-2 overflow-hidden rounded-full bg-secondary"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={p.checklist.length}
            aria-valuenow={done}
            aria-label="Progresso da configuração"
          >
            <span
              className="block h-full bg-primary transition-[width] duration-500"
              style={{ width: `${(done / p.checklist.length) * 100}%` }}
            />
          </div>
          <ol className="grid gap-2 sm:grid-cols-2">
            {p.checklist.map((c, i) => (
              <li key={c.item}>
                <a
                  href={c.item === "agenda" ? undefined : STEP[c.item].href}
                  onClick={
                    c.item === "agenda"
                      ? (e) => {
                          e.preventDefault();
                          markAgenda.mutate(undefined, {
                            onSettled: () => nav({ to: "/admin/agenda" }),
                          });
                        }
                      : undefined
                  }
                  role={c.item === "agenda" ? "button" : undefined}
                  tabIndex={0}
                  className="flex min-h-14 cursor-pointer gap-3 rounded-md border border-border p-3 hover:border-gold/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                >
                  {c.feito ? (
                    <Check className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-label="Feito" />
                  ) : (
                    <CircleDashed
                      className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground"
                      aria-label="Pendente"
                    />
                  )}
                  <span>
                    <span
                      className={cn(
                        "block text-sm font-medium",
                        c.feito && "text-muted-foreground",
                      )}
                    >
                      {i + 1}. {STEP[c.item].t}
                    </span>
                    <span className="block text-xs text-muted-foreground">{STEP[c.item].d}</span>
                  </span>
                </a>
              </li>
            ))}
          </ol>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card
            title="Próximos atendimentos"
            action={
              <Btn
                variant="outline"
                onClick={() =>
                  markAgenda.mutate(undefined, { onSettled: () => nav({ to: "/admin/agenda" }) })
                }
              >
                <CalendarDays /> Abrir agenda
              </Btn>
            }
          >
            <div id="agenda" />
            {p.proximos.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum atendimento marcado por enquanto.
              </p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {p.proximos.map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-wrap justify-between gap-2 rounded-md border border-border px-3 py-2"
                  >
                    <span>
                      {fmtDateTime(a.starts_at, tz)} · {a.servico}
                    </span>
                    <span className="text-muted-foreground">
                      {a.cliente} · {STATUS_LABEL[a.status]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Perfil p={p} />
        </div>
        <Horarios p={p} tz={tz} />
        <Folgas p={p} tz={tz} />
        <Servicos p={p} />
      </div>
    </div>
  );
}

function Locked({ what }: { what: string }) {
  return (
    <p className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm text-muted-foreground">
      <Lock className="h-4 w-4" aria-hidden /> O proprietário não liberou a alteração de {what}.
      Fale com ele se precisar mudar algo.
    </p>
  );
}

/** Avisa antes de sair da página com alterações não salvas. */
function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
}

function Perfil({ p }: { p: MyProfile }) {
  const [name, setName] = useState(p.display_name || p.barber.name);
  const [bio, setBio] = useState(p.barber.bio);
  const [photo, setPhoto] = useState(p.barber.photo_url);
  const dirty =
    name !== (p.display_name || p.barber.name) ||
    bio !== p.barber.bio ||
    photo !== p.barber.photo_url;
  useLeaveGuard(dirty);
  const save = useAction(
    () => api.updateMyProfile(name.trim(), bio.trim(), photo.trim()),
    "Perfil salvo.",
    KEYS,
  );
  const nameErr = name.trim().length < 2 ? "Mínimo 2 letras." : null;
  const photoErr =
    photo.trim() && !/^https:\/\/\S+$/.test(photo.trim())
      ? "Use um endereço que comece com https://"
      : null;
  return (
    <Card title="Perfil">
      <div id="perfil" />
      {!p.perms.perfil ? (
        <>
          <Locked what="perfil" />
          <dl className="mt-3 grid gap-1 text-sm">
            <dt className="text-muted-foreground">Nome</dt>
            <dd>{p.display_name || p.barber.name}</dd>
            <dt className="text-muted-foreground">Apresentação</dt>
            <dd>{p.barber.bio || "—"}</dd>
          </dl>
        </>
      ) : (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!nameErr && !photoErr) save.mutate(undefined);
          }}
        >
          <Field label="Nome de exibição" htmlFor="pf-name" error={nameErr}>
            <input
              id="pf-name"
              className={smallInputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
            />
          </Field>
          <Field label={`Apresentação (aparece no site) · ${bio.length}/400`} htmlFor="pf-bio">
            <textarea
              id="pf-bio"
              className={cn(smallInputCls, "h-20 py-2")}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={400}
              placeholder="Ex.: Especialista em degradê e barba."
            />
          </Field>
          <Field
            label="Foto (endereço da imagem, opcional)"
            htmlFor="pf-photo"
            error={photoErr}
            hint="Cole o link https de uma foto já publicada (ex.: do Instagram ou do Google Drive público)."
          >
            <input
              id="pf-photo"
              inputMode="url"
              className={smallInputCls}
              value={photo}
              onChange={(e) => setPhoto(e.target.value)}
              maxLength={500}
              placeholder="https://…"
            />
          </Field>
          {photo && !photoErr && (
            <img src={photo} alt="Prévia da foto" className="h-16 w-16 rounded-full object-cover" />
          )}
          <p className="text-xs text-muted-foreground">
            O nome do profissional na agenda e no site é definido pelo proprietário.
          </p>
          <Btn type="submit" disabled={!dirty || !!nameErr || !!photoErr || save.isPending}>
            {save.isPending ? <Spinner /> : <Save />} {dirty ? "Salvar perfil" : "Perfil salvo"}
          </Btn>
        </form>
      )}
    </Card>
  );
}

function ConflictList({ items, tz }: { items: Conflict[]; tz: string }) {
  return (
    <ul className="mt-2 grid max-h-48 gap-1 overflow-y-auto text-sm">
      {items.map((c) => (
        <li key={c.id}>
          {fmtDateTime(c.starts_at, tz)} · {c.servico} · {c.cliente}
        </li>
      ))}
    </ul>
  );
}

function Horarios({ p, tz }: { p: MyProfile; tz: string }) {
  const [rows, setRows] = useState<HourRow[]>(p.horarios);
  const [follow, setFollow] = useState(p.segue_barbearia);
  const [conf, setConf] = useState<Conflict[] | null>(null);
  const initial = JSON.stringify([p.horarios, p.segue_barbearia]);
  const dirty = JSON.stringify([rows, follow]) !== initial;
  useLeaveGuard(dirty);
  const err = hoursProblem(rows, follow);
  const save = useAction(
    (confirm: boolean) => api.setHours(p.barber.id, follow ? [] : rows, confirm),
    (r) =>
      r.salvo
        ? r.conflitos.length
          ? `Horários salvos. ${r.conflitos.length} atendimento(s) ficaram fora do novo horário e continuam marcados.`
          : "Horários salvos."
        : "Revise os atendimentos afetados.",
    KEYS,
  );
  const submit = (confirm: boolean) =>
    save.mutate(confirm, { onSuccess: (r) => setConf(r.salvo ? null : r.conflitos) });
  return (
    <Card title="Dias e horários de trabalho">
      <div id="horarios" />
      {!p.perms.horarios ? (
        <Locked what="horários" />
      ) : (
        <div className="grid gap-4">
          <HoursEditor
            idPrefix="mh"
            rows={rows}
            follow={follow}
            shop={p.loja}
            onChange={(r, f) => {
              setRows(r);
              setFollow(f);
            }}
          />
          <Btn
            className="justify-self-start"
            disabled={!dirty || !!err || save.isPending}
            onClick={() => submit(false)}
          >
            {save.isPending ? <Spinner /> : <Save />}{" "}
            {dirty ? "Salvar horários" : "Horários salvos"}
          </Btn>
        </div>
      )}
      <Confirm
        open={!!conf}
        onOpenChange={(o) => !o && setConf(null)}
        title={`${conf?.length ?? 0} atendimento(s) ficariam fora do novo horário`}
        text="Eles NÃO serão cancelados: continuam marcados na agenda. Se salvar, remarque-os com o cliente ou peça ajuda ao proprietário."
        confirmLabel="Salvar mesmo assim"
        onConfirm={() => submit(true)}
      >
        {conf && <ConflictList items={conf} tz={tz} />}
      </Confirm>
    </Card>
  );
}

function Folgas({ p, tz }: { p: MyProfile; tz: string }) {
  const today = todayKey(tz);
  const [kind, setKind] = useState<BlockKind>("folga");
  const [d1, setD1] = useState(today);
  const [t1, setT1] = useState("09:00");
  const [d2, setD2] = useState(today);
  const [t2, setT2] = useState("19:00");
  const [note, setNote] = useState("");
  const [conf, setConf] = useState<Conflict[] | null>(null);
  const [rm, setRm] = useState<string | null>(null);
  const starts = zoned(d1, t1, tz);
  const ends = zoned(d2, t2, tz);
  const err =
    !d1 || !d2
      ? "Informe as datas."
      : ends <= starts
        ? "O fim precisa ser depois do início."
        : null;
  const add = useAction(
    (confirm: boolean) =>
      api.addBlock({ barber: p.barber.id, kind, starts_at: starts, ends_at: ends, note, confirm }),
    (r) => (r.salvo ? "Período bloqueado na sua agenda." : "Revise os atendimentos afetados."),
    KEYS,
  );
  const del = useAction((id: string) => api.removeBlock(id), "Bloqueio removido.", KEYS);
  const submit = (confirm: boolean) =>
    add.mutate(confirm, {
      onSuccess: (r) => {
        setConf(r.salvo ? null : r.conflitos);
        if (r.salvo) setNote("");
      },
    });
  return (
    <Card title="Folgas e bloqueios">
      {!p.perms.horarios ? (
        <Locked what="folgas e bloqueios" />
      ) : (
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (!err) submit(false);
          }}
        >
          <Field label="Tipo" htmlFor="bl-kind">
            <select
              id="bl-kind"
              className={selectCls}
              value={kind}
              onChange={(e) => setKind(e.target.value as BlockKind)}
            >
              {(["folga", "ferias", "bloqueio", "intervalo"] as BlockKind[]).map((k) => (
                <option key={k} value={k}>
                  {BLOCK_LABEL[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="De" htmlFor="bl-d1">
            <input
              id="bl-d1"
              type="date"
              min={today}
              className={smallInputCls}
              value={d1}
              onChange={(e) => {
                setD1(e.target.value);
                if (e.target.value > d2) setD2(e.target.value);
              }}
            />
          </Field>
          <Field label="Hora" htmlFor="bl-t1">
            <input
              id="bl-t1"
              type="time"
              className={smallInputCls}
              value={t1}
              onChange={(e) => setT1(e.target.value)}
            />
          </Field>
          <Field label="Até" htmlFor="bl-d2">
            <input
              id="bl-d2"
              type="date"
              min={d1}
              className={smallInputCls}
              value={d2}
              onChange={(e) => setD2(e.target.value)}
            />
          </Field>
          <Field label="Hora" htmlFor="bl-t2">
            <input
              id="bl-t2"
              type="time"
              className={smallInputCls}
              value={t2}
              onChange={(e) => setT2(e.target.value)}
            />
          </Field>
          <Field label="Observação" htmlFor="bl-note">
            <input
              id="bl-note"
              className={smallInputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder="Opcional"
            />
          </Field>
          {err && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2 lg:col-span-6">
              {err}
            </p>
          )}
          <Btn
            type="submit"
            className="justify-self-start sm:col-span-2 lg:col-span-6"
            disabled={!!err || add.isPending}
          >
            {add.isPending ? <Spinner /> : <Plus />} Bloquear período
          </Btn>
        </form>
      )}
      <ul className="mt-4 grid gap-2 text-sm">
        {p.bloqueios.length === 0 && (
          <li className="text-muted-foreground">Nenhuma folga ou bloqueio futuro.</li>
        )}
        {p.bloqueios.map((b) => (
          <li
            key={b.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
          >
            <span>
              <strong>{BLOCK_LABEL[b.kind]}</strong> · {fmtDateTime(b.starts_at, tz)} até{" "}
              {fmtDateTime(b.ends_at, tz)}
              {b.note && <span className="text-muted-foreground"> · {b.note}</span>}
              {b.geral && (
                <span className="block text-xs text-muted-foreground">
                  vale para a barbearia inteira (definido pelo proprietário)
                </span>
              )}
            </span>
            {!b.geral && p.perms.horarios && (
              <Btn
                variant="ghost"
                className="w-10 px-0"
                aria-label="Remover bloqueio"
                onClick={() => setRm(b.id)}
              >
                <Trash2 />
              </Btn>
            )}
          </li>
        ))}
      </ul>
      <Confirm
        open={!!conf}
        onOpenChange={(o) => !o && setConf(null)}
        title={`${conf?.length ?? 0} atendimento(s) neste período`}
        text="Bloquear não cancela esses atendimentos: eles continuam marcados. O bloqueio só impede novas reservas."
        confirmLabel="Bloquear mesmo assim"
        onConfirm={() => submit(true)}
      >
        {conf && <ConflictList items={conf} tz={tz} />}
      </Confirm>
      <Confirm
        open={!!rm}
        onOpenChange={(o) => !o && setRm(null)}
        title="Remover este bloqueio?"
        text="O período volta a aceitar reservas."
        confirmLabel="Remover"
        destructive
        onConfirm={() => {
          if (rm) del.mutate(rm);
          setRm(null);
        }}
      />
    </Card>
  );
}

function Servicos({ p }: { p: MyProfile }) {
  const mark = useAction(
    () => api.markOnboarding("servicos"),
    "Obrigado! Serviços conferidos.",
    KEYS,
  );
  const conferido = p.checklist.find((c) => c.item === "servicos")?.feito;
  const mine = p.servicos.filter((s) => s.autorizado);
  return (
    <Card
      title="Serviços"
      action={
        !conferido && mine.length > 0 ? (
          <Btn variant="outline" disabled={mark.isPending} onClick={() => mark.mutate(undefined)}>
            <Check /> Conferi meus serviços
          </Btn>
        ) : undefined
      }
    >
      <div id="servicos" />
      {mine.length === 0 && (
        <p className="mb-3 text-sm text-amber-300">
          Nenhum serviço autorizado ainda: você não aparece para reservas. Fale com o proprietário.
        </p>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {p.servicos.map((s) => (
          <li
            key={s.id}
            className={cn(
              "flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm",
              s.autorizado ? "border-gold/40" : "border-border text-muted-foreground",
            )}
          >
            <span>
              {s.autorizado ? (
                <Check className="mr-1 inline h-4 w-4 text-success" aria-label="Autorizado" />
              ) : (
                <span className="sr-only">Não autorizado: </span>
              )}
              {s.name}
            </span>
            <span className="num text-xs">
              {money(s.price_cents)} · {durationLabel(s.duration_min)}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        Quais serviços você atende, preços e durações são definidos pelo proprietário.
      </p>
    </Card>
  );
}
