import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { toast } from "sonner";
import * as api from "@/lib/sys/api";
import { useIsOwner } from "@/lib/sys/auth";
import { useHours, useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, WEEKDAYS, fmtDateTime } from "@/lib/sys/time";
import { WHATSAPP_EXIBICAO, WHATSAPP_OFICIAL } from "@/lib/whatsapp";
import type { AppError } from "@/lib/sys/errors";
import type { BusinessHour, Settings } from "@/lib/sys/types";
import { EmptyState, ErrorState, Field, Skeleton, Spinner } from "@/components/sys/ui";
import { Btn, Card, PageHeader, smallInputCls } from "@/components/sys/admin/common";

export const Route = createFileRoute("/admin/configuracoes")({ component: Config });

function Config() {
  const owner = useIsOwner();
  const settings = useSettings();
  const hours = useHours();
  if (!owner)
    return (
      <EmptyState
        title="Acesso do proprietário"
        text="Somente o proprietário altera as configurações."
      />
    );
  if (settings.error || hours.error)
    return (
      <ErrorState
        error={settings.error || hours.error}
        onRetry={() => {
          settings.refetch();
          hours.refetch();
        }}
      />
    );
  if (!settings.data || !hours.data) return <Skeleton className="h-96" />;
  return (
    <div>
      <PageHeader eyebrow="Ajustes" title="Configurações" />
      <div className="stagger grid gap-4 xl:grid-cols-2">
        <ShopForm s={settings.data} />
        <HoursForm rows={hours.data} />
        <RulesForm s={settings.data} />
        <GrowthForm s={settings.data} />
        <NotifForm s={settings.data} />
        <Audit />
      </div>
    </div>
  );
}

function useSaveSettings() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    save: async (patch: Partial<Settings>) => {
      setBusy(true);
      try {
        await api.saveSettings(patch);
        await qc.invalidateQueries({ queryKey: ["settings"] });
        toast.success("Configurações salvas.");
      } catch (e) {
        toast.error((e as AppError).message);
      } finally {
        setBusy(false);
      }
    },
  };
}

function ShopForm({ s }: { s: Settings }) {
  const [f, setF] = useState(s);
  useEffect(() => setF(s), [s]);
  const { busy, save } = useSaveSettings();
  return (
    <Card title="Barbearia">
      <div className="grid gap-3">
        <Field label="Nome" htmlFor="st-nome">
          <input
            id="st-nome"
            className={smallInputCls}
            value={f.nome}
            onChange={(e) => setF({ ...f, nome: e.target.value })}
            maxLength={80}
          />
        </Field>
        <Field
          label="WhatsApp oficial"
          htmlFor="st-wa"
          hint="Número único usado em todos os botões do site e do painel. Para trocar, edite src/config/barbearia.ts."
        >
          <input
            id="st-wa"
            className={`${smallInputCls} opacity-80`}
            value={WHATSAPP_EXIBICAO}
            readOnly
            aria-readonly
          />
        </Field>
        <Field label="Endereço" htmlFor="st-end">
          <input
            id="st-end"
            className={smallInputCls}
            value={f.endereco}
            onChange={(e) => setF({ ...f, endereco: e.target.value })}
            maxLength={200}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Instagram (link)" htmlFor="st-ig">
            <input
              id="st-ig"
              className={smallInputCls}
              value={f.instagram}
              onChange={(e) => setF({ ...f, instagram: e.target.value })}
              placeholder="https://instagram.com/…"
            />
          </Field>
          <Field label="E-mail" htmlFor="st-email">
            <input
              id="st-email"
              type="email"
              className={smallInputCls}
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Logo (URL, opcional)" htmlFor="st-logo">
          <input
            id="st-logo"
            className={smallInputCls}
            value={f.logo_url}
            onChange={(e) => setF({ ...f, logo_url: e.target.value })}
          />
        </Field>
        <Btn
          disabled={busy || !f.nome.trim()}
          onClick={() =>
            save({
              nome: f.nome.trim(),
              whatsapp: WHATSAPP_OFICIAL,
              endereco: f.endereco,
              instagram: f.instagram,
              email: f.email,
              logo_url: f.logo_url,
            })
          }
        >
          {busy ? <Spinner /> : <Save />} Salvar
        </Btn>
      </div>
    </Card>
  );
}

function HoursForm({ rows }: { rows: BusinessHour[] }) {
  const qc = useQueryClient();
  const [f, setF] = useState(rows);
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(rows), [rows]);
  const bad = f.some((h) => !h.closed && (!h.opens || !h.closes || h.opens >= h.closes));
  const order = [1, 2, 3, 4, 5, 6, 0];
  const set = (wd: number, p: Partial<BusinessHour>) =>
    setF(f.map((h) => (h.weekday === wd ? { ...h, ...p } : h)));
  const save = async () => {
    setBusy(true);
    try {
      for (const h of f)
        await api.saveHour({
          ...h,
          opens: h.opens?.slice(0, 5) ?? null,
          closes: h.closes?.slice(0, 5) ?? null,
        });
      await qc.invalidateQueries({ queryKey: ["hours"] });
      toast.success("Horário de funcionamento salvo.");
    } catch (e) {
      toast.error((e as AppError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Horário de funcionamento">
      <div className="grid gap-2">
        {order.map((wd) => {
          const h = f.find((x) => x.weekday === wd)!;
          return (
            <div
              key={wd}
              className="grid grid-cols-[52px_auto_minmax(0,1fr)] items-center gap-2 text-sm sm:grid-cols-[92px_auto_minmax(0,1fr)] sm:gap-3"
            >
              <span>
                <span className="sm:hidden">{WEEKDAYS[wd]!.slice(0, 3)}</span>
                <span className="hidden sm:inline">{WEEKDAYS[wd]}</span>
              </span>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={!h.closed}
                  onChange={(e) =>
                    set(wd, {
                      closed: !e.target.checked,
                      opens: h.opens ?? "09:00",
                      closes: h.closes ?? "19:00",
                    })
                  }
                />{" "}
                <span className="sr-only sm:not-sr-only">aberto</span>
              </label>
              {h.closed ? (
                <span className="text-xs text-muted-foreground">Fechado</span>
              ) : (
                <div className="flex min-w-0 items-center gap-1.5">
                  <input
                    type="time"
                    className={`${smallInputCls} min-w-0 px-2`}
                    value={h.opens?.slice(0, 5) ?? ""}
                    onChange={(e) => set(wd, { opens: e.target.value })}
                    aria-label={`${WEEKDAYS[wd]} abre`}
                  />
                  <span className="text-muted-foreground">–</span>
                  <input
                    type="time"
                    className={`${smallInputCls} min-w-0 px-2`}
                    value={h.closes?.slice(0, 5) ?? ""}
                    onChange={(e) => set(wd, { closes: e.target.value })}
                    aria-label={`${WEEKDAYS[wd]} fecha`}
                  />
                </div>
              )}
            </div>
          );
        })}
        {bad && (
          <p className="text-xs text-destructive">
            Confira os horários: o fechamento deve ser depois da abertura.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Pausas de almoço e folgas individuais ficam no cadastro de cada profissional ou em
          bloqueios da agenda.
        </p>
        <Btn disabled={busy || bad} onClick={save}>
          {busy ? <Spinner /> : <Save />} Salvar horários
        </Btn>
      </div>
    </Card>
  );
}

function RulesForm({ s }: { s: Settings }) {
  const [f, setF] = useState(s);
  useEffect(() => setF(s), [s]);
  const { busy, save } = useSaveSettings();
  const num = (k: keyof Settings, label: string, min: number, max: number, hint?: string) => (
    <Field label={label} htmlFor={`r-${k}`} {...(hint ? { hint } : {})}>
      <input
        id={`r-${k}`}
        type="number"
        min={min}
        max={max}
        className={smallInputCls}
        value={f[k] as number}
        onChange={(e) => setF({ ...f, [k]: Math.max(min, Math.min(max, +e.target.value || min)) })}
      />
    </Field>
  );
  return (
    <Card title="Regras do agendamento online">
      <div className="grid gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.booking_enabled}
            onChange={(e) => setF({ ...f, booking_enabled: e.target.checked })}
          />{" "}
          Agendamento pelo site ativo
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.auto_confirm}
            onChange={(e) => setF({ ...f, auto_confirm: e.target.checked })}
          />{" "}
          Confirmar reservas automaticamente
        </label>
        <div className="grid grid-cols-2 gap-3">
          {num("slot_step_min", "Intervalo entre horários (min)", 5, 60)}
          {num("buffer_min", "Limpeza depois de cada atendimento (min)", 0, 60)}
          {num("min_advance_min", "Antecedência mínima (min)", 0, 10080)}
          {num("max_days_ahead", "Reservar até (dias à frente)", 1, 180)}
          {num("cancel_min_hours", "Cancelar/alterar até (h antes)", 0, 168)}
          {num("max_active_per_phone", "Reservas ativas por telefone", 1, 10)}
        </div>
        <Field label="Política de cancelamento (aparece para o cliente)" htmlFor="r-pol">
          <textarea
            id="r-pol"
            className={`${smallInputCls} h-20 py-2`}
            value={f.politica_cancelamento}
            onChange={(e) => setF({ ...f, politica_cancelamento: e.target.value })}
            maxLength={600}
          />
        </Field>
        <Btn
          disabled={busy}
          onClick={() =>
            save({
              booking_enabled: f.booking_enabled,
              auto_confirm: f.auto_confirm,
              slot_step_min: f.slot_step_min,
              buffer_min: f.buffer_min,
              min_advance_min: f.min_advance_min,
              max_days_ahead: f.max_days_ahead,
              cancel_min_hours: f.cancel_min_hours,
              max_active_per_phone: f.max_active_per_phone,
              politica_cancelamento: f.politica_cancelamento,
            })
          }
        >
          {busy ? <Spinner /> : <Save />} Salvar regras
        </Btn>
      </div>
    </Card>
  );
}

function NotifForm({ s }: { s: Settings }) {
  const [f, setF] = useState(s);
  useEffect(() => setF(s), [s]);
  const { busy, save } = useSaveSettings();
  return (
    <Card title="Notificações por WhatsApp">
      <p className="mb-3 rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
        O envio automático exige a integração com a API oficial do WhatsApp (credenciais da Meta)
        configurada no Supabase — veja SISTEMA.md. Enquanto não estiver configurada, nenhuma
        mensagem é enviada automaticamente; use o botão “Mensagem no WhatsApp” de cada agendamento.
      </p>
      <div className="grid gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.notif_whatsapp_confirmacao}
            onChange={(e) => setF({ ...f, notif_whatsapp_confirmacao: e.target.checked })}
          />{" "}
          Enviar confirmação ao reservar ou cancelar
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.notif_whatsapp_lembrete}
            onChange={(e) => setF({ ...f, notif_whatsapp_lembrete: e.target.checked })}
          />{" "}
          Enviar lembrete antes do horário
        </label>
        <Field label="Lembrete (horas antes)" htmlFor="n-h">
          <input
            id="n-h"
            type="number"
            min={1}
            max={72}
            className={smallInputCls}
            value={f.notif_lembrete_horas}
            onChange={(e) =>
              setF({ ...f, notif_lembrete_horas: Math.max(1, Math.min(72, +e.target.value || 24)) })
            }
          />
        </Field>
        <Btn
          disabled={busy}
          onClick={() =>
            save({
              notif_whatsapp_confirmacao: f.notif_whatsapp_confirmacao,
              notif_whatsapp_lembrete: f.notif_whatsapp_lembrete,
              notif_lembrete_horas: f.notif_lembrete_horas,
            })
          }
        >
          {busy ? <Spinner /> : <Save />} Salvar preferências
        </Btn>
      </div>
    </Card>
  );
}

const ACTION_LABEL: Record<string, string> = {
  reserva_site: "Reserva pelo site",
  reserva_equipe: "Agendamento pela equipe",
  cancelamento_cliente: "Cancelado pelo cliente",
  reagendamento_cliente: "Reagendado pelo cliente",
  reagendamento_equipe: "Reagendado pela equipe",
  status_confirmado: "Confirmado",
  status_concluido: "Concluído",
  status_cancelado: "Cancelado pela equipe",
  status_falta: "Falta marcada",
  remocao: "Agendamento removido",
  pagamento: "Pagamento registrado",
  estorno_pagamento: "Pagamento estornado",
  estorno_despesa: "Despesa estornada",
  anonimizacao: "Cliente anonimizado",
  equipe_acesso: "Acesso liberado",
  equipe_remocao: "Acesso removido",
  insert: "Criado",
  update: "Alterado",
  delete: "Excluído",
};
const ENTITY_LABEL: Record<string, string> = {
  appointment: "agenda",
  payment: "financeiro",
  expense: "despesas",
  expenses: "despesas",
  customer: "clientes",
  customers: "clientes",
  staff: "equipe",
  services: "serviços",
  barbers: "profissionais",
  time_blocks: "bloqueios",
  settings: "configurações",
  business_hours: "horários",
};

function Audit() {
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const q = useQuery({ queryKey: ["audit"], queryFn: api.listAudit });
  return (
    <Card title="Histórico de operações" className="xl:col-span-2">
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <p className="text-sm text-muted-foreground">Nenhuma operação registrada.</p>
      ) : (
        <ul
          tabIndex={0}
          aria-label="Histórico de operações"
          className="max-h-96 divide-y divide-border overflow-y-auto text-sm"
        >
          {q.data.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                {ACTION_LABEL[r.action] ?? r.action}{" "}
                <span className="text-muted-foreground">
                  · {ENTITY_LABEL[r.entity] ?? r.entity} · {r.actor_kind}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground num">
                {fmtDateTime(r.at, tz)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const NOTIF_LABEL: Record<string, string> = {
  pendente: "Na fila",
  processando: "Enviando",
  enviado: "Enviado",
  falhou: "Falhou",
};
function Outbox() {
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const q = useQuery({
    queryKey: ["notifications"],
    queryFn: api.listNotifications,
    refetchInterval: 30_000,
  });
  if (!q.data?.length)
    return <p className="text-xs text-muted-foreground">Nenhuma mensagem na fila.</p>;
  return (
    <div>
      <p className="mb-1.5 text-xs uppercase text-muted-foreground">Últimas mensagens</p>
      <ul className="grid gap-1 text-xs">
        {q.data.map((n) => (
          <li key={n.id} className="flex items-center justify-between gap-2">
            <span className="truncate">
              {n.kind} · {fmtDateTime(n.created_at, tz)}
              {n.last_error && <span className="text-muted-foreground"> · {n.last_error}</span>}
            </span>
            <span
              className={
                n.status === "enviado"
                  ? "text-success"
                  : n.status === "falhou"
                    ? "text-destructive"
                    : "text-muted-foreground"
              }
            >
              {NOTIF_LABEL[n.status]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* Fidelidade, aviso de retorno e clube: o que aparece no site e na central. */
function GrowthForm({ s }: { s: Settings }) {
  const [f, setF] = useState(s);
  useEffect(() => setF(s), [s]);
  const { busy, save } = useSaveSettings();
  return (
    <Card title="Fidelidade, retorno e clube">
      <div className="grid gap-4">
        <div className="grid gap-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.fidelidade_ativa}
              onChange={(e) => setF({ ...f, fidelidade_ativa: e.target.checked })}
            />{" "}
            Cartão fidelidade digital (aparece no site e na ficha do cliente)
          </label>
          <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3">
            <Field label="A cada" htmlFor="g-meta" hint="atendimentos">
              <input
                id="g-meta"
                type="number"
                min={3}
                max={50}
                className={smallInputCls}
                value={f.fidelidade_meta}
                onChange={(e) =>
                  setF({ ...f, fidelidade_meta: Math.max(3, Math.min(50, +e.target.value || 10)) })
                }
              />
            </Field>
            <Field label="Prêmio" htmlFor="g-premio">
              <input
                id="g-premio"
                className={smallInputCls}
                maxLength={120}
                value={f.fidelidade_premio}
                onChange={(e) => setF({ ...f, fidelidade_premio: e.target.value })}
              />
            </Field>
          </div>
        </div>
        <div className="grid gap-2 border-t border-border pt-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.retorno_ativo}
              onChange={(e) => setF({ ...f, retorno_ativo: e.target.checked })}
            />{" "}
            Aviso de retorno para quem sumiu
          </label>
          <Field label="Considerar sumido depois de (dias)" htmlFor="g-dias">
            <input
              id="g-dias"
              type="number"
              min={7}
              max={120}
              className={smallInputCls}
              value={f.retorno_dias}
              onChange={(e) =>
                setF({ ...f, retorno_dias: Math.max(7, Math.min(120, +e.target.value || 21)) })
              }
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.notif_whatsapp_retorno}
              onChange={(e) => setF({ ...f, notif_whatsapp_retorno: e.target.checked })}
            />{" "}
            Enviar o aviso automaticamente (exige a API oficial do WhatsApp)
          </label>
        </div>
        <label className="flex items-center gap-2 border-t border-border pt-4 text-sm">
          <input
            type="checkbox"
            checked={f.clube_ativo}
            onChange={(e) => setF({ ...f, clube_ativo: e.target.checked })}
          />{" "}
          Mostrar o clube de assinatura no site
        </label>
        <Btn
          disabled={busy || !f.fidelidade_premio.trim()}
          onClick={() =>
            save({
              fidelidade_ativa: f.fidelidade_ativa,
              fidelidade_meta: f.fidelidade_meta,
              fidelidade_premio: f.fidelidade_premio.trim(),
              retorno_ativo: f.retorno_ativo,
              retorno_dias: f.retorno_dias,
              notif_whatsapp_retorno: f.notif_whatsapp_retorno,
              clube_ativo: f.clube_ativo,
            })
          }
        >
          {busy ? <Spinner /> : <Save />} Salvar
        </Btn>
      </div>
    </Card>
  );
}
