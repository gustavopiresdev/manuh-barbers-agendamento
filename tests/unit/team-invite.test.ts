import { describe, expect, it, vi } from "vitest";
import {
  handle,
  linkParaCompartilhar,
  parseInvite,
  type Deps,
} from "../../supabase/functions/team-invite/core";

const SVC = "20000000-0000-0000-0000-000000000001";
const base = {
  acao: "convidar",
  nome: "Leo Silva",
  email: "Leo@Teste.com",
  bio: "Degradê",
  modo: "email",
  servicos: [SVC],
  horarios: [{ weekday: 1, starts: "09:00", ends: "12:00" }],
  permissoes: { ganhos: false },
};

function deps(over: Partial<Deps["admin"]> = {}, check: { error?: string } = {}) {
  const calls: string[] = [];
  const d: Deps = {
    siteUrl: "https://manuh.test/",
    getCaller: async (t) => (t === "tok-dono" ? { id: "dono-id" } : null),
    asCaller: async (_t, fn) => {
      calls.push(fn);
      if (fn === "owner_team_member_email")
        return { data: { email: "leo@teste.com", primeiro_acesso_feito: false, encerrado: false } };
      return check.error ? { error: check.error } : { data: { ok: true } };
    },
    admin: {
      inviteByEmail: vi.fn(async () => ({ userId: "novo-id" })),
      inviteLink: vi.fn(async () => ({
        userId: "novo-id",
        link: "https://x/verify?token=SEGREDO",
      })),
      recoveryLink: vi.fn(async () => ({ link: "https://x/recovery?token=SEGREDO2" })),
      recoveryEmail: vi.fn(async () => ({})),
      deleteUser: vi.fn(async () => {}),
      findUser: vi.fn(async () => null),
      createMember: vi.fn(async () => ({ data: { barber_id: "barber-1" } })),
      ...over,
    },
  };
  return { d, calls };
}
const req = (body: unknown, auth: string | null = "Bearer tok-dono") => ({
  method: "POST",
  authorization: auth,
  body,
});

describe("convite de colaborador (servidor)", () => {
  it("sem login ou com token inválido não faz nada", async () => {
    const { d } = deps();
    expect((await handle(req(base, null), d)).status).toBe(401);
    expect((await handle(req(base, "Bearer outro"), d)).status).toBe(401);
    expect(d.admin.inviteByEmail).not.toHaveBeenCalled();
  });

  it("checa proprietário e vaga com o token de quem pediu ANTES de criar o login", async () => {
    const { d, calls } = deps({}, { error: "LIMITE_EQUIPE" });
    const r = await handle(req(base), d);
    expect(r).toEqual({ status: 409, body: { ok: false, codigo: "LIMITE_EQUIPE" } });
    expect(calls).toEqual(["team_check_invite"]);
    expect(d.admin.inviteByEmail).not.toHaveBeenCalled();
    expect(d.admin.createMember).not.toHaveBeenCalled();
  });

  it("colaborador (não proprietário) recebe 403", async () => {
    const { d } = deps({}, { error: "SEM_PERMISSAO" });
    expect((await handle(req(base), d)).status).toBe(403);
  });

  it("convite por e-mail: cria login, cadastra com o proprietário verificado e normaliza o e-mail", async () => {
    const { d } = deps();
    const r = await handle(req(base), d);
    expect(r).toEqual({
      status: 200,
      body: { ok: true, barber_id: "barber-1", status: "convite_enviado" },
    });
    expect(d.admin.inviteByEmail).toHaveBeenCalledWith(
      "leo@teste.com",
      "https://manuh.test/senha",
      "Leo Silva",
    );
    expect(d.admin.createMember).toHaveBeenCalledWith(
      expect.objectContaining({
        p_owner: "dono-id",
        p_user: "novo-id",
        p_perms: { perfil: true, horarios: true, ganhos: false },
      }),
    );
  });

  it("convite por link: devolve o link só ao proprietário", async () => {
    const { d } = deps();
    const r = await handle(req({ ...base, modo: "link" }), d);
    expect(r.body).toEqual({
      ok: true,
      barber_id: "barber-1",
      status: "link_gerado",
      link: "https://manuh.test/convite#u=" + encodeURIComponent("https://x/verify?token=SEGREDO"),
    });
    expect(d.admin.inviteByEmail).not.toHaveBeenCalled();
  });

  it("se o cadastro no banco falhar (ex.: limite em pedido simultâneo), o login criado é desfeito", async () => {
    const { d } = deps({ createMember: vi.fn(async () => ({ error: "LIMITE_EQUIPE" })) });
    const r = await handle(req(base), d);
    expect(r).toEqual({ status: 409, body: { ok: false, codigo: "LIMITE_EQUIPE" } });
    expect(d.admin.deleteUser).toHaveBeenCalledWith("novo-id");
  });

  it("falha no envio do e-mail não cria cadastro e avisa com clareza", async () => {
    const { d } = deps({ inviteByEmail: vi.fn(async () => ({ error: "smtp_not_configured" })) });
    const r = await handle(req(base), d);
    expect(r).toEqual({ status: 502, body: { ok: false, codigo: "CONVITE_FALHOU" } });
    expect(d.admin.createMember).not.toHaveBeenCalled();
  });

  it("login que já existe (ex-colaborador) é reaproveitado e recebe link de nova senha; nada é apagado se falhar", async () => {
    const found = { id: "antigo-id", confirmado: true, acessou: true, na_equipe: false };
    const { d } = deps({ findUser: vi.fn(async () => found) });
    const r = await handle(req({ ...base, modo: "link" }), d);
    expect(r.body).toMatchObject({
      ok: true,
      status: "link_gerado",
      link:
        "https://manuh.test/convite#u=" + encodeURIComponent("https://x/recovery?token=SEGREDO2"),
    });
    expect(d.admin.inviteLink).not.toHaveBeenCalled();
    const { d: d2 } = deps({
      findUser: vi.fn(async () => found),
      createMember: vi.fn(async () => ({ error: "LIMITE_EQUIPE" })),
    });
    await handle(req(base), d2);
    expect(d2.admin.deleteUser).not.toHaveBeenCalled();
  });

  it("e-mail já na equipe é recusado", async () => {
    const { d } = deps({
      findUser: vi.fn(async () => ({ id: "x", confirmado: true, acessou: true, na_equipe: true })),
    });
    expect((await handle(req(base), d)).body).toEqual({ ok: false, codigo: "JA_NA_EQUIPE" });
  });

  it("reenviar convite: quem não entrou ainda recebe novo convite; papel e e-mail vêm do banco", async () => {
    const { d, calls } = deps();
    const r = await handle(
      req({ acao: "reenviar", user_id: "00000000-0000-0000-0000-0000000000b1", modo: "email" }),
      d,
    );
    expect(r.body).toEqual({ ok: true, status: "convite_enviado" });
    expect(calls).toEqual(["owner_team_member_email"]);
    expect(d.admin.inviteByEmail).toHaveBeenCalledWith("leo@teste.com", expect.any(String), "");
  });

  it("nunca registra link ou token no log", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { d } = deps();
    await handle(req({ ...base, modo: "link" }), d);
    const all = [...spy.mock.calls, ...err.mock.calls].flat().join(" ");
    expect(all).not.toContain("SEGREDO");
    spy.mockRestore();
    err.mockRestore();
  });
});

describe("validação do pedido de convite", () => {
  it("recusa dados malformados antes de qualquer ação", () => {
    expect(parseInvite({ ...base, email: "sem-arroba" })).toBeNull();
    expect(parseInvite({ ...base, nome: "L" })).toBeNull();
    expect(parseInvite({ ...base, modo: "sms" })).toBeNull();
    expect(parseInvite({ ...base, servicos: ["'; drop table staff; --"] })).toBeNull();
    expect(
      parseInvite({ ...base, horarios: [{ weekday: 9, starts: "09:00", ends: "10:00" }] }),
    ).toBeNull();
    expect(
      parseInvite({ ...base, horarios: [{ weekday: 1, starts: "9h", ends: "10:00" }] }),
    ).toBeNull();
    expect(parseInvite({ ...base, bio: "x".repeat(401) })).toBeNull();
  });
  it("papel não pode ser escolhido pelo navegador: o cadastro é sempre de colaborador", () => {
    const p = parseInvite({ ...base, role: "dono", papel: "dono" })!;
    expect(Object.keys(p)).not.toContain("role");
    expect(p.perms).toEqual({ perfil: true, horarios: true, ganhos: false });
  });
});

describe("link de convite compartilhado (anti-prévia do WhatsApp)", () => {
  it("nunca devolve o link do Supabase direto; devolve o endereço do site com o link no fragmento", () => {
    const out = linkParaCompartilhar(
      "https://manuh.test/",
      "https://abc.supabase.co/auth/v1/verify?token=T&type=invite",
    );
    expect(out.startsWith("https://manuh.test/convite#u=")).toBe(true);
    expect(out).not.toContain("/auth/v1/verify?");
    expect(new URL(out).search).toBe("");
  });
});
