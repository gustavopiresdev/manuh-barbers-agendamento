import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const URL = process.env.SUPABASE_TEST_URL ?? "";
export const ANON = process.env.SUPABASE_TEST_ANON_KEY ?? "";
export const SERVICE = process.env.SUPABASE_TEST_SERVICE_KEY ?? "";
export const hasDb = Boolean(URL && ANON && SERVICE);

let ipSeq = 1;
/** Cliente anônimo com IP próprio (o limite por IP não interfere entre testes). */
export function anon(ip = `10.0.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250}`): SupabaseClient {
  return createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-forwarded-for": ip } },
  });
}
export const service = () =>
  createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

export async function makeUser(email: string, password = "Senha-forte-123") {
  const admin = service();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  return data.user!.id;
}
export async function signIn(email: string, password = "Senha-forte-123") {
  const c = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return c;
}

const TZ = "America/Sao_Paulo";
/** Data local (YYYY-MM-DD) daqui a N dias no fuso da barbearia. */
export function dayPlus(n: number) {
  const d = new Date(Date.now() + n * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}
/** Instante ISO para "YYYY-MM-DD HH:mm" no horário de Brasília (UTC-3, sem horário de verão desde 2019). */
export const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00-03:00`).toISOString();

export function errCode(e: { message?: string } | null) {
  return e?.message ?? null;
}

/** book_appointment devolve erros de regra como { error } no corpo; normaliza para { error: { message } }. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
export async function book(
  c: SupabaseClient,
  args: Record<string, unknown>,
): Promise<{ data: Json; error: { message: string } | null }> {
  const r = await c.rpc("book_appointment", args);
  if (r.error) return { data: null, error: { message: r.error.message } };
  if (r.data?.error) return { data: null, error: { message: r.data.error } };
  return { data: r.data, error: null };
}
