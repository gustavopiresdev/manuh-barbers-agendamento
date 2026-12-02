// Fluxo completo da equipe no navegador contra o build de DEMONSTRAÇÃO (VITE_DEMO=1), PC e celular.
// Rodar: BASE_URL=http://localhost:PORTA OUT=pasta-das-capturas node tests/e2e/equipe-demo.e2e.cjs
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL;
const OUT = process.env.OUT;
let fails = 0;
const ok = (c, m) => {
  console.log(c ? "  ✓" : "  ✗", m);
  if (!c) fails++;
};
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
const visible = (loc, ms = 8000) =>
  loc
    .first()
    .waitFor({ timeout: ms })
    .then(
      () => true,
      () => false,
    );

async function login(p, email) {
  await p.goto(BASE + "/admin", { waitUntil: "networkidle" });
  await p.evaluate(() => localStorage.removeItem("manuh-demo-sessao"));
  await p.goto(BASE + "/entrar", { waitUntil: "networkidle" });
  if (!(await visible(p.locator("#l-email"), 10000))) {
    console.log("  (aviso: tela de entrada demorou; recarregando)");
    await p.reload({ waitUntil: "networkidle" });
  }
  await p.fill("#l-email", email);
  await p.fill("#l-pass", "qualquer");
  await p.getByRole("button", { name: "Entrar" }).click();
  await p.waitForURL(/\/admin$/, { timeout: 15000 });
  await p.waitForLoadState("networkidle");
}

(async () => {
  const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));

  // ---------- proprietário ----------
  await login(p, "dono@demo.local");
  ok(
    await visible(p.getByRole("link", { name: "Equipe", exact: true })),
    "dono vê 'Equipe' no menu",
  );
  await p.goto(BASE + "/admin/colaboradores", { waitUntil: "networkidle" });
  ok(
    await visible(p.getByText(/Barbeiros com acesso: 1 de 2/)),
    "tela mostra 1 de 2 colaboradores",
  );
  await shot(p, "pc-1-equipe-inicial");

  await p
    .getByRole("button", { name: /Cadastrar colaborador/ })
    .first()
    .click();
  await p.getByRole("button", { name: "Continuar" }).click();
  ok(
    await visible(p.getByText("Informe o nome (mínimo 2 letras).")),
    "validação em tempo real na etapa 1 (nome)",
  );
  await p.fill("#wz-nome", "Leo Souza");
  await p.fill("#wz-email", "leo-email-invalido");
  await p.getByRole("button", { name: "Continuar" }).click();
  ok(
    await visible(p.getByText(/Informe um e-mail válido/)),
    "validação de e-mail com exemplo de correção",
  );
  await p.fill("#wz-email", "leo@demo.local");
  await p.fill("#wz-bio", "Degradê");
  await p.getByRole("button", { name: "Continuar" }).click();
  // etapa 2: horários próprios com intervalo
  await p.getByLabel("Seguir o horário de funcionamento da barbearia").uncheck();
  await shot(p, "pc-2-cadastro-etapa2");
  await p.getByRole("button", { name: "Continuar" }).click();
  // etapa 3
  ok(await visible(p.getByText("Etapa 3 de 3 · Acesso")), "cadastro guiado em 3 etapas");
  await shot(p, "pc-3-cadastro-etapa3");
  await p.getByRole("button", { name: /Cadastrar e gerar link/ }).click();
  ok(
    await visible(p.getByText(/Demonstração: o cadastro foi criado/)),
    "demonstração não finge envio de convite real",
  );
  await p.getByRole("button", { name: "Concluir" }).click();
  ok(await visible(p.getByText(/Barbeiros com acesso: 2 de 2/)), "depois do cadastro: 2 de 2");
  ok(
    await p
      .getByRole("button", { name: /Cadastrar colaborador/ })
      .first()
      .isDisabled(),
    "limite atingido: botão de cadastro desabilitado",
  );
  ok(
    await visible(p.getByText(/As 2 vagas de barbeiro estão ocupadas/)),
    "mensagem explica como liberar vaga",
  );
  ok(
    await visible(p.getByText("Aguardando primeiro acesso")),
    "novo colaborador aparece como aguardando primeiro acesso",
  );

  // terceiro cadastro por "requisição direta" (o mesmo canal que a tela usa)
  const direct = await p.evaluate(async () => {
    const r = await window.__demoInvoke?.("team-invite", {
      body: {
        acao: "convidar",
        nome: "Bia",
        email: "bia@demo.local",
        modo: "email",
        servicos: [],
        horarios: [],
      },
    });
    return r ? (r.error ? r.error.message : "PASSOU") : "sem-acesso";
  });
  if (direct !== "sem-acesso")
    ok(direct === "LIMITE_EQUIPE", `3º cadastro por chamada direta é recusado (${direct})`);

  // permissões do Lucas: tira "ver os próprios ganhos"
  const lucas = p.locator("section", { hasText: "barbeiro@demo.local" }).first();
  await lucas.getByRole("button", { name: /Permissões/ }).click();
  await p.getByLabel("Ver os próprios ganhos").uncheck();
  await p.getByRole("button", { name: "Salvar permissões" }).click();
  ok(
    await visible(p.getByText("Permissões salvas.")),
    "dono restringe a permissão de ganhos do Lucas",
  );
  // desativa o Leo
  const leo = p.locator("section", { hasText: "leo@demo.local" }).first();
  await leo.getByRole("button", { name: /Desativar acesso/ }).click();
  await p.getByRole("alertdialog").getByRole("button", { name: "Desativar" }).click();
  ok(await visible(p.getByText("Desativado", { exact: true })), "Leo desativado");
  await shot(p, "pc-4-equipe-cheia");
  if (errs.length) console.log("  erros:", errs.slice(0, 4));
  ok(!errs.length, "sem erros de página (dono)");

  // ---------- Leo desativado ----------
  await login(p, "leo@demo.local");
  ok(
    await visible(p.getByText("Acesso desativado")),
    "desativado vê 'Acesso desativado' e nada mais",
  );
  // reativa
  await login(p, "dono@demo.local");
  await p.goto(BASE + "/admin/colaboradores", { waitUntil: "networkidle" });
  await p
    .locator("section", { hasText: "leo@demo.local" })
    .first()
    .getByRole("button", { name: /Reativar/ })
    .click();
  ok(await visible(p.getByText("Acesso reativado.")), "dono reativa o Leo");

  // ---------- Leo: área individual ----------
  await login(p, "leo@demo.local");
  ok(await visible(p.getByRole("link", { name: "Minha área" })), "colaborador vê 'Minha área'");
  ok(
    !(await p.getByRole("link", { name: "Equipe", exact: true }).count()),
    "colaborador não vê 'Equipe'",
  );
  ok(await visible(p.getByText(/Primeiros passos: \d de 6/)), "painel lembra os primeiros passos");
  await p.goto(BASE + "/admin/perfil", { waitUntil: "networkidle" });
  ok(
    await visible(p.getByText(/Primeiros passos · \d de 6/)),
    "Minha área mostra os primeiros passos",
  );
  ok(
    await visible(p.getByText("Nenhum atendimento marcado por enquanto.")),
    "colaborador novo não herda agendamentos de ninguém (IDs não colidem)",
  );
  await p.fill("#pf-bio", "Especialista em degradê e navalhado");
  await p.getByRole("button", { name: "Salvar perfil" }).click();
  ok(await visible(p.getByText("Perfil salvo.")), "perfil salvo");
  await p.reload({ waitUntil: "networkidle" });
  ok(
    (await p.inputValue("#pf-bio")) === "Especialista em degradê e navalhado",
    "perfil continua salvo depois de recarregar",
  );
  // horários: desmarca a segunda-feira
  const seg = p.locator("li", { hasText: "Segunda" }).first();
  await seg.getByRole("checkbox").first().uncheck();
  await p.getByRole("button", { name: "Salvar horários" }).click();
  const conflito = await visible(p.getByRole("button", { name: "Salvar mesmo assim" }), 3000);
  ok(!conflito, "colaborador sem agendamentos salva horários sem aviso de conflito");
  if (conflito) await p.getByRole("button", { name: "Salvar mesmo assim" }).click();
  ok(
    await visible(p.getByText(/Horários salvos/)),
    `horários salvos${conflito ? " (com aviso de conflito confirmado)" : ""}`,
  );
  await p.reload({ waitUntil: "networkidle" });
  ok(
    !(await p
      .locator("li", { hasText: "Segunda" })
      .first()
      .getByRole("checkbox")
      .first()
      .isChecked()),
    "segunda continua como folga depois de recarregar",
  );
  await p.getByRole("button", { name: /Conferi meus serviços/ }).click();
  ok(
    await visible(p.getByText("Obrigado! Serviços conferidos.")),
    "colaborador confere os serviços",
  );
  await shot(p, "pc-5-minha-area");
  // tentar abrir área do proprietário pela URL
  await p.goto(BASE + "/admin/colaboradores", { waitUntil: "networkidle" });
  ok(
    await visible(p.getByText("Área do proprietário")),
    "URL da equipe bloqueada para colaborador",
  );

  // ---------- Lucas sem permissão de ganhos ----------
  await login(p, "barbeiro@demo.local");
  ok(
    !(await p.getByRole("link", { name: "Meus ganhos" }).count()),
    "Lucas sem permissão não vê 'Meus ganhos'",
  );
  await p.goto(BASE + "/admin/ganhos", { waitUntil: "networkidle" });
  ok(
    await visible(p.getByText(/não tem permissão|não liberou/)),
    "URL de ganhos sem permissão mostra recusa",
  );
  await ctx.close();

  // ---------- celular ----------
  const m = await b.newContext({ viewport: { width: 390, height: 844 } });
  const q = await m.newPage();
  await login(q, "barbeiro@demo.local");
  await q.goto(BASE + "/admin/perfil", { waitUntil: "networkidle" });
  await q
    .getByText(/Primeiros passos/)
    .first()
    .waitFor();
  let over = await q.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(over <= 1, `celular: Minha área sem rolagem lateral (${over}px)`);
  await shot(q, "cel-minha-area");
  await login(q, "dono@demo.local");
  await q.goto(BASE + "/admin/colaboradores", { waitUntil: "networkidle" });
  await q.getByText(/Barbeiros com acesso: \d de 2/).waitFor();
  over = await q.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(over <= 1, `celular: Equipe sem rolagem lateral (${over}px)`);
  await shot(q, "cel-equipe");
  await q
    .getByRole("button", { name: /Cadastrar colaborador/ })
    .first()
    .click()
    .catch(() => {});
  await m.close();

  // ---------- senha ----------
  const s = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const sp = await s.newPage();
  await sp.goto(BASE + "/senha", { waitUntil: "networkidle" });
  ok(
    await visible(sp.getByText(/Abra esta página pelo link de convite/)),
    "página de senha sem link explica o que fazer",
  );
  await sp.goto(BASE + "/entrar", { waitUntil: "networkidle" });
  await sp.getByRole("button", { name: "Esqueci minha senha" }).click();
  ok(
    await visible(sp.getByText(/Digite seu e-mail acima/)),
    "'Esqueci minha senha' orienta quando falta o e-mail",
  );
  await sp.fill("#l-email", "qualquer@demo.local");
  await sp.getByRole("button", { name: "Esqueci minha senha" }).click();
  ok(
    await visible(sp.getByText(/Se este e-mail tiver acesso/)),
    "'Esqueci minha senha' não revela se a conta existe",
  );
  await s.close();

  await b.close();
  console.log(fails ? `FALHAS: ${fails}` : "FLUXO OK");
  process.exitCode = fails ? 1 : 0;
})().catch((e) => {
  console.error(
    "ERRO",
    e.message,
    (e.stack || "")
      .split("\n")
      .filter((l) => l.includes("equipe_e2e"))
      .join(" | "),
  );
  process.exit(1);
});
