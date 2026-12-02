/* Editor de expediente semanal: dias de trabalho, turnos e intervalos.
   As mesmas regras são conferidas de novo no banco (staff_set_hours / team_create_member). */
import { Plus, X } from "lucide-react";
import { WEEKDAYS } from "@/lib/sys/time";
import { smallInputCls } from "@/components/sys/admin/common";
import type { HourRow } from "@/lib/sys/types";

export type ShopDay = {
  weekday: number;
  closed: boolean;
  opens: string | null;
  closes: string | null;
};

/** Mensagem de erro (ou null) — igual às recusas do banco, para corrigir antes de salvar. */
export function hoursProblem(rows: HourRow[], follow = false): string | null {
  if (!follow && rows.length === 0)
    return "Marque pelo menos um dia de trabalho ou siga o horário da barbearia.";
  for (const r of rows) {
    if (!/^\d{2}:\d{2}$/.test(r.starts) || !/^\d{2}:\d{2}$/.test(r.ends))
      return "Preencha os horários no formato 09:00.";
    if (r.starts >= r.ends)
      return `${WEEKDAYS[r.weekday]}: o turno precisa terminar depois de começar.`;
  }
  for (let d = 0; d < 7; d++) {
    const day = rows.filter((r) => r.weekday === d).sort((a, b) => (a.starts < b.starts ? -1 : 1));
    if (day.length > 3) return `${WEEKDAYS[d]}: use no máximo 3 turnos.`;
    for (let i = 1; i < day.length; i++)
      if (day[i]!.starts < day[i - 1]!.ends)
        return `${WEEKDAYS[d]}: dois turnos estão se sobrepondo.`;
  }
  return null;
}

/** Turnos iniciais seguros: o horário da loja nos dias em que ela abre. */
export const fromShop = (shop: ShopDay[]): HourRow[] =>
  shop
    .filter((s) => !s.closed && s.opens && s.closes)
    .map((s) => ({
      weekday: s.weekday,
      starts: s.opens!.slice(0, 5),
      ends: s.closes!.slice(0, 5),
    }));

export function HoursEditor({
  rows,
  follow,
  shop,
  onChange,
  idPrefix = "hr",
}: {
  rows: HourRow[];
  follow: boolean;
  shop: ShopDay[];
  onChange: (rows: HourRow[], follow: boolean) => void;
  idPrefix?: string;
}) {
  const set = (next: HourRow[]) => onChange(next, false);
  const problem = follow
    ? null
    : rows.length === 0
      ? "Marque pelo menos um dia de trabalho ou siga o horário da barbearia."
      : hoursProblem(rows);
  return (
    <div className="grid gap-3">
      <label className="flex min-h-11 items-center gap-3 rounded-md border border-border px-3 text-sm">
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={follow}
          onChange={(e) =>
            onChange(e.target.checked ? [] : rows.length ? rows : fromShop(shop), e.target.checked)
          }
        />
        Seguir o horário de funcionamento da barbearia
      </label>
      {!follow && (
        <ul className="grid gap-2">
          {WEEKDAYS.map((w, d) => {
            const s = shop.find((x) => x.weekday === d);
            const day = rows.map((r, i) => ({ r, i })).filter((x) => x.r.weekday === d);
            const works = day.length > 0;
            return (
              <li key={w} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={works}
                      disabled={!!s?.closed}
                      onChange={(e) =>
                        set(
                          e.target.checked
                            ? [
                                ...rows,
                                {
                                  weekday: d,
                                  starts: s?.opens?.slice(0, 5) ?? "09:00",
                                  ends: s?.closes?.slice(0, 5) ?? "18:00",
                                },
                              ]
                            : rows.filter((r) => r.weekday !== d),
                        )
                      }
                    />
                    {w}
                  </label>
                  <span className="text-xs text-muted-foreground">
                    {s?.closed
                      ? "barbearia fechada"
                      : s?.opens
                        ? `loja ${s.opens.slice(0, 5)}–${s.closes?.slice(0, 5)}`
                        : ""}
                    {!s?.closed && !works && " · folga"}
                  </span>
                </div>
                {works && (
                  <div className="mt-2 grid gap-2">
                    {day.map(({ r, i }, k) => (
                      <div key={i} className="flex items-center gap-2">
                        <label className="sr-only" htmlFor={`${idPrefix}-${d}-${k}-s`}>
                          {w}, turno {k + 1}, início
                        </label>
                        <input
                          id={`${idPrefix}-${d}-${k}-s`}
                          type="time"
                          className={smallInputCls}
                          value={r.starts}
                          onChange={(e) =>
                            set(
                              rows.map((x, j) => (j === i ? { ...x, starts: e.target.value } : x)),
                            )
                          }
                        />
                        <span className="text-muted-foreground" aria-hidden>
                          até
                        </span>
                        <label className="sr-only" htmlFor={`${idPrefix}-${d}-${k}-e`}>
                          {w}, turno {k + 1}, fim
                        </label>
                        <input
                          id={`${idPrefix}-${d}-${k}-e`}
                          type="time"
                          className={smallInputCls}
                          value={r.ends}
                          onChange={(e) =>
                            set(rows.map((x, j) => (j === i ? { ...x, ends: e.target.value } : x)))
                          }
                        />
                        <button
                          type="button"
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-destructive"
                          aria-label={`Remover turno ${k + 1} de ${w}`}
                          onClick={() => set(rows.filter((_, j) => j !== i))}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                    {day.length < 3 && (
                      <button
                        type="button"
                        className="inline-flex min-h-10 items-center gap-1 justify-self-start text-sm text-gold"
                        onClick={() => {
                          const last = day[day.length - 1]?.r;
                          const st = last ? last.ends : "09:00";
                          const end = s?.closes?.slice(0, 5) ?? "19:00";
                          set([
                            ...rows,
                            { weekday: d, starts: st, ends: end > st ? end : "23:59" },
                          ]);
                        }}
                      >
                        <Plus className="h-4 w-4" /> Adicionar turno (intervalo)
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        {follow
          ? "Atende em todo o horário em que a barbearia está aberta."
          : "Dias desmarcados são folga. Para um intervalo (almoço), use dois turnos no mesmo dia, como 09:00–12:00 e 13:00–19:00. O atendimento nunca passa do horário da barbearia."}
      </p>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
