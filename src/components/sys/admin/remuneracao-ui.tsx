/* Peças visuais compartilhadas entre "Remuneração" (proprietário) e "Meus ganhos" (barbeiro). */
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Btn } from "@/components/sys/admin/common";
import { LINE_LABEL, type LineState, type EntryPayState } from "@/lib/sys/remuneracao";

export const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
export const lastDay = (ym: string) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
export const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const monthTitle = (ym: string) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return `${MONTHS[m - 1]} de ${y}`;
};
export const fmtDay = (d: string | null | undefined) =>
  d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "—";

export function MonthNav({ ym, onChange }: { ym: string; onChange: (ym: string) => void }) {
  return (
    <div className="flex items-center gap-2">
      <Btn variant="outline" aria-label="Mês anterior" onClick={() => onChange(shiftMonth(ym, -1))}>
        <ChevronLeft />
      </Btn>
      <span className="min-w-36 text-center text-sm capitalize" aria-live="polite">
        {monthTitle(ym)}
      </span>
      <Btn variant="outline" aria-label="Próximo mês" onClick={() => onChange(shiftMonth(ym, 1))}>
        <ChevronRight />
      </Btn>
    </div>
  );
}

const STATE_CLS: Record<LineState, string> = {
  estimado: "border-border text-muted-foreground",
  calculado: "border-sky-400/40 text-sky-300",
  aprovado: "border-gold/50 text-gold",
  sem_regra: "border-amber-400/50 text-amber-300",
  indefinido: "border-amber-400/50 text-amber-300",
  nao_elegivel: "border-border text-muted-foreground/70",
};
export function StateChip({ state, divergente }: { state: LineState; divergente?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={cn("rounded-full border px-2 py-0.5 text-[11px] leading-none", STATE_CLS[state])}
      >
        {LINE_LABEL[state]}
      </span>
      {divergente && (
        <span className="rounded-full border border-destructive/50 px-2 py-0.5 text-[11px] leading-none text-destructive">
          Revisar
        </span>
      )}
    </span>
  );
}

const PAY_LABEL: Record<EntryPayState, string> = {
  pago: "Repassado",
  parcial: "Parcialmente repassado",
  pendente: "A repassar",
  estornado: "Estornado",
  estorno: "Estorno",
  abatimento: "Desconto",
};
const PAY_CLS: Record<EntryPayState, string> = {
  pago: "text-success",
  parcial: "text-sky-300",
  pendente: "text-amber-300",
  estornado: "text-muted-foreground line-through",
  estorno: "text-destructive",
  abatimento: "text-destructive",
};
export const PayState = ({ s }: { s: EntryPayState }) => (
  <span className={cn("text-xs", PAY_CLS[s])}>{PAY_LABEL[s]}</span>
);

/** Indicador com definição explícita (o que soma e de onde vem). */
export function Kpi({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint: string;
  tone?: "gold" | "muted" | "warn";
}) {
  return (
    <div className="kpi">
      <p className="kpi-label">{label}</p>
      <p
        className={cn(
          "kpi-value num",
          tone === "gold" && "text-gold",
          tone === "muted" && "text-muted-foreground",
          tone === "warn" && "text-amber-300",
        )}
      >
        {value}
      </p>
      {/* definição do indicador: aparece inteira (não corta com reticências) */}
      <p className="kpi-hint" style={{ whiteSpace: "normal" }}>
        {hint}
      </p>
    </div>
  );
}

/** Chave única por operação: um clique duplo ou reenvio não registra duas vezes. */
export function newKey() {
  const c = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof c.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
