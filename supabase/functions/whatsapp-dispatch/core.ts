/* Núcleo do envio (sem APIs do Deno, testável em Node).
   Envia mensagens de modelo (template) pela WhatsApp Cloud API oficial da Meta.
   Regra: só marca "enviado" quando a API devolve messages[0].id. */

export interface Notification {
  id: string;
  kind: "confirmacao" | "cancelamento" | "lembrete" | "retorno";
  to_phone: string;
  params: Record<string, string>;
}
export interface Config {
  token: string;
  phoneNumberId: string;
  templates: Record<Notification["kind"], string>;
  language: string;
  apiVersion: string;
}
export interface Db {
  claim(limit: number): Promise<Notification[]>;
  result(id: string, ok: boolean, providerId: string | null, error: string | null): Promise<void>;
}
type Fetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

// Ordem dos parâmetros {{1}}, {{2}}... esperada em cada modelo aprovado na Meta.
export const TEMPLATE_PARAMS: Record<Notification["kind"], string[]> = {
  confirmacao: ["nome", "servico", "data", "hora", "profissional"],
  cancelamento: ["nome", "servico", "data", "hora"],
  lembrete: ["nome", "servico", "data", "hora", "profissional"],
  retorno: ["nome", "dias"],
};

export function buildMessage(n: Notification, cfg: Config) {
  return {
    messaging_product: "whatsapp",
    to: n.to_phone,
    type: "template",
    template: {
      name: cfg.templates[n.kind],
      language: { code: cfg.language },
      components: [
        {
          type: "body",
          parameters: TEMPLATE_PARAMS[n.kind].map((k) => ({
            type: "text",
            text: String(n.params[k] ?? ""),
          })),
        },
      ],
    },
  };
}

export async function dispatch(db: Db, cfg: Config, fetchImpl: Fetch, limit = 20) {
  const batch = await db.claim(limit);
  const report = { claimed: batch.length, sent: 0, failed: 0 };
  for (const n of batch) {
    if (!cfg.templates[n.kind]) {
      await db.result(n.id, false, null, `modelo não configurado para ${n.kind}`);
      report.failed++;
      continue;
    }
    try {
      const r = await fetchImpl(
        `https://graph.facebook.com/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
          body: JSON.stringify(buildMessage(n, cfg)),
        },
      );
      const body = (await r.json().catch(() => ({}))) as {
        messages?: { id?: string }[];
        error?: { message?: string; code?: number };
      };
      const id = body.messages?.[0]?.id ?? null;
      if (r.ok && id) {
        await db.result(n.id, true, id, null);
        report.sent++;
      } else {
        await db.result(
          n.id,
          false,
          null,
          `HTTP ${r.status}: ${body.error?.message ?? "resposta sem id de mensagem"}`,
        );
        report.failed++;
      }
    } catch (e) {
      await db.result(n.id, false, null, `rede: ${(e as Error).message}`);
      report.failed++;
    }
  }
  return report;
}

export function readConfig(env: (k: string) => string | undefined): Config | null {
  const token = env("WHATSAPP_TOKEN"),
    phoneNumberId = env("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneNumberId) return null;
  return {
    token,
    phoneNumberId,
    templates: {
      confirmacao: env("WHATSAPP_TEMPLATE_CONFIRMACAO") ?? "",
      cancelamento: env("WHATSAPP_TEMPLATE_CANCELAMENTO") ?? "",
      lembrete: env("WHATSAPP_TEMPLATE_LEMBRETE") ?? "",
      retorno: env("WHATSAPP_TEMPLATE_RETORNO") ?? "",
    },
    language: env("WHATSAPP_TEMPLATE_LANG") ?? "pt_BR",
    apiVersion: env("WHATSAPP_API_VERSION") ?? "v20.0",
  };
}
