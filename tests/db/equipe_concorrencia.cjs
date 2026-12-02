/* Equipe — o limite de 2 colaboradores vale mesmo com cadastros ao mesmo tempo.
 * Rodar: node tests/db/postgres/run.cjs tests/db/equipe_concorrencia.cjs
 */
const DONO = "00000000-0000-0000-0000-0000000000a1";
const USERS = [1, 2, 3, 4].map((i) => `00000000-0000-0000-0000-0000000000b${i}`);

function confere(cond, msg) {
  if (!cond) throw new Error(`FALHA [${msg}]`);
  console.log("    ok ", msg);
}
const tenta = (cn, sql, params) =>
  cn.query(sql, params).then(
    (r) => ({ ok: r.rows[0] }),
    (e) => ({ erro: e.message }),
  );
async function comoServidor(cn) {
  await cn.query("begin");
  await cn.query("set local role service_role");
}
const CRIA = `select public.team_create_member($1, $2, $3, '', '{}', '[]', null) as r`;

module.exports = async ({ c, conn }) => {
  await c.query(`
    insert into auth.users (id, email) values ('${DONO}', 'dono@teste.com'),
      ${USERS.map((u, i) => `('${u}', 'b${i}@teste.com')`).join(",")};
    insert into public.staff (user_id, role, barber_id, display_name) values ('${DONO}', 'dono', null, 'Dono');
  `);

  // Rodada 1: quatro cadastros AO MESMO TEMPO com a equipe vazia → exatamente 2 passam
  const cons = USERS.map(() => conn());
  await Promise.all(cons.map((x) => x.connect()));
  await Promise.all(cons.map(comoServidor));
  const jobs = cons.map((cn, i) =>
    tenta(cn, CRIA, [DONO, USERS[i], `Profissional ${i + 1}`]).then(async (r) => {
      await cn.query(r.erro ? "rollback" : "commit");
      return r;
    }),
  );
  const res = await Promise.all(jobs);
  const ok = res.filter((r) => r.ok).length;
  const limite = res.filter((r) => r.erro === "LIMITE_EQUIPE").length;
  confere(
    ok === 2 && limite === 2,
    `4 cadastros simultâneos: ${ok} passaram e ${limite} receberam LIMITE_EQUIPE`,
  );
  await Promise.all(cons.map((x) => x.end()));

  const { rows } = await c.query(
    "select count(*)::int n from public.staff where role = 'barbeiro' and ended_at is null",
  );
  confere(rows[0].n === 2, "no banco ficaram exatamente 2 colaboradores");
  const { rows: orf } = await c.query(
    "select count(*)::int n from public.barbers b where not exists (select 1 from public.staff s where s.barber_id = b.id)",
  );
  confere(
    orf[0].n === 0,
    "os cadastros recusados não deixaram profissional sem acesso (tudo desfeito)",
  );
};
