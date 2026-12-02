/* MODO DEMONSTRAÇÃO — equipe, área individual e convite, imitando as regras do banco real
   (supabase/migrations/20261018000000_equipe.sql e supabase/functions/team-invite).
   Nenhum convite real é enviado. Não é barreira de segurança: a proteção real está no banco. */
import { parseInvite } from "../../../../supabase/functions/team-invite/core";
import type { Row } from "./seed";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = any;
interface Ctx {
  T: (name: string) => Row[];
  byId: (table: string, id: unknown) => Row | undefined;
  me: () => Row | undefined;
  requireStaff: () => Row;
  requireOwner: () => Row;
  fail: (code: string) => never;
  audit: (action: string, entity: string, details?: Record<string, unknown>) => void;
  uid: (p?: string) => string;
  localDay: (iso: string | number | Date) => string;
  atLocal: (day: string, hhmm: string) => string;
  addDaysStr: (day: string, n: number) => string;
  weekdayOf: (day: string) => number;
  workRanges: (barber: string, day: string) => [number, number][];
}
export const LIMITE = 2;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function equipeRpc(c: Ctx) {
  const {
    T,
    byId,
    requireStaff,
    requireOwner,
    fail,
    audit,
    uid,
    localDay,
    atLocal,
    addDaysStr,
    weekdayOf,
    workRanges,
  } = c;
  const nowIso = () => new Date().toISOString();
  const used = () => T("staff").filter((s) => s.role === "barbeiro" && !s.ended_at).length;
  const status = (s: Row) =>
    s.ended_at
      ? "encerrado"
      : s.disabled_at
        ? "desativado"
        : !s.last_sign_in_at
          ? "convite_pendente"
          : "ativo";
  const future = (barber: string) =>
    T("appointments").filter(
      (a) =>
        a.barber_id === barber &&
        ["pendente", "confirmado"].includes(a.status) &&
        Date.parse(a.starts_at) > Date.now(),
    );

  function parseHours(rows: unknown): { weekday: number; starts: string; ends: string }[] {
    if (!Array.isArray(rows)) fail("HORARIO_INVALIDO");
    const out = (rows as Row[]).map((r) => {
      const w = Number(r.weekday);
      const s = String(r.starts ?? "").slice(0, 5);
      const e = String(r.ends ?? "").slice(0, 5);
      if (!Number.isInteger(w) || w < 0 || w > 6 || !HHMM.test(s) || !HHMM.test(e) || s >= e)
        fail("HORARIO_INVALIDO");
      return { weekday: w, starts: s, ends: e };
    });
    for (let d = 0; d < 7; d++) {
      const day = out.filter((r) => r.weekday === d).sort((a, b) => (a.starts < b.starts ? -1 : 1));
      if (day.length > 3) fail("MUITOS_TURNOS");
      for (let i = 1; i < day.length; i++)
        if (day[i]!.starts < day[i - 1]!.ends) fail("TURNOS_SOBREPOSTOS");
    }
    return out;
  }
  /** agendamentos futuros que ficariam fora do expediente proposto */
  function conflicts(barber: string, rows: { weekday: number; starts: string; ends: string }[]) {
    return future(barber)
      .filter((a) => {
        const day = localDay(a.starts_at);
        const bh = T("business_hours").find((h) => h.weekday === weekdayOf(day));
        if (!bh || bh.closed) return true;
        const s = Date.parse(a.starts_at);
        const e = Date.parse(a.ends_at);
        const ranges = rows.length
          ? rows
              .filter((r) => r.weekday === weekdayOf(day))
              .map((r) => [
                Math.max(
                  Date.parse(atLocal(day, String(bh.opens))),
                  Date.parse(atLocal(day, r.starts)),
                ),
                Math.min(
                  Date.parse(atLocal(day, String(bh.closes))),
                  Date.parse(atLocal(day, r.ends)),
                ),
              ])
          : [
              [
                Date.parse(atLocal(day, String(bh.opens))),
                Date.parse(atLocal(day, String(bh.closes))),
              ],
            ];
        return !ranges.some(([x, y]) => x! <= s && y! >= e);
      })
      .map((a) => ({
        id: a.id,
        starts_at: a.starts_at,
        servico: byId("services", a.service_id)?.name ?? "",
        cliente: String(byId("customers", a.customer_id)?.name ?? "").split(" ")[0],
      }));
  }
  const ownOrOwner = (barber: unknown) => {
    const st = requireStaff();
    if (st.role !== "dono") {
      if (!st.barber_id || barber !== st.barber_id) fail("NAO_ENCONTRADO");
      if (st.perm_horarios === false) fail("SEM_PERMISSAO");
    }
    return st;
  };
  const mark = (barber: string, key: string) => {
    for (const s of T("staff").filter(
      (x) => x.barber_id === barber && x.role === "barbeiro" && !x.ended_at,
    ))
      s.onboarding = { ...(s.onboarding ?? {}), [key]: nowIso() };
  };

  const rpc: Record<string, (a: Args) => unknown> = {
    owner_team_overview: () => {
      requireOwner();
      return {
        limite: LIMITE,
        usados: used(),
        membros: T("staff")
          .filter((s) => s.role === "barbeiro")
          .map((s) => {
            const b = byId("barbers", s.barber_id);
            const f = future(s.barber_id).sort((x, y) => (x.starts_at < y.starts_at ? -1 : 1));
            return {
              user_id: s.user_id,
              email: s.email ?? null,
              nome: s.display_name || b?.name || "",
              barber_id: s.barber_id,
              barber_name: b?.name ?? null,
              photo_url: b?.photo_url ?? null,
              no_site: b?.active ?? null,
              status: status(s),
              convidado_em: s.invited_at ?? s.created_at,
              ultimo_acesso: s.last_sign_in_at ?? null,
              disabled_at: s.disabled_at ?? null,
              disabled_reason: s.disabled_reason ?? "",
              ended_at: s.ended_at ?? null,
              ended_reason: s.ended_reason ?? "",
              perms: {
                perfil: s.perm_perfil !== false,
                horarios: s.perm_horarios !== false,
                ganhos: s.perm_ganhos !== false,
              },
              servicos: T("barber_services").filter((x) => x.barber_id === s.barber_id).length,
              turnos: T("barber_hours").filter((x) => x.barber_id === s.barber_id).length,
              passos: Object.keys(s.onboarding ?? {}).length,
              futuros: f.length,
              proximo: f[0]
                ? {
                    starts_at: f[0].starts_at,
                    servico: byId("services", f[0].service_id)?.name ?? "",
                  }
                : null,
            };
          }),
      };
    },
    owner_team_set_perms: (a) => {
      requireOwner();
      const s =
        T("staff").find((x) => x.user_id === a.p_user && x.role === "barbeiro" && !x.ended_at) ??
        fail("NAO_ENCONTRADO");
      if (a.p_perfil != null) s.perm_perfil = a.p_perfil;
      if (a.p_horarios != null) s.perm_horarios = a.p_horarios;
      if (a.p_ganhos != null) s.perm_ganhos = a.p_ganhos;
      return null;
    },
    owner_team_disable: (a) => {
      const st = requireOwner();
      if (a.p_user === st.user_id) fail("NAO_REMOVA_A_SI");
      const s =
        T("staff").find(
          (x) => x.user_id === a.p_user && x.role === "barbeiro" && !x.ended_at && !x.disabled_at,
        ) ?? fail("NAO_ENCONTRADO");
      Object.assign(s, {
        disabled_at: nowIso(),
        disabled_reason: String(a.p_reason ?? "").slice(0, 300),
      });
      audit("equipe_desativado", "staff");
      return null;
    },
    owner_team_enable: (a) => {
      requireOwner();
      const s =
        T("staff").find(
          (x) => x.user_id === a.p_user && x.role === "barbeiro" && !x.ended_at && x.disabled_at,
        ) ?? fail("NAO_ENCONTRADO");
      Object.assign(s, { disabled_at: null, disabled_reason: "" });
      return null;
    },
    owner_team_end: (a) => {
      requireOwner();
      if (String(a.p_reason ?? "").trim().length < 3) fail("MOTIVO_OBRIGATORIO");
      const s =
        T("staff").find((x) => x.user_id === a.p_user && x.role === "barbeiro" && !x.ended_at) ??
        fail("NAO_ENCONTRADO");
      if (future(s.barber_id).length) fail("TEM_AGENDAMENTOS_FUTUROS");
      Object.assign(s, {
        ended_at: nowIso(),
        ended_reason: String(a.p_reason).trim().slice(0, 300),
        disabled_at: s.disabled_at ?? nowIso(),
      });
      const b = byId("barbers", s.barber_id);
      if (b) b.active = false;
      audit("equipe_encerrado", "staff");
      return null;
    },
    staff_set_hours: (a) => {
      const st = ownOrOwner(a.p_barber);
      if (!byId("barbers", a.p_barber)) fail("NAO_ENCONTRADO");
      const rows = parseHours(a.p_rows);
      const conf = conflicts(a.p_barber, rows);
      if (conf.length && !a.p_confirm) return { salvo: false, conflitos: conf };
      c.T("barber_hours");
      const db = T("barber_hours");
      for (let i = db.length - 1; i >= 0; i--) if (db[i]!.barber_id === a.p_barber) db.splice(i, 1);
      for (const r of rows)
        db.push({
          id: uid("bh"),
          barber_id: a.p_barber,
          weekday: r.weekday,
          starts: `${r.starts}:00`,
          ends: `${r.ends}:00`,
        });
      mark(a.p_barber, "horarios_at");
      void st;
      return { salvo: true, conflitos: conf };
    },
    staff_add_block: (a) => {
      ownOrOwner(a.p_barber);
      const s = Date.parse(a.p_starts);
      const e = Date.parse(a.p_ends);
      if (!s || !e || e <= s || e < Date.now()) fail("DATA_INVALIDA");
      const conf = T("appointments")
        .filter(
          (x) =>
            (!a.p_barber || x.barber_id === a.p_barber) &&
            ["pendente", "confirmado"].includes(x.status) &&
            Date.parse(x.starts_at) < e &&
            Date.parse(x.ends_at) > s,
        )
        .map((x) => ({
          id: x.id,
          starts_at: x.starts_at,
          servico: byId("services", x.service_id)?.name ?? "",
          cliente: String(byId("customers", x.customer_id)?.name ?? "").split(" ")[0],
        }));
      if (conf.length && !a.p_confirm) return { salvo: false, conflitos: conf };
      const id = uid("tb");
      T("time_blocks").push({
        id,
        barber_id: a.p_barber ?? null,
        kind: a.p_kind,
        starts_at: new Date(s).toISOString(),
        ends_at: new Date(e).toISOString(),
        note: String(a.p_note ?? "").slice(0, 200),
      });
      return { salvo: true, id, conflitos: conf };
    },
    staff_remove_block: (a) => {
      const st = requireStaff();
      const b = byId("time_blocks", a.p_id);
      if (!b || (st.role !== "dono" && b.barber_id !== st.barber_id)) fail("NAO_ENCONTRADO");
      if (st.role !== "dono" && st.perm_horarios === false) fail("SEM_PERMISSAO");
      const db = T("time_blocks");
      db.splice(db.indexOf(b!), 1);
      return null;
    },
    staff_my_profile: () => {
      const st = requireStaff();
      if (!st.barber_id) fail("SEM_PROFISSIONAL");
      const b = byId("barbers", st.barber_id)!;
      const ob = st.onboarding ?? {};
      const serv = T("barber_services").filter(
        (x) => x.barber_id === b.id && byId("services", x.service_id)?.active,
      ).length;
      const today = localDay(Date.now());
      let open = false;
      for (let i = 0; i < 14 && !open; i++)
        open = workRanges(b.id, addDaysStr(today, i)).some(([, y]) => y > Date.now());
      open = open && serv > 0;
      const owner = st.role === "dono";
      return {
        user_id: st.user_id,
        role: st.role,
        display_name: st.display_name,
        email: st.email ?? null,
        barber: {
          id: b.id,
          name: b.name,
          bio: b.bio ?? "",
          photo_url: b.photo_url ?? "",
          active: b.active,
        },
        perms: {
          perfil: owner || st.perm_perfil !== false,
          horarios: owner || st.perm_horarios !== false,
          ganhos: owner || st.perm_ganhos !== false,
        },
        checklist: [
          { item: "perfil", feito: !!ob.perfil_at },
          { item: "dias", feito: !!ob.horarios_at && open },
          { item: "horarios", feito: !!ob.horarios_at },
          { item: "servicos", feito: !!ob.servicos_at && serv > 0 },
          { item: "disponibilidade", feito: open && b.active },
          { item: "agenda", feito: !!ob.agenda_at },
        ],
        segue_barbearia: !T("barber_hours").some((h) => h.barber_id === b.id),
        horarios: T("barber_hours")
          .filter((h) => h.barber_id === b.id)
          .map((h) => ({
            weekday: h.weekday,
            starts: String(h.starts).slice(0, 5),
            ends: String(h.ends).slice(0, 5),
          }))
          .sort((x, y) => x.weekday - y.weekday || (x.starts < y.starts ? -1 : 1)),
        loja: T("business_hours")
          .map((h) => ({
            weekday: h.weekday,
            closed: h.closed,
            opens: h.opens ? String(h.opens).slice(0, 5) : null,
            closes: h.closes ? String(h.closes).slice(0, 5) : null,
          }))
          .sort((x, y) => x.weekday - y.weekday),
        servicos: T("services")
          .filter((s) => s.active)
          .map((s) => ({
            id: s.id,
            name: s.name,
            price_cents: s.price_cents,
            duration_min: s.duration_min,
            autorizado: T("barber_services").some(
              (x) => x.barber_id === b.id && x.service_id === s.id,
            ),
          })),
        bloqueios: T("time_blocks")
          .filter(
            (t) => (t.barber_id === b.id || !t.barber_id) && Date.parse(t.ends_at) > Date.now(),
          )
          .map((t) => ({
            id: t.id,
            kind: t.kind,
            starts_at: t.starts_at,
            ends_at: t.ends_at,
            note: t.note ?? "",
            geral: !t.barber_id,
          })),
        proximos: future(b.id)
          .sort((x, y) => (x.starts_at < y.starts_at ? -1 : 1))
          .slice(0, 5)
          .map((a) => ({
            id: a.id,
            starts_at: a.starts_at,
            status: a.status,
            servico: byId("services", a.service_id)?.name ?? "",
            cliente: String(byId("customers", a.customer_id)?.name ?? "").split(" ")[0],
          })),
      };
    },
    staff_update_my_profile: (a) => {
      const st = requireStaff();
      if (!st.barber_id) fail("SEM_PROFISSIONAL");
      if (st.role !== "dono" && st.perm_perfil === false) fail("SEM_PERMISSAO");
      const name = String(a.p_display_name ?? "").trim();
      const photo = String(a.p_photo_url ?? "").trim();
      if (name.length < 2 || name.length > 80) fail("NOME_INVALIDO");
      if (String(a.p_bio ?? "").length > 400) fail("TEXTO_LONGO");
      if (photo && !/^https:\/\/\S+$/.test(photo)) fail("FOTO_INVALIDA");
      st.display_name = name;
      st.onboarding = { ...(st.onboarding ?? {}), perfil_at: nowIso() };
      Object.assign(byId("barbers", st.barber_id)!, {
        bio: String(a.p_bio ?? "").trim(),
        photo_url: photo,
      });
      return null;
    },
    staff_onboarding_mark: (a) => {
      const st = requireStaff();
      if (!["servicos", "agenda"].includes(a.p_item)) fail("DADOS");
      st.onboarding = {
        ...(st.onboarding ?? {}),
        [`${a.p_item}_at`]: st.onboarding?.[`${a.p_item}_at`] ?? nowIso(),
      };
      return null;
    },
  };

  /** functions.invoke("team-invite") — mesmas checagens do servidor, sem enviar nada de verdade. */
  function invite(body: Args) {
    requireOwner();
    if (body?.acao === "reenviar") {
      const s =
        T("staff").find((x) => x.user_id === body.user_id && x.role === "barbeiro") ??
        fail("NAO_ENCONTRADO");
      if (s.ended_at) fail("ENCERRADO");
      return {
        ok: true,
        status: body.modo === "link" ? "link_gerado" : "convite_enviado",
        demo: true,
      };
    }
    // os IDs da demonstração não são UUID: valida o resto igual ao servidor e confere os serviços pela lista
    const inv = parseInvite({ ...body, servicos: [] }) ?? fail("DADOS");
    inv.servicos = (Array.isArray(body?.servicos) ? (body.servicos as unknown[]) : []).filter(
      (x): x is string => typeof x === "string" && !!byId("services", x),
    );
    if (T("staff").some((x) => !x.ended_at && String(x.email ?? "").toLowerCase() === inv.email))
      fail("JA_NA_EQUIPE");
    if (used() >= LIMITE) fail("LIMITE_EQUIPE");
    const hours = parseHours(inv.horarios);
    const barber = uid("b");
    T("barbers").push({
      id: barber,
      name: inv.nome,
      bio: inv.bio,
      photo_url: "",
      active: true,
      sort: T("barbers").length,
      commission_pct: 0,
    });
    for (const s of inv.servicos)
      if (byId("services", s)) T("barber_services").push({ barber_id: barber, service_id: s });
    for (const r of hours)
      T("barber_hours").push({
        id: uid("bh"),
        barber_id: barber,
        weekday: r.weekday,
        starts: `${r.starts}:00`,
        ends: `${r.ends}:00`,
      });
    const old = T("staff").find((x) => String(x.email ?? "").toLowerCase() === inv.email);
    const row = {
      user_id: old?.user_id ?? uid("u"),
      role: "barbeiro",
      barber_id: barber,
      display_name: inv.nome,
      email: inv.email,
      created_at: old?.created_at ?? nowIso(),
      invited_at: nowIso(),
      last_sign_in_at: old?.last_sign_in_at ?? null,
      disabled_at: null,
      ended_at: null,
      perm_perfil: inv.perms.perfil,
      perm_horarios: inv.perms.horarios,
      perm_ganhos: inv.perms.ganhos,
      onboarding: hours.length ? { horarios_at: nowIso() } : {},
    };
    if (old) Object.assign(old, row);
    else T("staff").push(row);
    audit("equipe_convite", "staff", { nome: inv.nome });
    return {
      ok: true,
      status: inv.modo === "link" ? "link_gerado" : "convite_enviado",
      barber_id: barber,
      demo: true,
    };
  }
  return { rpc, invite };
}
