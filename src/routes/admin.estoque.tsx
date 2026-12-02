import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  Package,
  Pencil,
  Plus,
  ShoppingBag,
  SlidersHorizontal,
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
import { useSettings } from "@/lib/sys/queries";
import { DEFAULT_TZ, addDays, fmtDateTime, todayKey, zoned } from "@/lib/sys/time";
import { centsToInput, money, parseMoney } from "@/lib/sys/format";
import { METHOD_LABEL, type MoveKind, type PayMethod, type Product } from "@/lib/sys/types";
import { AnimatedNumber, EmptyState, ErrorState, Field, Skeleton } from "@/components/sys/ui";
import {
  Btn,
  Card,
  PageHeader,
  selectCls,
  smallInputCls,
  useAction,
} from "@/components/sys/admin/common";

export const Route = createFileRoute("/admin/estoque")({ component: Estoque });

const KEYS = [["products"], ["stock_moves"]];
const KIND_TXT: Record<MoveKind, string> = {
  entrada: "Entrada",
  venda: "Venda",
  perda: "Perda",
  ajuste: "Ajuste",
};

function Estoque() {
  const owner = useIsOwner();
  const settings = useSettings();
  const tz = settings.data?.timezone ?? DEFAULT_TZ;
  const today = todayKey(tz);
  const monthStart = today.slice(0, 8) + "01";
  const products = useQuery({ queryKey: ["products"], queryFn: api.listProducts, enabled: owner });
  const moves = useQuery({
    queryKey: ["stock_moves", monthStart],
    queryFn: () =>
      api.listStockMoves(
        zoned(addDays(today, -60), "00:00", tz),
        zoned(addDays(today, 1), "00:00", tz),
      ),
    enabled: owner,
  });
  const [move, setMove] = useState<{ p: Product; kind: MoveKind } | null>(null);
  const [edit, setEdit] = useState<Partial<Product> | null>(null);
  if (!owner) return <EmptyState title="Área do proprietário" />;

  const list = (products.data ?? []).filter((p) => p.active);
  const low = list.filter((p) => p.qty <= p.min_qty);
  const stockValue = list.reduce((m, p) => m + p.qty * p.cost_cents, 0);
  const t0 = new Date(zoned(monthStart, "00:00", tz)).getTime();
  const monthSales = (moves.data ?? []).filter(
    (m) => m.kind === "venda" && new Date(m.at).getTime() >= t0,
  );
  const salesCents = monthSales.reduce((m, x) => m + -x.delta * (x.unit_cents ?? 0), 0);

  return (
    <div>
      <PageHeader
        eyebrow="Gestão"
        title="Estoque"
        text="Venda de produto registrada aqui já entra no caixa. A quantidade só muda por movimento, com histórico."
        actions={
          <Btn onClick={() => setEdit({ active: true, min_qty: 2, sort: list.length })}>
            <Plus /> Novo produto
          </Btn>
        }
      />
      <div className="app-page stagger mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="kpi">
          <p className="kpi-label">Vendas no mês</p>
          <p className="kpi-value text-gold">
            <AnimatedNumber value={salesCents} format={(n) => money(Math.round(n))} />
          </p>
          <p className="kpi-hint">{monthSales.reduce((m, x) => m - x.delta, 0)} itens vendidos</p>
        </div>
        <div className="kpi">
          <p className="kpi-label">Valor em estoque</p>
          <p className="kpi-value">
            <AnimatedNumber value={stockValue} format={(n) => money(Math.round(n))} />
          </p>
          <p className="kpi-hint">Pelo preço de custo</p>
        </div>
        <div className="kpi">
          <p className="kpi-label">Produtos</p>
          <p className="kpi-value">
            <AnimatedNumber value={list.length} />
          </p>
          <p className="kpi-hint">{list.reduce((m, p) => m + p.qty, 0)} unidades</p>
        </div>
        <div className="kpi">
          <p className="kpi-label">Repor</p>
          <p className={`kpi-value ${low.length ? "text-destructive" : ""}`}>
            <AnimatedNumber value={low.length} />
          </p>
          <p className="kpi-hint">
            {low.length ? low.map((p) => p.name).join(", ") : "Tudo abastecido"}
          </p>
        </div>
      </div>

      {products.isLoading ? (
        <Skeleton className="h-64" />
      ) : products.error ? (
        <ErrorState error={products.error} onRetry={() => products.refetch()} />
      ) : !list.length ? (
        <EmptyState
          icon={<Package className="h-5 w-5" />}
          title="Nenhum produto"
          text="Cadastre pomadas, óleos e o que mais vende no balcão."
        />
      ) : (
        <div className="app-page grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => {
            const pct = Math.min(100, (p.qty / Math.max(p.min_qty * 3, 1)) * 100);
            const status = p.qty === 0 ? "Esgotado" : p.qty <= p.min_qty ? "Repor" : "Em estoque";
            return (
              <article key={p.id} className="panel panel-hover p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-medium">{p.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      Venda <span className="num">{money(p.price_cents)}</span> · custo{" "}
                      <span className="num">{money(p.cost_cents)}</span> · margem{" "}
                      {p.price_cents
                        ? Math.round(((p.price_cents - p.cost_cents) / p.price_cents) * 100)
                        : 0}
                      %
                    </p>
                  </div>
                  <button
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-md hover:bg-secondary"
                    onClick={() => setEdit(p)}
                    aria-label={`Editar ${p.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <p className="font-display text-4xl num">{p.qty}</p>
                  <span className={`due-chip ${p.qty <= p.min_qty ? "due-late" : "due-ok"}`}>
                    {p.qty <= p.min_qty && <AlertTriangle className="h-3 w-3" />} {status}
                  </span>
                </div>
                <div className="stock-bar mt-2" aria-hidden>
                  <span
                    style={{ width: `${pct}%` }}
                    className={p.qty <= p.min_qty ? "is-low" : ""}
                  />
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">Mínimo: {p.min_qty}</p>
                <div className="mt-4 grid grid-cols-3 gap-2">
                  <Btn
                    className="h-9 px-2"
                    disabled={!p.qty}
                    onClick={() => setMove({ p, kind: "venda" })}
                  >
                    <ShoppingBag /> Vender
                  </Btn>
                  <Btn
                    variant="outline"
                    className="h-9 px-2"
                    onClick={() => setMove({ p, kind: "entrada" })}
                  >
                    <ArrowDownToLine /> Entrada
                  </Btn>
                  <Btn
                    variant="outline"
                    className="h-9 px-2"
                    onClick={() => setMove({ p, kind: "ajuste" })}
                  >
                    <SlidersHorizontal /> Ajuste
                  </Btn>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Card title="Movimentos recentes" className="app-page mt-6">
        {(moves.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Sem movimentos nos últimos 60 dias.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {(moves.data ?? []).slice(0, 12).map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-2">
                <span className="w-16 shrink-0 text-xs text-muted-foreground">
                  {fmtDateTime(m.at, tz).slice(0, 5)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {KIND_TXT[m.kind]} · {m.product?.name}
                  {m.note ? <span className="text-muted-foreground"> · {m.note}</span> : null}
                </span>
                <span
                  className={`num shrink-0 ${m.delta > 0 ? "text-success" : "text-muted-foreground"}`}
                >
                  {m.delta > 0 ? "+" : ""}
                  {m.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <MoveDialog value={move} onClose={() => setMove(null)} />
      <ProductDialog value={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

function MoveDialog({
  value,
  onClose,
}: {
  value: { p: Product; kind: MoveKind } | null;
  onClose: () => void;
}) {
  const [qty, setQty] = useState("1");
  const [method, setMethod] = useState<PayMethod | "">("pix");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (value) {
      setQty(value.kind === "ajuste" ? String(value.p.qty) : "1");
      setNote("");
      setMethod("pix");
    }
  }, [value]);
  const n = Math.max(0, Math.floor(+qty || 0));
  const run = useAction(
    () =>
      api.stockMove({
        product: value!.p.id,
        kind: value!.kind,
        qty: n,
        note,
        method: value!.kind === "venda" && method ? method : null,
      }),
    (r) =>
      value?.kind === "venda" && r.payment_id
        ? "Venda registrada e lançada no caixa."
        : `Estoque atualizado: ${r.qty} un.`,
    [...KEYS, ["payments"], ["dashboard"]],
  );
  if (!value) return null;
  const { p, kind } = value;
  const title =
    kind === "venda"
      ? "Registrar venda"
      : kind === "entrada"
        ? "Entrada de mercadoria"
        : "Ajuste de contagem";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-border bg-popover sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {p.name} · {p.qty} em estoque
          </DialogDescription>
        </DialogHeader>
        <Field label={kind === "ajuste" ? "Quantidade contada" : "Quantidade"} htmlFor="mv-q">
          <input
            id="mv-q"
            type="number"
            min={kind === "ajuste" ? 0 : 1}
            max={kind === "venda" ? p.qty : undefined}
            className={smallInputCls}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </Field>
        {kind === "venda" && (
          <Field
            label="Pagamento"
            htmlFor="mv-m"
            hint={method ? `Entra no caixa: ${money(p.price_cents * n)}` : "Sem lançar no caixa"}
          >
            <select
              id="mv-m"
              className={selectCls}
              value={method}
              onChange={(e) => setMethod(e.target.value as PayMethod | "")}
            >
              {(Object.keys(METHOD_LABEL) as PayMethod[]).map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
              <option value="">Não lançar no caixa (cortesia)</option>
            </select>
          </Field>
        )}
        <Field label="Observação (opcional)" htmlFor="mv-n">
          <input
            id="mv-n"
            className={smallInputCls}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <Btn
          disabled={
            run.isPending || (kind !== "ajuste" && n < 1) || (kind === "venda" && n > p.qty)
          }
          onClick={() => run.mutate(undefined, { onSuccess: onClose })}
        >
          Confirmar
        </Btn>
      </DialogContent>
    </Dialog>
  );
}

function ProductDialog({
  value,
  onClose,
}: {
  value: Partial<Product> | null;
  onClose: () => void;
}) {
  const [f, setF] = useState<Partial<Product>>({});
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  useEffect(() => {
    if (!value) return;
    setF(value);
    setPrice(centsToInput(value.price_cents));
    setCost(centsToInput(value.cost_cents));
  }, [value]);
  const save = useAction(
    () =>
      api.upsertProduct({
        ...(f.id ? { id: f.id } : {}),
        name: (f.name ?? "").trim(),
        price_cents: parseMoney(price) ?? 0,
        cost_cents: parseMoney(cost) ?? 0,
        min_qty: Math.max(0, f.min_qty ?? 0),
        active: f.active ?? true,
        sort: f.sort ?? 0,
      }),
    "Produto salvo.",
    KEYS,
  );
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="border-border bg-popover sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{f.id ? "Editar produto" : "Novo produto"}</DialogTitle>
          <DialogDescription>
            {f.id
              ? "A quantidade muda pelos botões de entrada, venda e ajuste."
              : "Depois de criar, registre a entrada da mercadoria."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Nome" htmlFor="pd-n">
            <input
              id="pd-n"
              className={smallInputCls}
              maxLength={80}
              value={f.name ?? ""}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Preço de venda" htmlFor="pd-p">
              <input
                id="pd-p"
                inputMode="decimal"
                className={smallInputCls}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </Field>
            <Field label="Custo" htmlFor="pd-c">
              <input
                id="pd-c"
                inputMode="decimal"
                className={smallInputCls}
                value={cost}
                onChange={(e) => setCost(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Estoque mínimo (alerta)" htmlFor="pd-m">
            <input
              id="pd-m"
              type="number"
              min={0}
              className={smallInputCls}
              value={f.min_qty ?? 0}
              onChange={(e) => setF({ ...f, min_qty: +e.target.value })}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.active ?? true}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />{" "}
            Ativo
          </label>
          <Btn
            disabled={!(f.name ?? "").trim() || save.isPending}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            Salvar
          </Btn>
        </div>
      </DialogContent>
    </Dialog>
  );
}
