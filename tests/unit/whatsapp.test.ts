import { describe, expect, it } from "vitest";
import {
  buildMessage,
  dispatch,
  readConfig,
  type Notification,
} from "../../supabase/functions/whatsapp-dispatch/core";

const cfg = readConfig(
  (k) =>
    ({
      WHATSAPP_TOKEN: "tok",
      WHATSAPP_PHONE_NUMBER_ID: "123",
      WHATSAPP_TEMPLATE_CONFIRMACAO: "reserva_confirmada",
      WHATSAPP_TEMPLATE_CANCELAMENTO: "reserva_cancelada",
    })[k],
)!;
const n = (kind: Notification["kind"]): Notification => ({
  id: kind,
  kind,
  to_phone: "5598999990000",
  params: { nome: "João", servico: "Corte", data: "14/10", hora: "10:00", profissional: "Rafa" },
});

function fakeDb(items: Notification[]) {
  const results: { id: string; ok: boolean; providerId: string | null; error: string | null }[] =
    [];
  return {
    results,
    db: {
      claim: async () => items,
      result: async (id: string, ok: boolean, providerId: string | null, error: string | null) =>
        void results.push({ id, ok, providerId, error }),
    },
  };
}

describe("envio de WhatsApp", () => {
  it("sem credenciais não há configuração (nada é enviado)", () => {
    expect(readConfig(() => undefined)).toBeNull();
  });
  it("monta mensagem de modelo com parâmetros na ordem", () => {
    const m = buildMessage(n("confirmacao"), cfg);
    expect(m.template.name).toBe("reserva_confirmada");
    expect(m.template.components[0]!.parameters.map((p) => p.text)).toEqual([
      "João",
      "Corte",
      "14/10",
      "10:00",
      "Rafa",
    ]);
  });
  it("marca enviado só quando a API devolve o id da mensagem", async () => {
    const { db, results } = fakeDb([n("confirmacao"), n("cancelamento")]);
    let call = 0;
    const r = await dispatch(db, cfg, async () =>
      call++ === 0
        ? { ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.1" }] }) }
        : { ok: true, status: 200, json: async () => ({}) },
    );
    expect(r).toEqual({ claimed: 2, sent: 1, failed: 1 });
    expect(results[0]).toMatchObject({ ok: true, providerId: "wamid.1" });
    expect(results[1]).toMatchObject({ ok: false, providerId: null });
  });
  it("erro da API e de rede viram falha registrada", async () => {
    const { db, results } = fakeDb([n("confirmacao"), n("cancelamento")]);
    let call = 0;
    await dispatch(db, cfg, async () => {
      if (call++ === 0)
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: { message: "token inválido" } }),
        };
      throw new Error("timeout");
    });
    expect(results.map((x) => x.error)).toEqual(["HTTP 401: token inválido", "rede: timeout"]);
  });
  it("tipo sem modelo configurado falha sem chamar a API", async () => {
    const { db, results } = fakeDb([n("lembrete")]);
    let called = false;
    await dispatch(db, cfg, async () => {
      called = true;
      return { ok: true, status: 200, json: async () => ({}) };
    });
    expect(called).toBe(false);
    expect(results[0]!.error).toMatch(/modelo não configurado/);
  });
});
