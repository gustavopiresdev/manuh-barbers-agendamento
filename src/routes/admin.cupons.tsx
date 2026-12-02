import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import * as api from "@/lib/sys/api";
import { useIsOwner } from "@/lib/sys/auth";
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ } from "@/lib/sys/time";
import { centsToInput, money, parseMoney } from "@/lib/sys/format";
import type { Coupon } from "@/lib/sys/types";
import { Confirm, EmptyState, ErrorState, Field, Skeleton } from "@/components/sys/ui";
import {
  Btn,
  Card,
  PageHeader,
  Segmented,
  selectCls,
  smallInputCls,
  useAction,
} from "@/components/sys/admin/common";

export const Route = createFileRoute("/admin/cupons")({ component: Cupons });

const KEYS = [["coupons"]];
const CODE_RE = /^[A-Z0-9]{3,20}$/;

type Draft = {
  code: string;
  kind: "percent" | "amount";
  valor: string;
  valid_until: string;
  max_uses: string;
  active: boolean;
  isNew: boolean;
  uses: number;
};

function blank(): Draft {
  return {
    code: "",
    kind: "percent",
    valor: "",
    valid_until: "",
    max_uses: "",
    active: true,
    isNew: true,
    uses: 0,
  };
}

function fromCoupon(c: Coupon): Draft {
  return {
    code: c.code,
    kind: c.kind,
    valor: c.kind === "percent" ? String(c.value) : centsToInput(c.value),
    valid_until: c.valid_until ? c.valid_until.slice(0, 10) : "",
    max_uses: c.max_uses == null ? "" : String(c.max_uses),
    active: c.active,
    isNew: false,
    uses: c.uses,
  };
}

/** Data de validade: fim do dia, no horário de Brasília. */
function ateFimDoDia(d: string) {
  return new Date(`${d}T23:59:59-03:00`).toISOString();
}

function statusDoCupom(c: Coupon, tz: string) {
  if (!c.active) return { text: "Desligado", tone: "off" as const };
  if (c.valid_until && new Date(c.valid_until).getTime() < Date.now())
    return { text: "Vencido", tone: "late" as const };
  if (c.max_uses != null && c.uses >= c.max_uses)
    return { text: "Esgotado", tone: "late" as const };
  const ate = c.valid_until
    ? new Date(c.valid_until).toLocaleDateString("pt-BR", {
        timeZone: tz,
        day: "2-digit",
        month: "2-digit",
      })
    : null;
  return { text: ate ? `Ativo até ${ate}` : "Ativo", tone: "ok" as const };
}

function Cupons() {
  const owner = useIsOwner();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const [editing, setEditing] = useState<Draft | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Coupon | null>(null);
  const [filtro, setFiltro] = useState<"todos" | "ativos">("todos");

  const cupons = useQuery({
    queryKey: ["coupons"],
    queryFn: api.listCoupons,
    enabled: owner,
  });

  const salvar = useAction(
    (d: Draft) => {
      const valor =
        d.kind === "percent" ? Math.round(Number(d.valor.replace(",", "."))) : parseMoney(d.valor);
      const payload: Coupon = {
        code: d.code.trim().toUpperCase(),
        kind: d.kind,
        value: d.kind === "amount" ? Math.round((valor ?? 0) * 100) : (valor ?? 0),
        active: d.active,
        valid_until: d.valid_until ? ateFimDoDia(d.valid_until) : null,
        max_uses: d.max_uses.trim() ? Number(d.max_uses) : null,
        uses: d.uses,
      };
      return api.saveCoupon(payload);
    },
    (_r, d) => (d.isNew ? `Cupom ${d.code.toUpperCase()} criado.` : "Cupom atualizado."),
    KEYS,
  );

  const excluir = useAction((code: string) => api.deleteCoupon(code), "Cupom excluído.", KEYS);

  if (!owner)
    return (
      <EmptyState title="Área do proprietário" text="Somente o proprietário gerencia os cupons." />
    );

  const rows = (cupons.data ?? []).filter(
    (c) => filtro === "todos" || (c.active && statusDoCupom(c, tz).tone === "ok"),
  );

  function validar(d: Draft): string | null {
    if (!CODE_RE.test(d.code.trim().toUpperCase()))
      return "Use de 3 a 20 letras ou números, sem espaço (ex.: INSTA10).";
    if (d.kind === "percent") {
      const n = Number(d.valor.replace(",", "."));
      if (!Number.isInteger(n) || n < 1 || n > 100)
        return "Porcentagem deve ser um número inteiro de 1 a 100.";
    } else {
      const v = parseMoney(d.valor);
      if (v == null || v <= 0) return "Informe o valor em reais (ex.: 5,00).";
    }
    if (d.max_uses.trim() && (!/^\d+$/.test(d.max_uses.trim()) || Number(d.max_uses) < 1))
      return "Limite de usos deve ser um número maior que zero (ou vazio).";
    return null;
  }

  function abrirNovo() {
    setErro(null);
    setEditing(blank());
  }

  return (
    <div>
      <PageHeader
        eyebrow="Crescimento"
        title="Cupons de desconto"
        text="Códigos para divulgar no Instagram. O cliente digita o código ao reservar e o desconto entra no total."
        actions={
          <>
            <Segmented
              label="Filtro"
              value={filtro}
              onChange={setFiltro}
              options={[
                { value: "todos", label: "Todos" },
                { value: "ativos", label: "Ativos" },
              ]}
            />
            <Btn onClick={abrirNovo}>
              <Plus /> Novo cupom
            </Btn>
          </>
        }
      />

      {cupons.isPending ? (
        <Skeleton className="h-64" />
      ) : cupons.isError ? (
        <ErrorState error={cupons.error} onRetry={() => cupons.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="Nenhum cupom"
          text="Crie um código, por exemplo INSTA10 para 10% de desconto para quem veio pelo Instagram."
        />
      ) : (
        <Card>
          <ul className="divide-y divide-border">
            {rows.map((c) => {
              const st = statusDoCupom(c, tz);
              return (
                <li
                  key={c.code}
                  className="flex flex-col gap-3 py-3 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-base tracking-wide">{c.code}</p>
                    <p className="text-sm text-muted-foreground">
                      {c.kind === "percent"
                        ? `${c.value}% de desconto`
                        : `${money(c.value)} de desconto`}
                      {" · "}
                      {c.max_uses == null
                        ? `${c.uses} uso(s)`
                        : `${c.uses} de ${c.max_uses} uso(s)`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        st.tone === "ok"
                          ? "rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs text-emerald-300"
                          : st.tone === "late"
                            ? "rounded-full bg-destructive/15 px-2.5 py-1 text-xs text-destructive"
                            : "rounded-full bg-secondary px-2.5 py-1 text-xs text-muted-foreground"
                      }
                    >
                      {st.text}
                    </span>
                    <Btn
                      variant="outline"
                      aria-label={`Editar cupom ${c.code}`}
                      onClick={() => {
                        setErro(null);
                        setEditing(fromCoupon(c));
                      }}
                    >
                      <Pencil /> Editar
                    </Btn>
                    <Btn
                      variant="danger"
                      aria-label={`Excluir cupom ${c.code}`}
                      onClick={() => setRemoving(c)}
                    >
                      <Trash2 /> Excluir
                    </Btn>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          {editing && (
            <form
              className="grid gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                const msg = validar(editing);
                if (msg) {
                  setErro(msg);
                  return;
                }
                salvar.mutate(
                  { ...editing, code: editing.code.trim().toUpperCase() },
                  { onSuccess: () => setEditing(null) },
                );
              }}
            >
              <DialogHeader>
                <DialogTitle>{editing.isNew ? "Novo cupom" : `Editar ${editing.code}`}</DialogTitle>
                <DialogDescription>
                  O código é o que o cliente digita ao reservar. Não diferencia maiúsculas de
                  minúsculas.
                </DialogDescription>
              </DialogHeader>

              <Field label="Código" htmlFor="cupom-codigo">
                <input
                  id="cupom-codigo"
                  className={smallInputCls + " font-mono uppercase"}
                  value={editing.code}
                  disabled={!editing.isNew}
                  maxLength={20}
                  autoComplete="off"
                  onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })}
                  placeholder="INSTA10"
                />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Tipo" htmlFor="cupom-tipo">
                  <select
                    id="cupom-tipo"
                    className={selectCls + " w-full"}
                    value={editing.kind}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        kind: e.target.value as "percent" | "amount",
                        valor: "",
                      })
                    }
                  >
                    <option value="percent">Porcentagem</option>
                    <option value="amount">Valor fixo</option>
                  </select>
                </Field>
                <Field
                  label={editing.kind === "percent" ? "Desconto (%)" : "Desconto (R$)"}
                  htmlFor="cupom-valor"
                >
                  <input
                    id="cupom-valor"
                    className={smallInputCls}
                    inputMode="decimal"
                    value={editing.valor}
                    onChange={(e) => setEditing({ ...editing, valor: e.target.value })}
                    placeholder={editing.kind === "percent" ? "10" : "5,00"}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Válido até" htmlFor="cupom-validade" hint="Opcional">
                  <input
                    id="cupom-validade"
                    type="date"
                    className={smallInputCls}
                    value={editing.valid_until}
                    onChange={(e) => setEditing({ ...editing, valid_until: e.target.value })}
                  />
                </Field>
                <Field label="Limite de usos" htmlFor="cupom-limite" hint="Vazio = sem limite">
                  <input
                    id="cupom-limite"
                    inputMode="numeric"
                    className={smallInputCls}
                    value={editing.max_uses}
                    onChange={(e) => setEditing({ ...editing, max_uses: e.target.value })}
                    placeholder="Sem limite"
                  />
                </Field>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                />
                Cupom ligado (aceito nas reservas)
              </label>

              {erro && (
                <p role="alert" className="text-sm text-destructive">
                  {erro}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Btn variant="ghost" type="button" onClick={() => setEditing(null)}>
                  Cancelar
                </Btn>
                <Btn type="submit" disabled={salvar.isPending}>
                  {salvar.isPending ? "Salvando…" : "Salvar cupom"}
                </Btn>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Confirm
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="Excluir cupom?"
        text={
          removing
            ? `O código ${removing.code} deixa de funcionar nas próximas reservas. As reservas que já usaram o cupom não mudam.`
            : ""
        }
        confirmLabel="Excluir"
        destructive
        onConfirm={() => {
          if (removing) excluir.mutate(removing.code, { onSettled: () => setRemoving(null) });
        }}
      />
    </div>
  );
}
