// Edge Function (Deno) — supabase functions deploy team-invite
// Convida colaboradores (até o limite do banco) por e-mail ou por link para enviar no WhatsApp.
// Variáveis: SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY (o Supabase já fornece)
//            SITE_URL (obrigatória: endereço público do site, ex.: https://manuhbarbers.com.br)
// A chave service_role fica SÓ aqui, no servidor. Ver SISTEMA.md, item 4.4.
import { createClient } from "npm:@supabase/supabase-js@2";
import { handle, type Deps } from "./core.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SITE = Deno.env.get("SITE_URL") ?? "";

const cors = {
  "Access-Control-Allow-Origin": SITE || "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  Vary: "Origin",
};

const admin = createClient(URL_, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const code = (e: { message?: string; code?: string } | null) =>
  e ? (e.code ?? e.message ?? "ERRO") : undefined;

const deps: Deps = {
  siteUrl: SITE,
  getCaller: async (token) => {
    const { data, error } = await admin.auth.getUser(token);
    return error || !data.user ? null : { id: data.user.id };
  },
  asCaller: async (token, fn, args) => {
    const c = createClient(URL_, ANON, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await c.rpc(fn, args);
    return { data, error: error ? error.message : undefined };
  },
  admin: {
    inviteByEmail: async (email, redirectTo, nome) => {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo,
        data: { nome },
      });
      return { userId: data?.user?.id, error: code(error) };
    },
    inviteLink: async (email, redirectTo, nome) => {
      const { data, error } = await admin.auth.admin.generateLink({
        type: "invite",
        email,
        options: { redirectTo, data: { nome } },
      });
      return { userId: data?.user?.id, link: data?.properties?.action_link, error: code(error) };
    },
    recoveryLink: async (email, redirectTo) => {
      const { data, error } = await admin.auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo },
      });
      return { link: data?.properties?.action_link, error: code(error) };
    },
    recoveryEmail: async (email, redirectTo) => {
      const { error } = await admin.auth.resetPasswordForEmail(email, { redirectTo });
      return { error: code(error) };
    },
    deleteUser: async (id) => {
      await admin.auth.admin.deleteUser(id);
    },
    findUser: async (email) => {
      const { data } = await admin.rpc("team_user_by_email", { p_email: email });
      return (
        (data as {
          id: string;
          confirmado: boolean;
          acessou: boolean;
          na_equipe: boolean;
        } | null) ?? null
      );
    },
    createMember: async (args) => {
      const { data, error } = await admin.rpc("team_create_member", args);
      return {
        data: data as { barber_id: string } | undefined,
        error: error ? error.message : undefined,
      };
    },
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!SITE)
    return Response.json({ ok: false, codigo: "SITE_URL_AUSENTE" }, { status: 503, headers: cors });
  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const r = await handle(
    { method: req.method, authorization: req.headers.get("authorization"), body },
    deps,
  );
  // registra só o resultado (nunca e-mail, link ou token)
  console.log("team-invite", r.status, r.body.codigo ?? r.body.status);
  return Response.json(r.body, { status: r.status, headers: cors });
});
