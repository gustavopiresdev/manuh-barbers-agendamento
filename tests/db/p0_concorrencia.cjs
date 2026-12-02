/* P0 — concorrência entre "trocar o barbeiro do horário" e "registrar pagamento".
 * Duas conexões reais ao mesmo banco descartável, cada uma numa transação aberta,
 * para provar que nenhuma ordem de chegada deixa pagamento no barbeiro errado.
 * Rodar: node tests/db/postgres/run.cjs tests/db/p0_concorrencia.cjs
 */
const DONO = "00000000-0000-0000-0000-0000000000a1";
const LEO = "10000000-0000-0000-0000-0000000000b1";
const RAFA = "10000000-0000-0000-0000-0000000000b2";
const SVC = "20000000-0000-0000-0000-000000000001";
const AP1 = "40000000-0000-0000-0000-000000000001";
const AP2 = "40000000-0000-0000-0000-000000000002";

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
function confere(cond, msg) {
  if (!cond) throw new Error(`FALHA [${msg}]`);
  console.log("    ok ", msg);
}
async function comoDono(cn) {
  await cn.query("begin");
  await cn.query("select set_config('request.jwt.claim.sub', $1, true)", [DONO]);
  await cn.query("set local role authenticated");
}
/** Inicia a consulta e devolve { promessa, terminou() } sem esperar. */
function inicia(cn, sql, params) {
  let pronto = false;
  const promessa = cn.query(sql, params).then(
    (r) => ((pronto = true), { ok: r }),
    (e) => ((pronto = true), { erro: e.message }),
  );
  return { promessa, terminou: () => pronto };
}

module.exports = async ({ c, conn }) => {
  await c.query(`
    update public.business_hours set closed = false, opens = '09:00', closes = '19:00';
    insert into auth.users (id, email) values ('${DONO}', 'dono@teste');
    insert into public.barbers (id, name, active) values ('${LEO}', 'Leo', true), ('${RAFA}', 'Rafa', true);
    insert into public.services (id, name, price_cents, duration_min, active) values ('${SVC}', 'Corte', 4000, 30, true);
    insert into public.barber_services values ('${LEO}', '${SVC}'), ('${RAFA}', '${SVC}');
    insert into public.staff (user_id, role, barber_id, display_name) values ('${DONO}', 'dono', null, 'Dono');
    insert into public.customers (id, name, phone) values ('30000000-0000-0000-0000-0000000000c1', 'Cliente', '5598999990001');
    insert into public.appointments (id, customer_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min, source)
    select v.id::uuid, '30000000-0000-0000-0000-0000000000c1', '${RAFA}', '${SVC}',
           ((current_date + 3)::timestamp + v.h::time) at time zone 'America/Sao_Paulo',
           ((current_date + 3)::timestamp + v.h::time + interval '30 min') at time zone 'America/Sao_Paulo', 'confirmado', 4000, 30, 'equipe'
    from (values ('${AP1}', '10:00'), ('${AP2}', '14:00')) v(id, h);
  `);
  const inicio = (id) => `(select starts_at from public.appointments where id = '${id}')`;

  // Cenário 1: a troca de barbeiro chega primeiro; o pagamento chega no meio.
  {
    const t1 = conn();
    const t2 = conn();
    await t1.connect();
    await t2.connect();
    await comoDono(t1);
    await comoDono(t2);
    await t1.query(`select public.staff_reschedule('${AP1}', ${inicio(AP1)}, '${LEO}')`);
    const pag = inicia(t2, `select public.owner_record_payment('${AP1}', 1000, 'pix', 'sinal')`);
    await espera(600);
    confere(
      !pag.terminou(),
      "cenário 1: pagamento espera a troca de barbeiro em andamento (trava)",
    );
    await t1.query("commit");
    const r = await pag.promessa;
    confere(
      r.erro === "PAGAMENTO_BARBEIRO_DIVERGENTE",
      `cenário 1: pagamento antigo é recusado (${r.erro || "passou"})`,
    );
    await t2.query("rollback");
    await t1.end();
    await t2.end();
  }

  // Cenário 2: o pagamento chega primeiro; a troca de barbeiro chega no meio.
  {
    const t1 = conn();
    const t2 = conn();
    await t1.connect();
    await t2.connect();
    await comoDono(t1);
    await comoDono(t2);
    await t2.query(`select public.owner_record_payment('${AP2}', 1000, 'pix', 'sinal')`);
    const troca = inicia(t1, `select public.staff_reschedule('${AP2}', ${inicio(AP2)}, '${LEO}')`);
    await espera(600);
    confere(
      !troca.terminou(),
      "cenário 2: troca de barbeiro espera o pagamento em andamento (trava)",
    );
    await t2.query("commit");
    const r = await troca.promessa;
    confere(
      r.erro === "TEM_PAGAMENTO_TROCA_BARBEIRO",
      `cenário 2: troca é recusada depois do pagamento (${r.erro || "passou"})`,
    );
    await t1.query("rollback");
    await t1.end();
    await t2.end();
  }

  const { rows } = await c.query(`
    select count(*)::int as n from public.payments p join public.appointments a on a.id = p.appointment_id
    where p.voided_at is null and p.barber_id is distinct from a.barber_id`);
  confere(rows[0].n === 0, "nenhum pagamento ativo ficou em barbeiro diferente do horário");
  const { rows: ap } = await c.query(`select id, barber_id from public.appointments order by id`);
  confere(
    ap[0].barber_id === LEO && ap[1].barber_id === RAFA,
    "AP1 foi para o Leo (sem pagamento); AP2 ficou com o Rafa (com sinal)",
  );
  const { rows: pg } = await c.query(`select appointment_id, barber_id from public.payments`);
  confere(
    pg.length === 1 && pg[0].appointment_id === AP2 && pg[0].barber_id === RAFA,
    "só o sinal do AP2 existe, no Rafa",
  );
};
