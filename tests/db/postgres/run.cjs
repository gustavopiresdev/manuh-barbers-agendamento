#!/usr/bin/env node
/* Testes do banco num Postgres LOCAL e DESCARTÁVEL (sem Supabase, sem internet).
 *
 * Cria o banco "manuh_teste" do zero, aplica um esboço mínimo do Supabase
 * (auth.users, auth.uid(), papéis anon/authenticated/service_role) e as
 * migrações de supabase/migrations em ordem, e depois roda os arquivos .sql
 * de teste. RLS e funções são as reais: nada é simulado no app.
 *
 * Uso:
 *   node tests/db/postgres/run.cjs tests/db/p0_isolamento.sql tests/db/crescimento.sql tests/db/p0_concorrencia.cjs
 *   node tests/db/postgres/run.cjs --semente-antes 20261016 tests/db/p0_dados_antigos.sql tests/db/p0_atualizacao.sql
 *     (aplica as migrações ANTERIORES a 20261016, roda a semente com o esquema antigo,
 *      aplica o restante e roda os testes: simula atualizar um banco que já tem dados)
 *
 * Conexão: PGHOST (padrão /tmp), PGPORT (padrão 54329), PGUSER (padrão postgres), PGPASSWORD.
 * Só aceita servidor local. Precisa do pacote "pg" (npm i --no-save pg).
 */
const fs = require("fs");
const path = require("path");
let Client;
try {
  ({ Client } = require("pg"));
} catch {
  console.error('Pacote "pg" não encontrado. Rode: npm i --no-save pg');
  process.exit(2);
}

const ROOT = path.resolve(__dirname, "../../..");
const MIG = path.join(ROOT, "supabase/migrations");
const DB = "manuh_teste";
const host = process.env.PGHOST || "/tmp";
const port = Number(process.env.PGPORT || 54329);
const user = process.env.PGUSER || "postgres";
const password = process.env.PGPASSWORD;

if (!(host.startsWith("/") || ["localhost", "127.0.0.1", "::1"].includes(host))) {
  console.error(`Recusado: "${host}" não é local. Estes testes apagam e recriam o banco "${DB}".`);
  process.exit(2);
}

const args = process.argv.slice(2);
let corte = null;
let semente = null;
if (args[0] === "--semente-antes") {
  corte = args[1];
  semente = args[2];
  args.splice(0, 3);
}
const testes = args;

const conn = (database) => new Client({ host, port, user, password, database });

async function runFile(c, file) {
  const r = await c.query(fs.readFileSync(file, "utf8"));
  const rs = Array.isArray(r) ? r : [r];
  const last = [...rs].reverse().find((x) => x.rows && x.rows.length);
  if (last) for (const row of last.rows) console.log("   ", Object.values(row).join(" | "));
}

async function prepare() {
  const admin = conn("postgres");
  await admin.connect();
  await admin.query(`drop database if exists ${DB} with (force)`);
  await admin.query(
    "do $$ begin if not exists (select from pg_roles where rolname='anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$",
  );
  await admin.query(`create database ${DB}`);
  await admin.end();
  const c = conn(DB);
  await c.connect();
  const stub = fs
    .readFileSync(path.join(__dirname, "supabase-stub.sql"), "utf8")
    .replace(/create role[^\n]*\n/, "");
  await c.query(stub);
  const migs = fs
    .readdirSync(MIG)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const antes = corte ? migs.filter((f) => f < corte) : migs;
  const depois = corte ? migs.filter((f) => f >= corte) : [];
  for (const f of antes) {
    await c.query(fs.readFileSync(path.join(MIG, f), "utf8"));
    console.log("  migração ok ", f);
  }
  if (semente) {
    await runFile(c, path.resolve(semente));
    console.log("  semente ok  ", semente, "(esquema anterior)");
    for (const f of depois) {
      await c.query(fs.readFileSync(path.join(MIG, f), "utf8"));
      console.log("  migração ok ", f, "(sobre dados existentes)");
    }
  }
  return c;
}

(async () => {
  let falhas = 0;
  for (const t of testes) {
    console.log(`\nTESTE ${t} (banco novo)`);
    let c;
    try {
      c = await prepare();
      if (t.endsWith(".cjs")) {
        // teste em JavaScript: recebe a conexão pronta e uma fábrica de conexões extras (concorrência)
        await require(path.resolve(t))({ c, conn: () => conn(DB) });
      } else {
        await runFile(c, path.resolve(t));
      }
      console.log("PASSOU", t);
    } catch (e) {
      falhas++;
      console.log("FALHOU", t, "->", e.message, e.where ? `\n  ${e.where}` : "");
    } finally {
      if (c) await c.end().catch(() => {});
    }
  }
  if (falhas) {
    console.log(`\n${falhas} ARQUIVO(S) COM FALHA`);
    process.exitCode = 1;
  } else console.log("\nTODOS OS TESTES PASSARAM");
})();
