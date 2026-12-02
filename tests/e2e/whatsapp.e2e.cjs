/* Auditoria de WhatsApp no navegador (Playwright).
   Uso: SEM_BANCO_URL=http://127.0.0.1:8080 COM_BANCO_URL=http://127.0.0.1:8797 OWNER_EMAIL=... OWNER_PASS=... node tests/e2e/whatsapp.e2e.cjs
   - SEM_BANCO_URL: app sem Supabase configurado.  COM_BANCO_URL: app com um Supabase de testes (com dados de exemplo).
   O wa.me não é acessado: a navegação é interceptada para registrar o endereço exato que seria aberto. */
const { chromium } = require("playwright");
const OFICIAL = "559885498879";
const EXE = process.env.CHROMIUM_PATH || undefined;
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
const txt = (u) => new URL(u).searchParams.get("text") || "";
const num = (u) => new URL(u).pathname.replace("/", "");

async function newCtx(b, w = 390) {
  const ctx = await b.newContext({ viewport: { width: w, height: 844 } });
  const opened = [];
  await ctx.route("https://wa.me/**", (r) => {
    opened.push(r.request().url());
    r.fulfill({ status: 200, contentType: "text/html", body: "wa" });
  });
  return { ctx, opened };
}
const waLinks = (p) =>
  p.$$eval('a[href*="wa.me"]', (as) =>
    as.map((a) => ({
      href: a.href,
      kind: a.dataset.wa || "",
      text: a.textContent.trim().replace(/\s+/g, " "),
    })),
  );
async function clickOpens(ctx, opened, locator) {
  const n = opened.length;
  const [pg] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 8000 }).catch(() => null),
    locator.click(),
  ]);
  if (pg) await pg.waitForLoadState().catch(() => {});
  await new Promise((r) => setTimeout(r, 400));
  return opened.length > n ? opened[opened.length - 1] : null;
}

(async () => {
  const b = await chromium.launch(EXE ? { executablePath: EXE } : {});
  const SEM = process.env.SEM_BANCO_URL,
    COM = process.env.COM_BANCO_URL;

  if (SEM) {
    console.log("Sem Supabase");
    const { ctx, opened } = await newCtx(b);
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(SEM + "/", { waitUntil: "networkidle" });
    await p.waitForTimeout(1200);
    const links = await waLinks(p);
    ok(
      links.length >= 2 && links.every((l) => num(l.href) === OFICIAL),
      `página inicial: ${links.length} links de WhatsApp, todos para ${OFICIAL}`,
    );
    ok((await p.getByText("+55 98 8549-8879").count()) > 0, "número oficial visível no contato");
    const duvida = p.getByRole("link", { name: /Tirar dúvidas no WhatsApp/ });
    await duvida.scrollIntoViewIfNeeded();
    const u1 = await clickOpens(ctx, opened, duvida);
    ok(
      u1 &&
        num(u1) === OFICIAL &&
        txt(u1) === "Olá! Tenho uma dúvida sobre os serviços da Manuhbarbers.",
      "botão de dúvidas abre a conversa oficial com mensagem",
    );
    const u2 = await clickOpens(ctx, opened, p.locator("#agendar a[data-wa]"));
    ok(u2 && num(u2) === OFICIAL, "link do contato abre a conversa oficial");

    // fluxo de pedido de horário
    await p.goto(SEM + "/agendar", { waitUntil: "networkidle" });
    await p.waitForTimeout(800);
    await p.getByRole("radio", { name: /Degradê/ }).click();
    await p.getByRole("button", { name: /Continuar/ }).click();
    await p.waitForTimeout(300);
    await p.locator("button.slot").nth(1).click();
    await p.getByRole("button", { name: "Tarde" }).click();
    await p.getByRole("button", { name: /Continuar/ }).click();
    await p.waitForTimeout(300);
    await p.fill("#r-name", "João Ávila");
    await p.fill("#r-note", "Corte & barba — 100% navalha?");
    const u3 = await clickOpens(
      ctx,
      opened,
      p.getByRole("button", { name: /Enviar pelo WhatsApp/ }),
    );
    const t3 = u3 ? txt(u3) : "";
    ok(u3 && num(u3) === OFICIAL, "pedido de horário abre a conversa oficial");
    ok(
      /Serviço: Degradê/.test(t3) &&
        /Data de preferência: /.test(t3) &&
        /Período de preferência: Tarde/.test(t3) &&
        /Nome: João Ávila/.test(t3) &&
        /Observação: Corte & barba — 100% navalha\?/.test(t3),
      "mensagem com serviço, data, período, nome e observação (acentos e símbolos preservados)",
    );
    ok(
      !/Horário de preferência/.test(t3),
      "campo ausente (hora específica) não aparece na mensagem",
    );
    ok(
      (await p
        .getByRole("status")
        .getByText(/só fica reservado depois que ela\s+responder/)
        .count()) > 0 && !/confirmad/i.test(await p.getByRole("status").innerText()),
      "após abrir: avisa que ainda não é reserva (sem dizer 'confirmado')",
    );

    await p.goto(SEM + "/reserva/qualquer-token", { waitUntil: "networkidle" });
    await p.waitForTimeout(800);
    const l4 = await waLinks(p);
    ok(
      l4.length === 1 && num(l4[0].href) === OFICIAL,
      "sem banco, a página da reserva oferece o WhatsApp oficial como alternativa",
    );
    ok(errs.length === 0, "sem erros de JavaScript");
    await ctx.close();
  }

  if (COM) {
    console.log("Com Supabase (teste)");
    const { ctx, opened } = await newCtx(b);
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message));
    await p.goto(COM + "/agendar", { waitUntil: "networkidle" });
    await p.waitForTimeout(800);
    await p.getByRole("radio").first().click();
    await p.getByRole("button", { name: /Continuar/ }).click();
    await p.waitForTimeout(300);
    await p.getByRole("radio").nth(1).click();
    await p.getByRole("button", { name: /Continuar/ }).click();
    await p.waitForTimeout(1500);
    await p
      .locator("button.slot")
      .filter({ hasText: /^\d\d:\d\d$/ })
      .nth(2)
      .click();
    await p.getByRole("button", { name: /Continuar/ }).click();
    await p.waitForTimeout(300);
    await p.fill("#f-name", "Cliente Wpp");
    await p.fill("#f-phone", "98944443333");
    await p.getByRole("button", { name: /Confirmar reserva/ }).click();
    await p.getByText(/Horário garantido|Pedido recebido/).waitFor({ timeout: 8000 });
    const u5 = await clickOpens(
      ctx,
      opened,
      p.getByRole("link", { name: /Falar com a barbearia no WhatsApp/ }),
    );
    const t5 = u5 ? txt(u5) : "";
    ok(u5 && num(u5) === OFICIAL, "tela de reserva concluída abre a conversa oficial");
    ok(
      /Serviço: /.test(t5) &&
        /Profissional: /.test(t5) &&
        /Data: /.test(t5) &&
        /Horário: \d\d:\d\d/.test(t5) &&
        /Situação no site: /.test(t5),
      "mensagem com serviço, profissional, data, horário e situação real",
    );
    await p.getByRole("link", { name: /Ver, reagendar ou cancelar/ }).click();
    await p.waitForTimeout(1500);
    const u6 = await clickOpens(
      ctx,
      opened,
      p.getByRole("link", { name: /Falar com a barbearia/ }),
    );
    ok(
      u6 && num(u6) === OFICIAL && /Nome: Cliente/.test(txt(u6)),
      "página da reserva abre a conversa oficial com os dados da reserva",
    );
    await p.goto(COM + "/reserva/token-invalido-000000000000000", { waitUntil: "networkidle" });
    await p.waitForTimeout(1200);
    const l7 = await waLinks(p);
    ok(
      l7.length === 1 && num(l7[0].href) === OFICIAL,
      "reserva não encontrada oferece WhatsApp oficial",
    );

    // painel
    await p.goto(COM + "/entrar", { waitUntil: "networkidle" });
    await p.fill("#l-email", process.env.OWNER_EMAIL);
    await p.fill("#l-pass", process.env.OWNER_PASS);
    await p.getByRole("button", { name: "Entrar" }).click();
    await p.waitForURL(/admin$/);
    await p.waitForTimeout(1200);
    await p.goto(COM + "/admin/agenda", { waitUntil: "networkidle" });
    await p.waitForTimeout(1500);
    await p.locator("button.appt-block").filter({ hasText: "Cliente Wpp" }).first().click();
    await p.waitForTimeout(600);
    const cl = await waLinks(p);
    const cli = cl.find((l) => l.kind === "cliente");
    ok(
      cli && num(cli.href) === "5598944443333",
      "painel: botão do cliente abre o WhatsApp do CLIENTE (não o da barbearia)",
    );
    ok(
      cli &&
        /está confirmado|Recebemos seu pedido/.test(txt(cli.href)) &&
        /Cliente!/.test(txt(cli.href)),
      "painel: mensagem ao cliente segue a situação real do agendamento",
    );
    await p.keyboard.press("Escape");
    await p.goto(COM + "/admin/configuracoes", { waitUntil: "networkidle" });
    await p.waitForTimeout(1200);
    ok(
      (await p.locator("#st-wa").inputValue()) === "+55 98 8549-8879" &&
        (await p.locator("#st-wa").getAttribute("readonly")) !== null,
      "configurações: número oficial exibido e não editável (sem divergência)",
    );
    ok(errs.length === 0, "sem erros de JavaScript");
    await ctx.close();
  }
  await b.close();
  console.log(`\n${pass} passaram, ${fail} falharam`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
