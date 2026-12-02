import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Número de versão do build: o site confere public/versao.json e recarrega quando há versão nova.
// Gerado uma vez por processo: o Vite carrega esta configuração mais de uma vez.
process.env["BUILD_ID"] ??= Date.now().toString(36);
const BUILD_ID = process.env["BUILD_ID"];
writeFileSync(
  fileURLToPath(new URL("./public/versao.json", import.meta.url)),
  JSON.stringify({ id: BUILD_ID }),
);

// Build estático (prerender) para hospedar na Netlify.
export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
    prerender: { enabled: true, crawlLinks: true },
    // Shell do app (rotas dinâmicas como /reserva/<token>). A máscara não pode ser "/",
    // senão a página inicial deixa de ser pré-gerada com conteúdo (só o shell vazio era publicado).
    spa: { enabled: true, maskPath: "/agendar" },
  },
  vite: {
    define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  },
});
