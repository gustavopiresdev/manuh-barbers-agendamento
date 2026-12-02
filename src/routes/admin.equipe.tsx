import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { KeyRound, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import * as api from "@/lib/sys/api";
import { useIsOwner, useMe } from "@/lib/sys/auth";
import { useBarberServices, useBarbers, useHours, useServices } from "@/lib/sys/queries";
import { WEEKDAYS } from "@/lib/sys/time";
import { centsToInput, durationLabel, money, parseMoney } from "@/lib/sys/format";
import type { Barber, BarberHour, Role, Service } from "@/lib/sys/types";
import { Confirm, EmptyState, ErrorState, Field, Skeleton, Spinner } from "@/components/sys/ui";
import {
  Btn,
  Card,
  PageHeader,
  Segmented,
  selectCls,
  smallInputCls,
  useAction,
} from "@/components/sys/admin/common";

export const Route = createFileRoute("/admin/equipe")({ component: Equipe });
const CAT = [["services"], ["barbers"], ["barber_services"], ["barber_hours"], ["staff"]];

function Equipe() {
  const owner = useIsOwner();
  const [tab, setTab] = useState<"servicos" | "profissionais" | "acessos">("servicos");
  if (!owner)
    return (
      <EmptyState
        title="Acesso do proprietário"
        text="Somente o proprietário altera serviços e equipe."
      />
    );
  return (
    <div>
      <PageHeader eyebrow="Cadastro" title="Serviços e profissionais" />
      <div className="mb-5">
        <Segmented
          label="Seção"
          value={tab}
          onChange={setTab}
          options={[
            { value: "servicos", label: "Serviços" },
            { value: "profissionais", label: "Profissionais" },
            { value: "acessos", label: "Acessos" },
          ]}
        />
      </div>
      <div key={tab} className="app-page">
        {tab === "servicos" ? (
          <Servicos />
        ) : tab === "profissionais" ? (
          <Profissionais />
        ) : (
          <Acessos />
        )}
      </div>
    </div>
  );
}

/* ---------------- serviços ---------------- */
function Servicos() {
  const services = useServices();
  const [edit, setEdit] = useState<Partial<Service> | null>(null);
  if (services.error)
    return <ErrorState error={services.error} onRetry={() => services.refetch()} />;
  if (!services.data) return <Skeleton className="h-60" />;
  return (
    <>
      <div className="mb-3 flex justify-end">
        <Btn
          onClick={() =>
            setEdit({
              name: "",
              description: "",
              price_cents: null,
              duration_min: 30,
              active: false,
              sort: services.data.length + 1,
            })
          }
        >
          <Plus /> Novo serviço
        </Btn>
      </div>
      <div className="stagger grid gap-3 md:grid-cols-2">
        {services.data.map((s) => (
          <div key={s.id} className="panel panel-hover flex items-start gap-4 p-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="font-display text-lg uppercase">{s.name}</p>
                {!s.active && (
                  <span className="rounded-full border border-border px-2 py-0.5 text-[10px] uppercase text-muted-foreground">
                    inativo
                  </span>
                )}
              </div>
              <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{s.description}</p>
              <p className="mt-2 text-sm">
                <span className="num text-gold">
                  {s.price_cents == null ? "Preço a definir" : money(s.price_cents)}
                </span>{" "}
                <span className="text-muted-foreground">· {durationLabel(s.duration_min)}</span>
              </p>
            </div>
            <Btn
              variant="ghost"
              className="w-10 px-0"
              aria-label={`Editar ${s.name}`}
              onClick={() => setEdit(s)}
            >
              <Pencil />
            </Btn>
          </div>
        ))}
      </div>
      <ServiceDialog value={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function ServiceDialog({
  value,
  onClose,
}: {
  value: Partial<Service> | null;
  onClose: () => void;
}) {
  const [f, setF] = useState<Partial<Service>>({});
  const [price, setPrice] = useState("");
  const [del, setDel] = useState(false);
  useEffect(() => {
    if (value) {
      setF(value);
      setPrice(centsToInput(value.price_cents));
    }
  }, [value]);
  const cents = price.trim() ? parseMoney(price) : null;
  const save = useAction(
    () => api.upsertService({ ...f, name: (f.name ?? "").trim(), price_cents: cents }),
    "Serviço salvo.",
    CAT,
  );
  const remove = useAction(() => api.deleteService(f.id!), "Serviço excluído.", CAT);
  const err = !f.name?.trim()
    ? "Informe o nome."
    : f.active && cents == null
      ? "Para ativar, informe o preço."
      : !f.duration_min || f.duration_min < 5
        ? "Duração mínima de 5 minutos."
        : null;
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-border bg-popover sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{f.id ? "Editar serviço" : "Novo serviço"}</DialogTitle>
          <DialogDescription>
            Mudanças de preço valem para novas reservas; as já feitas mantêm o valor combinado.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Nome" htmlFor="sv-name">
            <input
              id="sv-name"
              className={smallInputCls}
              value={f.name ?? ""}
              onChange={(e) => setF({ ...f, name: e.target.value })}
              maxLength={80}
            />
          </Field>
          <Field label="Descrição" htmlFor="sv-desc">
            <textarea
              id="sv-desc"
              className={`${smallInputCls} h-20 py-2`}
              value={f.description ?? ""}
              onChange={(e) => setF({ ...f, description: e.target.value })}
              maxLength={400}
            />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Preço (R$)" htmlFor="sv-price">
              <input
                id="sv-price"
                inputMode="decimal"
                className={smallInputCls}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0,00"
              />
            </Field>
            <Field label="Duração (min)" htmlFor="sv-dur">
              <input
                id="sv-dur"
                type="number"
                min={5}
                max={480}
                step={5}
                className={smallInputCls}
                value={f.duration_min ?? 30}
                onChange={(e) => setF({ ...f, duration_min: +e.target.value })}
              />
            </Field>
            <Field label="Ordem" htmlFor="sv-sort">
              <input
                id="sv-sort"
                type="number"
                className={smallInputCls}
                value={f.sort ?? 0}
                onChange={(e) => setF({ ...f, sort: +e.target.value })}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!f.active}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />{" "}
            Disponível para reserva no site
          </label>
          {err && <p className="text-xs text-destructive">{err}</p>}
          <div className="flex justify-between gap-2">
            {f.id ? (
              <Btn variant="danger" onClick={() => setDel(true)}>
                <Trash2 /> Excluir
              </Btn>
            ) : (
              <span />
            )}
            <Btn
              disabled={!!err || save.isPending}
              onClick={() => save.mutate(undefined, { onSuccess: onClose })}
            >
              {save.isPending && <Spinner />} Salvar
            </Btn>
          </div>
        </div>
        <Confirm
          open={del}
          onOpenChange={setDel}
          title="Excluir serviço?"
          text="Se ele já foi usado em agendamentos, a exclusão é bloqueada: desative-o."
          destructive
          confirmLabel="Excluir"
          onConfirm={() => {
            remove.mutate(undefined, { onSuccess: onClose });
            setDel(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- profissionais ---------------- */
function Profissionais() {
  const barbers = useBarbers();
  const services = useServices();
  const links = useBarberServices();
  const [edit, setEdit] = useState<Partial<Barber> | null>(null);
  if (barbers.error) return <ErrorState error={barbers.error} onRetry={() => barbers.refetch()} />;
  if (!barbers.data || !services.data || !links.data) return <Skeleton className="h-60" />;
  const atendendo = barbers.data.filter((b) => b.active).length;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          Atendendo agora: <strong className="text-foreground">{atendendo} de 3</strong>. Conta o
          proprietário e até 2 barbeiros. Quem recebe convite de acesso é um destes profissionais.
        </p>
        <Btn
          onClick={() =>
            setEdit({
              name: "",
              bio: "",
              photo_url: "",
              // já há 3 atendendo? o novo começa desmarcado (a agenda não aceita o quarto)
              active: atendendo < 3,
              sort: barbers.data.length + 1,
            })
          }
        >
          <UserPlus /> Novo profissional
        </Btn>
      </div>
      {barbers.data.length === 0 ? (
        <EmptyState title="Nenhum profissional" text="Cadastre quem atende para montar a agenda." />
      ) : (
        <div className="stagger grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {barbers.data.map((b) => {
            const svc = links.data
              .filter((l) => l.barber_id === b.id)
              .map((l) => services.data.find((s) => s.id === l.service_id)?.name)
              .filter(Boolean);
            return (
              <div key={b.id} className="panel panel-hover p-4">
                <div className="flex items-center gap-3">
                  {b.photo_url ? (
                    <img src={b.photo_url} alt="" className="h-12 w-12 rounded-full object-cover" />
                  ) : (
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-secondary font-display text-lg text-gold">
                      {b.name.slice(0, 1)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{b.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {b.active ? "Atendendo" : "Inativo"}
                    </p>
                  </div>
                  <Btn
                    variant="ghost"
                    className="w-10 px-0"
                    aria-label={`Editar ${b.name}`}
                    onClick={() => setEdit(b)}
                  >
                    <Pencil />
                  </Btn>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  {svc.length ? svc.join(" · ") : "Nenhum serviço vinculado"}
                </p>
              </div>
            );
          })}
        </div>
      )}
      <BarberDialog
        value={edit}
        onClose={() => setEdit(null)}
        outrosAtivos={barbers.data.filter((b) => b.active && b.id !== edit?.id).length}
      />
    </>
  );
}

type Shift = { starts: string; ends: string };
function BarberDialog({
  value,
  onClose,
  outrosAtivos = 0,
}: {
  value: Partial<Barber> | null;
  onClose: () => void;
  /** quantos outros profissionais já estão atendendo (sem contar este) */
  outrosAtivos?: number;
}) {
  const services = useServices();
  const links = useBarberServices();
  const shopHours = useHours();
  const allHours = useQuery({
    queryKey: ["barber_hours"],
    queryFn: api.getBarberHours,
    enabled: !!value,
  });
  const [f, setF] = useState<Partial<Barber>>({});
  const [sel, setSel] = useState<string[]>([]);
  const [precos, setPrecos] = useState<Record<string, string>>({});
  const [own, setOwn] = useState(false);
  const [week, setWeek] = useState<Shift[][]>(Array.from({ length: 7 }, () => []));
  const [busy, setBusy] = useState(false);
  const save = useAction(
    async () => {
      setBusy(true);
      try {
        let id = f.id;
        const payload = {
          name: (f.name ?? "").trim(),
          bio: f.bio ?? "",
          photo_url: f.photo_url ?? "",
          active: f.active ?? true,
          sort: f.sort ?? 0,
        };
        id = (await api.upsertBarber(id ? { ...payload, id } : payload)).id;
        if (!id) throw new Error("NAO_ENCONTRADO");
        await api.setBarberServices(id, sel);
        // preço próprio deste profissional (vazio = usa o preço padrão do serviço)
        for (const sid of sel) {
          const txt = (precos[sid] ?? "").trim();
          const reais = txt ? Number(txt.replace(/\./g, "").replace(",", ".")) : NaN;
          const centavos = Number.isFinite(reais) && reais >= 0 ? Math.round(reais * 100) : null;
          await api.saveBarberPrice(id, sid, centavos);
        }
        const hr = await api.setBarberHours(
          id,
          own
            ? week.flatMap((sh, weekday) =>
                sh.filter((s) => s.starts < s.ends).map((s) => ({ weekday, ...s })),
              )
            : [],
        );
        if (hr.conflitos.length)
          toast.warning(
            `${hr.conflitos.length} atendimento(s) ficaram fora do novo expediente e continuam marcados. Remarque pela Agenda.`,
          );
      } finally {
        setBusy(false);
      }
    },
    "Profissional salvo.",
    CAT,
  );

  useEffect(() => {
    if (!value) return;
    setF(value);
    const meus = (links.data ?? []).filter((l) => l.barber_id === value.id);
    setSel(meus.map((l) => l.service_id));
    setPrecos(
      Object.fromEntries(
        meus
          .filter((l) => l.price_cents != null)
          .map((l) => [
            l.service_id,
            ((l.price_cents as number) / 100).toFixed(2).replace(".", ","),
          ]),
      ),
    );
    const mine = (allHours.data ?? []).filter((h: BarberHour) => h.barber_id === value.id);
    setOwn(mine.length > 0);
    setWeek(
      Array.from({ length: 7 }, (_, d) =>
        mine
          .filter((h) => h.weekday === d)
          .map((h) => ({ starts: h.starts.slice(0, 5), ends: h.ends.slice(0, 5) })),
      ),
    );
  }, [value, links.data, allHours.data]);

  const setShift = (d: number, i: number, k: keyof Shift, v: string) =>
    setWeek(
      week.map((sh, j) => (j === d ? sh.map((s, x) => (x === i ? { ...s, [k]: v } : s)) : sh)),
    );
  const bad = week.some((sh) => sh.some((s) => s.starts >= s.ends));
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto border-border bg-popover sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{f.id ? "Editar profissional" : "Novo profissional"}</DialogTitle>
          <DialogDescription>
            Serviços e expediente definem os horários oferecidos no site.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-[1fr_90px] gap-3">
            <Field label="Nome" htmlFor="br-name">
              <input
                id="br-name"
                className={smallInputCls}
                value={f.name ?? ""}
                onChange={(e) => setF({ ...f, name: e.target.value })}
                maxLength={80}
              />
            </Field>
            <Field label="Ordem" htmlFor="br-sort">
              <input
                id="br-sort"
                type="number"
                className={smallInputCls}
                value={f.sort ?? 0}
                onChange={(e) => setF({ ...f, sort: +e.target.value })}
              />
            </Field>
          </div>
          <Field label="Especialidade (aparece no site)" htmlFor="br-bio">
            <input
              id="br-bio"
              className={smallInputCls}
              value={f.bio ?? ""}
              onChange={(e) => setF({ ...f, bio: e.target.value })}
              maxLength={400}
            />
          </Field>
          <p className="rounded-md border border-border bg-[#0f1216] px-3 py-2 text-xs text-muted-foreground">
            A remuneração (percentual ou valor fixo, com vigência e histórico) é definida em{" "}
            <Link to="/admin/remuneracao" className="text-gold underline-offset-4 hover:underline">
              Gestão → Remuneração
            </Link>
            .
          </p>
          <Field label="Foto (URL, opcional)" htmlFor="br-photo">
            <input
              id="br-photo"
              className={smallInputCls}
              value={f.photo_url ?? ""}
              onChange={(e) => setF({ ...f, photo_url: e.target.value })}
              placeholder="https://…"
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.active ?? true}
              disabled={!(f.active ?? true) && outrosAtivos >= 3}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />{" "}
            Atendendo (aparece na agenda e no site)
          </label>
          {!(f.active ?? true) && outrosAtivos >= 3 && (
            <p className="text-xs text-muted-foreground">
              A agenda já tem 3 profissionais atendendo (o proprietário + 2 barbeiros). Para ativar
              este, desative um dos outros antes.
            </p>
          )}
          <fieldset className="grid gap-1.5">
            <legend className="mb-1 text-xs uppercase text-muted-foreground">
              Serviços que realiza
            </legend>
            <div className="grid grid-cols-2 gap-1.5">
              {(services.data ?? []).map((s) => (
                <label
                  key={s.id}
                  className="flex items-center gap-2 rounded border border-border px-2.5 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={sel.includes(s.id)}
                    onChange={(e) =>
                      setSel(e.target.checked ? [...sel, s.id] : sel.filter((x) => x !== s.id))
                    }
                  />{" "}
                  <span className="truncate">{s.name}</span>
                </label>
              ))}
            </div>
            {sel.length > 0 && (
              <div className="mt-2 grid gap-2">
                <p className="text-xs text-muted-foreground">
                  Preço deste profissional (em reais). Vazio = usa o preço padrão do serviço.
                </p>
                {(services.data ?? [])
                  .filter((s) => sel.includes(s.id))
                  .map((s) => (
                    <div
                      key={s.id}
                      className="grid grid-cols-[1fr_120px] items-center gap-2 text-sm"
                    >
                      <span className="truncate">{s.name}</span>
                      <input
                        aria-label={`Preço de ${s.name} para ${f.name ?? "este profissional"}`}
                        inputMode="decimal"
                        className={smallInputCls}
                        placeholder={
                          s.price_cents != null
                            ? (s.price_cents / 100).toFixed(2).replace(".", ",")
                            : "0,00"
                        }
                        value={precos[s.id] ?? ""}
                        onChange={(e) => setPrecos({ ...precos, [s.id]: e.target.value })}
                      />
                    </div>
                  ))}
              </div>
            )}
          </fieldset>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-xs uppercase text-muted-foreground">Expediente</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!own} onChange={(e) => setOwn(!e.target.checked)} />{" "}
              Segue o horário da barbearia
            </label>
            {own &&
              WEEKDAYS.map((w, d) => {
                const shop = shopHours.data?.find((h) => h.weekday === d);
                return (
                  <div
                    key={w}
                    className="grid grid-cols-[84px_minmax(0,1fr)] items-start gap-2 text-sm"
                  >
                    <span className="pt-2">
                      {w.slice(0, 3)}
                      {shop?.closed && (
                        <span className="block text-[10px] text-muted-foreground">
                          loja fechada
                        </span>
                      )}
                    </span>
                    <div className="grid gap-1.5">
                      {week[d]!.map((s, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <input
                            type="time"
                            className={smallInputCls}
                            value={s.starts}
                            onChange={(e) => setShift(d, i, "starts", e.target.value)}
                            aria-label={`${w} início`}
                          />
                          <span className="text-muted-foreground">–</span>
                          <input
                            type="time"
                            className={smallInputCls}
                            value={s.ends}
                            onChange={(e) => setShift(d, i, "ends", e.target.value)}
                            aria-label={`${w} fim`}
                          />
                          <button
                            className="px-1 text-muted-foreground hover:text-destructive"
                            aria-label="Remover turno"
                            onClick={() =>
                              setWeek(
                                week.map((sh, j) => (j === d ? sh.filter((_, x) => x !== i) : sh)),
                              )
                            }
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      {week[d]!.length < 3 && (
                        <button
                          className="justify-self-start text-xs text-gold"
                          onClick={() =>
                            setWeek(
                              week.map((sh, j) =>
                                j === d
                                  ? [
                                      ...sh,
                                      {
                                        starts: sh.length ? "13:00" : "09:00",
                                        ends: sh.length ? "19:00" : "12:00",
                                      },
                                    ]
                                  : sh,
                              ),
                            )
                          }
                        >
                          + turno
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            {own && (
              <p className="text-xs text-muted-foreground">
                Dias sem turno = não atende. O expediente sempre fica dentro do horário da
                barbearia.
              </p>
            )}
          </fieldset>
          {bad && (
            <p className="text-xs text-destructive">
              Cada turno precisa terminar depois de começar.
            </p>
          )}
          <Btn
            disabled={!f.name?.trim() || bad || busy}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            {busy && <Spinner />} Salvar
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- acessos ---------------- */
function Acessos() {
  const me = useMe();
  const staff = useQuery({ queryKey: ["staff"], queryFn: api.listStaff });
  const barbers = useBarbers();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("barbeiro");
  const [barber, setBarber] = useState("");
  const [name, setName] = useState("");
  const [rm, setRm] = useState<string | null>(null);
  const add = useAction(
    () => api.setStaff(email.trim(), role, barber || null, name.trim()),
    "Acesso liberado.",
    CAT,
  );
  const remove = useAction((id: string) => api.removeStaff(id), "Acesso removido.", CAT);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Equipe com acesso">
        {staff.isLoading ? (
          <Skeleton className="h-24" />
        ) : (
          <ul className="grid gap-2">
            {(staff.data ?? []).map((s) => (
              <li
                key={s.user_id}
                className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5 text-sm"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {s.display_name || (s.user_id === me.user_id ? "Você" : "Sem nome")}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {s.role === "dono"
                      ? "Proprietário"
                      : `Barbeiro · ${barbers.data?.find((b) => b.id === s.barber_id)?.name ?? "—"}`}
                  </span>
                </span>
                {s.user_id !== me.user_id && (
                  <Btn
                    variant="ghost"
                    className="w-10 px-0"
                    aria-label="Remover acesso"
                    onClick={() => setRm(s.user_id)}
                  >
                    <Trash2 />
                  </Btn>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Liberar acesso">
        <p className="mb-3 rounded-md border border-gold/40 bg-[var(--gold-soft)] px-3 py-2 text-sm">
          Para cadastrar colaboradores, use{" "}
          <Link to="/admin/colaboradores" className="text-gold underline-offset-4 hover:underline">
            Gestão → Equipe
          </Link>
          : o convite é enviado pelo próprio sistema, sem abrir o Supabase. Esta área serve só para
          vincular um login que já existe (por exemplo, um segundo proprietário).
        </p>
        <ol className="mb-4 list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
          <li>
            No Supabase, vá em Authentication → Users → Add user e crie o login (e-mail e senha).
          </li>
          <li>Informe o mesmo e-mail aqui e escolha o papel.</li>
        </ol>
        <div className="grid gap-3">
          <Field label="E-mail do login" htmlFor="ac-email">
            <input
              id="ac-email"
              type="email"
              className={smallInputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Nome para exibir" htmlFor="ac-name">
            <input
              id="ac-name"
              className={smallInputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Papel" htmlFor="ac-role">
              <select
                id="ac-role"
                className={selectCls}
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
              >
                <option value="barbeiro">Barbeiro (própria agenda)</option>
                <option value="dono">Proprietário (tudo)</option>
              </select>
            </Field>
            <Field label="Profissional" htmlFor="ac-bar">
              <select
                id="ac-bar"
                className={selectCls}
                value={barber}
                onChange={(e) => setBarber(e.target.value)}
              >
                <option value="">—</option>
                {(barbers.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Btn
            disabled={!email.includes("@") || (role === "barbeiro" && !barber) || add.isPending}
            onClick={() =>
              add.mutate(undefined, {
                onSuccess: () => {
                  setEmail("");
                  setName("");
                },
              })
            }
          >
            <KeyRound /> Liberar acesso
          </Btn>
        </div>
      </Card>
      <Confirm
        open={!!rm}
        onOpenChange={(o) => !o && setRm(null)}
        title="Remover acesso?"
        text="A pessoa perde o acesso à central imediatamente. O login continua existindo no Supabase."
        destructive
        confirmLabel="Remover"
        onConfirm={() => {
          if (rm) remove.mutate(rm);
          setRm(null);
        }}
      />
    </div>
  );
}
