/* Remuneração — fórmulas iguais no app e no banco, e operações financeiras simultâneas.
 * Rodar: node tests/db/postgres/run.cjs tests/db/remuneracao_concorrencia.cjs
 */
const casos = require("../fixtures/remuneracao-casos.json");

const DONO = "00000000-0000-0000-0000-0000000000a1";
const LEO = "10000000-0000-0000-0000-0000000000b1";
const SVC = "20000000-0000-0000-0000-000000000001";
const AP = "40000000-0000-0000-0000-000000000001";

function confere(cond, msg) {
  if (!cond) throw new Error(`FALHA [${msg}]`);
  console.log("    ok ", msg);
}
async function comoDono(cn) {
  await cn.query("begin");
  await cn.query("select set_config('request.jwt.claim.sub', $1, true)", [DONO]);
  await cn.query("set local role authenticated");
}
const tenta = (cn, sql, params) =>
  cn.query(sql, params).then(
    (r) => ({ ok: r.rows[0] }),
    (e) => ({ erro: e.message }),
  );
/** Dispara as duas operações juntas; quem termina primeiro confirma (ou desfaz) antes de esperar a outra,
 *  como dois usuários reais. Sem isso o próprio teste travaria esperando a trava do banco. */
async function duelo(a, b, sql, pa, pb) {
  const ja = tenta(a, sql, pa).then((r) => ({ quem: a, r }));
  const jb = tenta(b, sql, pb).then((r) => ({ quem: b, r }));
  const primeiro = await Promise.race([ja, jb]);
  await primeiro.quem.query(primeiro.r.erro ? "rollback" : "commit");
  const segundo = await (primeiro.quem === a ? jb : ja);
  await segundo.quem.query(segundo.r.erro ? "rollback" : "commit");
  return [primeiro.r, segundo.r];
}

module.exports = async ({ c, conn }) => {
  // 1. fórmula do banco = fórmula do app, caso a caso
  for (const k of casos.comissao) {
    const { rows } = await c.query("select app_private.commission_amount($1, $2, $3, $4) as v", [
      k.kind,
      k.percent_bp,
      k.fixed_cents,
      k.base,
    ]);
    confere(rows[0].v === k.esperado, `banco = app: ${k.caso} → ${k.esperado}`);
  }

  await c.query(`
    update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
    update public.settings set comissao_base = 'preco_servico';
    insert into auth.users (id, email) values ('${DONO}', 'dono@teste');
    insert into public.barbers (id, name, active) values ('${LEO}', 'Leo', true);
    insert into public.services (id, name, price_cents, duration_min, active) values ('${SVC}', 'Corte', 5000, 30, true);
    insert into public.barber_services values ('${LEO}', '${SVC}');
    insert into public.staff (user_id, role, barber_id, display_name) values ('${DONO}', 'dono', null, 'Dono');
    insert into public.customers (id, name, phone) values ('30000000-0000-0000-0000-000000000001', 'Cliente', '5598999990001');
    insert into public.appointments (id, customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source)
    values ('${AP}', '30000000-0000-0000-0000-000000000001', '${LEO}', '${SVC}', now() - interval '2 days', now() - interval '2 days' + interval '30 min', 'concluido', 5000, 30, 'equipe');
    insert into public.commission_rules (barber_id, kind, percent_bp, valid_from) values ('${LEO}', 'percentual', 6000, current_date - 30);
  `);

  // 2. duas aprovações do mesmo atendimento ao mesmo tempo → uma apuração só
  {
    const a = conn();
    const b = conn();
    await a.connect();
    await b.connect();
    await comoDono(a);
    await comoDono(b);
    const sql = "select public.owner_commission_approve(array[$1::uuid]) as r";
    const [ra, rb] = await duelo(a, b, sql, [AP], [AP]);
    const aprovados = [ra, rb].map((x) => x.ok?.r?.aprovados ?? 0);
    confere(
      aprovados.sort().join(",") === "0,1",
      "aprovação simultânea: uma aprova, a outra vê JA_APROVADO",
    );
    const { rows } = await c.query(
      `select count(*)::int n from public.commission_entries where appointment_id = '${AP}'`,
    );
    confere(rows[0].n === 1, "existe exatamente uma apuração do atendimento");
    await a.end();
    await b.end();
  }

  // saldo atual: R$ 30,00
  // 3. dois repasses diferentes de R$ 30,00 ao mesmo tempo → só um cabe no saldo
  {
    const a = conn();
    const b = conn();
    await a.connect();
    await b.connect();
    await comoDono(a);
    await comoDono(b);
    const sql = `select public.owner_payout_create($1, 3000, current_date, null, null, '', 'pix', '', $2) as id`;
    const [ra, rb] = await duelo(
      a,
      b,
      sql,
      [LEO, "cccccccc-0000-0000-0000-000000000001"],
      [LEO, "cccccccc-0000-0000-0000-000000000002"],
    );
    const erros = [ra.erro, rb.erro].filter(Boolean);
    confere(
      erros.length === 1 && erros[0] === "SALDO_INSUFICIENTE",
      `repasses simultâneos: um passa, o outro recebe SALDO_INSUFICIENTE (${erros.join(", ")})`,
    );
    const { rows } = await c.query(
      `select coalesce(sum(amount_cents), 0)::int s from public.commission_payouts where voided_at is null`,
    );
    confere(rows[0].s === 3000, "total repassado não passou do saldo (R$ 30,00)");
    await a.end();
    await b.end();
  }

  // 4. o MESMO repasse enviado duas vezes ao mesmo tempo (clique duplo em duas abas) → um registro
  {
    await c.query(
      `insert into public.commission_entries (barber_id, kind, amount_cents, reason) values ('${LEO}', 'ajuste', 1000, 'saldo para o teste')`,
    );
    const a = conn();
    const b = conn();
    await a.connect();
    await b.connect();
    await comoDono(a);
    await comoDono(b);
    const sql = `select public.owner_payout_create($1, 1000, current_date, null, null, '', 'pix', '', $2) as id`;
    const key = "dddddddd-0000-0000-0000-000000000001";
    const [ra, rb] = await duelo(a, b, sql, [LEO, key], [LEO, key]);
    confere(
      ra.ok && rb.ok && ra.ok.id === rb.ok.id,
      "mesma chave em duas conexões devolve o mesmo repasse",
    );
    const { rows } = await c.query(
      `select count(*)::int n from public.commission_payouts where request_key = '${key}'`,
    );
    confere(rows[0].n === 1, "um único registro para a mesma operação");
    await a.end();
    await b.end();
  }

  const { rows: fim } = await c.query(`
    select (select sum(amount_cents) from public.commission_entries) - (select sum(amount_cents) from public.commission_payouts where voided_at is null) as saldo`);
  confere(
    Number(fim[0].saldo) === 0,
    "saldo final fecha em zero (30 + 10 aprovados − 30 − 10 repassados)",
  );
};
