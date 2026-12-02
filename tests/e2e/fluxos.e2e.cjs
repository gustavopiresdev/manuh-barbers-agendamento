/* Testes de ponta a ponta no navegador (Playwright) contra o app rodando com um Supabase de testes.
   Uso: BASE_URL=http://127.0.0.1:8790 OWNER_EMAIL=... OWNER_PASS=... BARBER_EMAIL=... BARBER_PASS=... node tests/e2e/fluxos.e2e.cjs
   Requer dados de teste (serviços ativos, 2 profissionais, horários) — veja SISTEMA.md. */
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://127.0.0.1:8790";
const EXE = process.env.CHROMIUM_PATH || undefined;
const shots = process.env.SHOTS_DIR || null;
let pass = 0,
  fail = 0;
const ok = (c, m) => {
  if (c) {
    pass++;
    console.log("  ✓", m);
  } else {
    fail++;
    console.log("  ✗", m);
  }
};
const wait = (p, ms = 700) => p.waitForTimeout(ms);

async function login(p, email, pass_) {
  await p.goto(BASE + "/entrar", { waitUntil: "networkidle" });
  await p.fill("#l-email", email);
  await p.fill("#l-pass", pass_);
  await p.getByRole("button", { name: "Entrar" }).click();
  await p.waitForURL(/\/admin$/, { timeout: 15000 });
  await wait(p, 1200);
}
const toast = async (p, re) => {
  try {
    await p.getByText(re).first().waitFor({ timeout: 6000 });
    return true;
  } catch {
    return false;
  }
};

(async () => {
  const b = await chromium.launch(EXE ? { executablePath: EXE } : {});
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));

  console.log("Cliente (celular)");
  const m = await b.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  m.on("pageerror", (e) => errors.push(e.message));
  await m.goto(BASE + "/agendar", { waitUntil: "networkidle" });
  await wait(m, 800);
  await m.getByRole("radio").first().click();
  await m.getByRole("button", { name: /Continuar/ }).click();
  await wait(m, 500);
  await m.getByRole("radio").first().click();
  await m.getByRole("button", { name: /Continuar/ }).click();
  await wait(m, 1500);
  const slots = m.locator("button.slot").filter({ hasText: /^\d\d:\d\d$/ });
  ok((await slots.count()) > 0, "horários disponíveis aparecem");
  await slots.last().click();
  await m.getByRole("button", { name: /Continuar/ }).click();
  await wait(m, 500);
  await m.getByRole("button", { name: /Confirmar reserva/ }).click();
  ok(
    await m.getByText("Informe seu nome.").isVisible(),
    "validação mostra erros sem perder a seleção",
  );
  await m.fill("#f-name", "Cliente Celular");
  await m.fill("#f-phone", "98966665555");
  await m.getByRole("button", { name: /Confirmar reserva/ }).click();
  ok(await toast(m, /Horário garantido/), "reserva concluída com confirmação inequívoca");
  await m.getByRole("link", { name: /Ver, reagendar ou cancelar/ }).click();
  await wait(m, 1500);
  ok(/\/reserva\/[A-Za-z0-9_-]{32}$/.test(m.url()), "link de gestão com token não previsível");
  await m.getByRole("button", { name: /Cancelar reserva/ }).click();
  await wait(m, 300);
  await m.getByRole("button", { name: "Sim, cancelar" }).click();
  ok(await toast(m, /Reserva cancelada/), "cliente cancela pelo link");
  await m.goto(BASE + "/reserva/token-invalido-que-nao-existe-123", { waitUntil: "networkidle" });
  await wait(m, 1500);
  ok(await m.getByText("Reserva não encontrada").isVisible(), "token inválido não revela nada");
  await m.close();

  console.log("Acesso");
  await p.goto(BASE + "/admin", { waitUntil: "networkidle" });
  await wait(p);
  ok(p.url().endsWith("/entrar"), "visitante é enviado ao login ao abrir /admin");
  await p.fill("#l-email", process.env.OWNER_EMAIL);
  await p.fill("#l-pass", "senha-errada");
  await p.getByRole("button", { name: "Entrar" }).click();
  ok(await toast(p, /E-mail ou senha incorretos/), "senha errada mostra erro claro");
  await login(p, process.env.OWNER_EMAIL, process.env.OWNER_PASS);
  ok(
    await p.getByRole("link", { name: "Financeiro" }).first().isVisible(),
    "proprietário vê o Financeiro",
  );

  console.log("Agenda");
  await p.goto(BASE + "/admin/agenda", { waitUntil: "networkidle" });
  await wait(p, 1200);
  const pend = p.locator("button.appt-block.st-pendente").first();
  ok((await pend.count()) > 0, "agendamento pendente aparece na grade");
  await pend.click();
  await wait(p);
  await p.getByRole("button", { name: "Confirmar", exact: true }).click();
  ok(await toast(p, /Agendamento atualizado/), "confirmar agendamento");
  await p.keyboard.press("Escape");
  await wait(p, 900);
  ok(
    (await p.locator("button.appt-block.st-pendente").count()) === 0,
    "grade atualizada sem recarregar",
  );

  // novo agendamento pelo diálogo e conflito no mesmo horário
  const createAt = async (time) => {
    await p.getByRole("button", { name: "Agendar" }).first().click();
    await wait(p);
    await p.selectOption("#na-svc", { label: "Barba" });
    await p.selectOption("#na-bar", { index: 2 });
    await p.fill("#na-time", time);
    await p.fill("#na-name", "Cliente E2E");
    await p.fill("#na-phone", "98977776666");
    await p.getByRole("button", { name: "Criar agendamento" }).click();
  };
  await createAt("18:00");
  ok(await toast(p, /Agendamento criado/), "criar agendamento pela equipe");
  await wait(p, 600);
  await createAt("18:15");
  ok(await toast(p, /acabou de ser ocupado|Conflito/), "conflito no mesmo horário é bloqueado");
  await p.keyboard.press("Escape");
  await wait(p, 600);

  // cancelar e remover
  const conf = p.locator("button.appt-block.st-confirmado").last();
  await conf.click();
  await wait(p);
  await p.getByRole("button", { name: "Cancelar", exact: true }).click();
  await wait(p, 400);
  await p.getByPlaceholder("Motivo (opcional)").fill("teste e2e");
  await p.getByRole("button", { name: "Cancelar agendamento" }).click();
  ok(await toast(p, /Agendamento atualizado/), "cancelar com confirmação");
  await wait(p, 900);
  await p.getByRole("button", { name: "Remover" }).click();
  await wait(p, 300);
  await p.getByRole("alertdialog").getByRole("button", { name: "Remover" }).click();
  ok(await toast(p, /removido/), "remover agendamento cancelado");
  await wait(p, 600);

  // bloqueio
  await p.getByRole("button", { name: "Bloquear" }).first().click();
  await wait(p);
  await p.selectOption("#bl-kind", "intervalo");
  await p.fill("#bl-t1", "12:30");
  await p.fill("#bl-t2", "12:45");
  await p.getByRole("dialog").getByRole("button", { name: "Bloquear" }).click();
  ok(await toast(p, /Bloqueio criado/), "criar bloqueio de horário");
  if (shots) await p.screenshot({ path: shots + "/e2e-agenda.png" });

  console.log("Financeiro");
  await p.goto(BASE + "/admin/financeiro", { waitUntil: "networkidle" });
  await wait(p, 1500);
  const before = await p.locator(".panel").filter({ hasText: "Recebido" }).first().innerText();
  const receber = p.getByRole("button", { name: "Receber" }).first();
  if (await receber.count()) {
    await receber.click();
    await wait(p);
    await p.getByRole("button", { name: "Registrar" }).click();
    ok(await toast(p, /Pagamento registrado/), "registrar pagamento de atendimento concluído");
    await wait(p, 1500);
    const after = await p.locator(".panel").filter({ hasText: "Recebido" }).first().innerText();
    ok(
      before !== after,
      `total recebido atualiza (${before.replace(/\s+/g, " ")} → ${after.replace(/\s+/g, " ")})`,
    );
  } else ok(false, "havia pendência para receber");
  await p.getByRole("radio", { name: "Pagamentos" }).click();
  await wait(p);
  await p.getByRole("button", { name: "Estornar" }).first().click();
  await wait(p, 300);
  ok(
    await p.getByRole("alertdialog").getByRole("button", { name: "Estornar" }).isDisabled(),
    "estorno exige motivo (botão desativado sem motivo)",
  );
  await p.getByPlaceholder("Motivo (obrigatório)").fill("lançado em duplicidade");
  await p.getByRole("alertdialog").getByRole("button", { name: "Estornar" }).click();
  ok(await toast(p, /Estorno registrado/), "estorno com motivo");

  console.log("Persistência");
  await p.reload({ waitUntil: "networkidle" });
  await wait(p, 1500);
  await p.getByRole("radio", { name: "Pagamentos" }).click();
  await wait(p);
  ok(
    (await p.getByText(/estornado: lançado em duplicidade/).count()) > 0,
    "estorno continua após recarregar",
  );

  console.log("Barbeiro");
  await p.getByRole("button", { name: "Sair" }).first().click();
  await wait(p, 1500);
  await login(p, process.env.BARBER_EMAIL, process.env.BARBER_PASS);
  ok(
    (await p.getByRole("link", { name: "Financeiro" }).count()) === 0,
    "barbeiro não vê Financeiro no menu",
  );
  await p.goto(BASE + "/admin/financeiro", { waitUntil: "networkidle" });
  await wait(p, 1200);
  ok(
    (await p.getByText("Acesso do proprietário").count()) > 0,
    "barbeiro bloqueado ao abrir Financeiro pela URL",
  );
  await p.goto(BASE + "/admin/agenda", { waitUntil: "networkidle" });
  await wait(p, 1500);
  const cols = await p.locator(".panel .grid > div.border-b.border-l").count();
  ok(cols === 1, `barbeiro vê só a própria coluna na agenda (${cols})`);

  console.log("Erros de página:", errors.length ? errors : "nenhum");
  ok(errors.length === 0, "sem erros de JavaScript");
  await b.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
