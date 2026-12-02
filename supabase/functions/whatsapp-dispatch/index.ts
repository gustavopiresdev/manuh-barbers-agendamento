// Edge Function (Deno) — supabase functions deploy whatsapp-dispatch
// Chamada periodicamente (pg_cron + pg_net) ou manualmente. Ver SISTEMA.md.
import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatch, readConfig, type Notification } from "./core.ts";

Deno.serve(async (req) => {
  // Protege a função: exige o segredo definido em DISPATCH_SECRET (enviado pelo agendador).
  const secret = Deno.env.get("DISPATCH_SECRET");
  if (!secret || req.headers.get("x-dispatch-secret") !== secret)
    return new Response("não autorizado", { status: 401 });

  const cfg = readConfig((k) => Deno.env.get(k));
  if (!cfg)
    return Response.json(
      {
        ok: false,
        motivo: "WHATSAPP_TOKEN/WHATSAPP_PHONE_NUMBER_ID não configurados; nada foi enviado",
      },
      { status: 503 },
    );

  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );
  const reminders = await sb.rpc("enqueue_reminders");
  const returns = await sb.rpc("enqueue_return_reminders");
  const report = await dispatch(
    {
      claim: async (limit) => {
        const { data, error } = await sb.rpc("notifications_claim", { p_limit: limit });
        if (error) throw error;
        return (data ?? []) as Notification[];
      },
      result: async (id, ok, providerId, err) => {
        const { error } = await sb.rpc("notifications_result", {
          p_id: id,
          p_ok: ok,
          p_provider_id: providerId,
          p_error: err,
        });
        if (error) console.error("falha ao registrar resultado", id, error.message);
      },
    },
    cfg,
    fetch,
  );
  return Response.json({
    ok: true,
    lembretes_enfileirados: reminders.data ?? 0,
    retornos_enfileirados: returns.data ?? 0,
    ...report,
  });
});
