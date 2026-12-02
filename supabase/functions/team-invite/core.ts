/* Convite de colaboradores — lógica pura (sem Deno), testada em tests/unit/team-invite.test.ts.
 *
 * Segurança:
 * - quem chama precisa mandar o próprio token; a identidade vem do Supabase Auth (getCaller);
 * - a checagem de proprietário e de vagas roda COM o token de quem chamou (team_check_invite);
 * - o cadastro roda com service_role numa função do banco que confere de novo o proprietário e o limite
 *   (gatilho t_staff_limit), então pedidos simultâneos não passam do limite;
 * - o link de convite só volta para o proprietário na resposta; nunca é registrado em log.
 */

export type Modo = "email" | "link";

export interface Admin {
  /** Supabase envia o e-mail de convite; cria o usuário. */
  inviteByEmail(
    email: string,
    redirectTo: string,
    nome: string,
  ): Promise<{ userId?: string; error?: string }>;
  /** Gera o link de convite (o proprietário envia por WhatsApp); cria o usuário. */
  inviteLink(
    email: string,
    redirectTo: string,
    nome: string,
  ): Promise<{ userId?: string; link?: string; error?: string }>;
  /** Para quem já tem login: link para criar nova senha. */
  recoveryLink(email: string, redirectTo: string): Promise<{ link?: string; error?: string }>;
  /** Para quem já tem login: e-mail para criar nova senha. */
  recoveryEmail(email: string, redirectTo: string): Promise<{ error?: string }>;
  deleteUser(id: string): Promise<void>;
  findUser(
    email: string,
  ): Promise<{ id: string; confirmado: boolean; acessou: boolean; na_equipe: boolean } | null>;
  createMember(
    args: Record<string, unknown>,
  ): Promise<{ data?: { barber_id: string }; error?: string }>;
}
export interface Deps {
  getCaller(token: string): Promise<{ id: string } | null>;
  /** Chama uma função do banco COM o token de quem pediu (as regras de acesso valem). */
  asCaller(
    token: string,
    fn: string,
    args: Record<string, unknown>,
  ): Promise<{ data?: unknown; error?: string }>;
  admin: Admin;
  siteUrl: string;
}
export interface Result {
  status: number;
  body: Record<string, unknown>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const fail = (status: number, codigo: string): Result => ({ status, body: { ok: false, codigo } });

/** Confere o formato do pedido antes de tocar em qualquer coisa. */
export function parseInvite(b: unknown) {
  if (!b || typeof b !== "object") return null;
  const x = b as {
    email?: unknown;
    nome?: unknown;
    bio?: unknown;
    modo?: unknown;
    servicos?: unknown;
    horarios?: unknown;
    permissoes?: unknown;
  };
  const email = typeof x.email === "string" ? x.email.trim().toLowerCase() : "";
  const nome = typeof x.nome === "string" ? x.nome.trim() : "";
  const bio = typeof x.bio === "string" ? x.bio.trim() : "";
  const modo = x.modo === "link" ? "link" : x.modo === "email" ? "email" : null;
  const servicos = Array.isArray(x.servicos) ? x.servicos : [];
  const horarios = Array.isArray(x.horarios) ? x.horarios : [];
  const p = (x.permissoes ?? {}) as { perfil?: unknown; horarios?: unknown; ganhos?: unknown };
  if (!EMAIL.test(email) || email.length > 120) return null;
  if (nome.length < 2 || nome.length > 80 || bio.length > 400 || !modo) return null;
  if (servicos.length > 50 || !servicos.every((s) => typeof s === "string" && UUID.test(s)))
    return null;
  if (
    horarios.length > 21 ||
    !horarios.every((h) => {
      const r = h as { weekday?: unknown; starts?: unknown; ends?: unknown };
      return (
        Number.isInteger(r.weekday) &&
        (r.weekday as number) >= 0 &&
        (r.weekday as number) <= 6 &&
        typeof r.starts === "string" &&
        typeof r.ends === "string" &&
        HHMM.test(r.starts) &&
        HHMM.test(r.ends)
      );
    })
  )
    return null;
  const perms = {
    perfil: p.perfil !== false,
    horarios: p.horarios !== false,
    ganhos: p.ganhos !== false,
  };
  return { email, nome, bio, modo: modo as Modo, servicos: servicos as string[], horarios, perms };
}

/** O link do Supabase (verify) NÃO é enviado direto: a prévia do WhatsApp o abriria e gastaria o convite.
 * Enviamos um endereço do próprio site; o link fica no fragmento (#), que o servidor e as prévias não leem.
 * A página /convite só mostra o botão; quem toca nele é que abre o link. */
export function linkParaCompartilhar(siteUrl: string, link: string): string {
  return `${siteUrl.replace(/\/$/, "")}/convite#u=${encodeURIComponent(link)}`;
}

export async function handle(
  req: { method: string; authorization: string | null; body: unknown },
  deps: Deps,
): Promise<Result> {
  if (req.method !== "POST") return fail(405, "METODO");
  const token = (req.authorization ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return fail(401, "NAO_AUTENTICADO");
  const caller = await deps.getCaller(token);
  if (!caller) return fail(401, "NAO_AUTENTICADO");
  const redirectTo = `${deps.siteUrl.replace(/\/$/, "")}/senha`;
  const acao = (req.body as { acao?: unknown } | null)?.acao;

  if (acao === "reenviar") {
    const b = req.body as { user_id?: unknown; modo?: unknown };
    const user = typeof b.user_id === "string" && UUID.test(b.user_id) ? b.user_id : null;
    const modo: Modo | null = b.modo === "link" ? "link" : b.modo === "email" ? "email" : null;
    if (!user || !modo) return fail(400, "DADOS");
    const info = await deps.asCaller(token, "owner_team_member_email", { p_user: user });
    if (info.error) return fail(403, info.error);
    const m = info.data as { email: string; primeiro_acesso_feito: boolean; encerrado: boolean };
    if (m.encerrado) return fail(400, "ENCERRADO");
    if (modo === "link") {
      const r = m.primeiro_acesso_feito
        ? await deps.admin.recoveryLink(m.email, redirectTo)
        : await deps.admin.inviteLink(m.email, redirectTo, "");
      if (r.error || !r.link) return fail(502, "CONVITE_FALHOU");
      return {
        status: 200,
        body: { ok: true, status: "link_gerado", link: linkParaCompartilhar(deps.siteUrl, r.link) },
      };
    }
    const r = m.primeiro_acesso_feito
      ? await deps.admin.recoveryEmail(m.email, redirectTo)
      : await deps.admin.inviteByEmail(m.email, redirectTo, "");
    if (r.error) return fail(502, "CONVITE_FALHOU");
    return { status: 200, body: { ok: true, status: "convite_enviado" } };
  }

  if (acao !== "convidar") return fail(400, "DADOS");
  const inv = parseInvite(req.body);
  if (!inv) return fail(400, "DADOS");

  // 1. proprietário + vaga + e-mail livre, com as regras do banco e o token de quem pediu
  const check = await deps.asCaller(token, "team_check_invite", { p_email: inv.email });
  if (check.error) return fail(check.error === "SEM_PERMISSAO" ? 403 : 409, check.error);

  // 2. login: novo (convite) ou já existente (ex.: ex-colaborador sendo recontratado)
  const existing = await deps.admin.findUser(inv.email);
  if (existing?.na_equipe) return fail(409, "JA_NA_EQUIPE");
  let userId: string | undefined;
  let link: string | undefined;
  let created = false;
  if (existing) {
    userId = existing.id;
  } else if (inv.modo === "email") {
    const r = await deps.admin.inviteByEmail(inv.email, redirectTo, inv.nome);
    if (r.error || !r.userId) return fail(502, "CONVITE_FALHOU");
    userId = r.userId;
    created = true;
  } else {
    const r = await deps.admin.inviteLink(inv.email, redirectTo, inv.nome);
    if (r.error || !r.userId || !r.link) return fail(502, "CONVITE_FALHOU");
    userId = r.userId;
    link = r.link;
    created = true;
  }

  // 3. cadastro completo numa transação do banco (limite garantido pelo gatilho)
  const mem = await deps.admin.createMember({
    p_owner: caller.id,
    p_user: userId,
    p_name: inv.nome,
    p_bio: inv.bio,
    p_services: inv.servicos,
    p_hours: inv.horarios,
    p_perms: inv.perms,
  });
  if (mem.error || !mem.data) {
    // desfaz o login criado agora, para não sobrar convite sem cadastro
    if (created && userId) await deps.admin.deleteUser(userId);
    return fail(409, mem.error ?? "CADASTRO_FALHOU");
  }

  // 4. quem já tinha login recebe acesso para criar nova senha
  if (existing) {
    if (inv.modo === "link") {
      const r = existing.confirmado
        ? await deps.admin.recoveryLink(inv.email, redirectTo)
        : await deps.admin.inviteLink(inv.email, redirectTo, inv.nome);
      link = r.link;
      if (r.error || !link)
        return {
          status: 200,
          body: { ok: true, barber_id: mem.data.barber_id, status: "cadastrado_sem_link" },
        };
    } else {
      const r = existing.confirmado
        ? await deps.admin.recoveryEmail(inv.email, redirectTo)
        : await deps.admin.inviteByEmail(inv.email, redirectTo, inv.nome);
      if (r.error)
        return {
          status: 200,
          body: { ok: true, barber_id: mem.data.barber_id, status: "cadastrado_sem_email" },
        };
    }
  }
  return {
    status: 200,
    body: {
      ok: true,
      barber_id: mem.data.barber_id,
      status: inv.modo === "email" ? "convite_enviado" : "link_gerado",
      ...(link ? { link: linkParaCompartilhar(deps.siteUrl, link) } : {}),
    },
  };
}
