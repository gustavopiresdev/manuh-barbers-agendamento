/* Datas sempre no fuso da barbearia (padrão America/Sao_Paulo), independentemente do aparelho. */
export const DEFAULT_TZ = "America/Sao_Paulo";

type Parts = {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
};
const parts = (d: Date, tz: string): Parts => {
  const p: Parts = { year: "", month: "", day: "", hour: "", minute: "", second: "" };
  for (const x of new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d)) {
    if (x.type in p) p[x.type as keyof Parts] = x.value;
  }
  return p;
};
const ymd = (day: string) => day.split("-").map(Number) as [number, number, number];

/** "YYYY-MM-DD" do instante no fuso. */
export function dayKey(d: Date | string, tz = DEFAULT_TZ) {
  const p = parts(new Date(d), tz);
  return `${p.year}-${p.month}-${p.day}`;
}
export const todayKey = (tz = DEFAULT_TZ) => dayKey(new Date(), tz);

function offsetMs(utc: number, tz: string) {
  const p = parts(new Date(utc), tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - utc;
}
/** Converte data + hora locais do fuso em instante ISO. */
export function zoned(day: string, hhmm: string, tz = DEFAULT_TZ) {
  const [y, m, d] = ymd(day);
  const [hh, mm] = hhmm.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - offsetMs(guess, tz);
  t = guess - offsetMs(t, tz);
  return new Date(t).toISOString();
}
export function addDays(day: string, n: number) {
  const [y, m, d] = ymd(day);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return x.toISOString().slice(0, 10);
}
export function weekdayOf(day: string) {
  const [y, m, d] = ymd(day);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export const fmtTime = (iso: string, tz = DEFAULT_TZ) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );
export const fmtDayLong = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(day + "T12:00:00Z"));
export const fmtDayShort = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "short",
  })
    .format(new Date(day + "T12:00:00Z"))
    .replace(/\./g, "");
export const fmtDateTime = (iso: string, tz = DEFAULT_TZ) =>
  new Intl.DateTimeFormat("pt-BR", {
    timeZone: tz,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
export const hhmm = (iso: string, tz = DEFAULT_TZ) => {
  const p = parts(new Date(iso), tz);
  return `${p.hour}:${p.minute}`;
};
export const minutesOfDay = (iso: string, tz = DEFAULT_TZ) => {
  const p = parts(new Date(iso), tz);
  return +p.hour * 60 + +p.minute;
};
export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
export function monthMatrix(month: string /* YYYY-MM */) {
  const first = `${month}-01`;
  const start = addDays(first, -weekdayOf(first));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
