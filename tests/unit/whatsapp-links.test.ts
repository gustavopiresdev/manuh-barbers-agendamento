import { describe, expect, it } from "vitest";
import { barbearia, linkAgendar } from "@/config/barbearia";
import {
  WHATSAPP_OFICIAL,
  msgParaCliente,
  msgPedido,
  msgSobreReserva,
  waBarbearia,
  waCliente,
  waUrl,
} from "@/lib/whatsapp";

const texto = (url: string) => new URL(url).searchParams.get("text") ?? "";

describe("WhatsApp oficial", () => {
  it("número único e no formato dos links", () => {
    expect(barbearia.whatsapp).toBe("559885498879");
    expect(WHATSAPP_OFICIAL).toBe("559885498879");
    expect(waBarbearia(null)).toBe("https://wa.me/559885498879");
    expect(waBarbearia("")).toBe("https://wa.me/559885498879");
  });
  it("agendar abre o fluxo do site, não o WhatsApp", () => {
    expect(linkAgendar()).toBe("/agendar");
  });
  it("codifica acentos, espaços, quebras de linha e símbolos", () => {
    const msg = "Olá! Degradê às 15:30 & barba + sobrancelha? 100% 😊\nLinha 2";
    const url = waBarbearia(msg);
    expect(url.startsWith("https://wa.me/559885498879?text=")).toBe(true);
    expect(url.split("?text=")[1]).not.toMatch(/[ \n&+#?]/);
    expect(texto(url)).toBe(msg);
    expect(url).toContain("%C3%A1"); // á
    expect(url).toContain("%0A"); // quebra de linha
    expect(url).toContain("%26"); // &
  });
  it("número inválido não gera link", () => {
    expect(waUrl("123", "oi")).toBe("");
    expect(waCliente(null, "oi")).toBe("");
    expect(waCliente("(98) 99999-0000", "oi")).toBe("https://wa.me/5598999990000?text=oi");
  });
});

describe("mensagens com dados reais e campos ausentes omitidos", () => {
  it("pedido sem dados opcionais não deixa campos vazios", () => {
    const m = msgPedido({});
    expect(m).toBe(
      "Olá! Gostaria de agendar um horário na Manuhbarbers.\nPode me confirmar se há disponibilidade?",
    );
    expect(m).not.toMatch(/: *(\n|$)/);
  });
  it("pedido completo; hora específica tem prioridade sobre o período", () => {
    const m = msgPedido({
      servico: "Degradê",
      data: "terça-feira, 13 de outubro",
      hora: "15:30",
      periodo: "Tarde",
      nome: " João Ávila ",
      observacao: "",
    });
    expect(m).toContain("Serviço: Degradê");
    expect(m).toContain("Horário de preferência: 15:30");
    expect(m).not.toContain("Período");
    expect(m).toContain("Nome: João Ávila");
    expect(m).not.toContain("Observação");
  });
  it("reserva pendente nunca é descrita como confirmada", () => {
    const m = msgSobreReserva({ servico: "Barba", situacao: "pendente" });
    expect(m).toContain("aguardando confirmação");
    expect(m).not.toMatch(/está confirmad/);
    expect(m).not.toContain("Profissional");
  });
  it("mensagem ao cliente segue a situação real", () => {
    const base = {
      nome: "Maria José",
      servico: "Corte",
      barbeiro: "Léo",
      data: "13/10",
      hora: "10:00",
    };
    expect(msgParaCliente({ ...base, situacao: "confirmado" })).toBe(
      "Olá, Maria! Seu horário na Manuhbarbers está confirmado (Corte com Léo 13/10 às 10:00).",
    );
    expect(msgParaCliente({ ...base, situacao: "pendente" })).toContain("Recebemos seu pedido");
    expect(msgParaCliente({ ...base, situacao: "pendente" })).not.toContain("confirmado");
    expect(msgParaCliente({ ...base, situacao: "cancelado" })).toContain("foi cancelado");
    expect(msgParaCliente({ situacao: "confirmado" })).toBe(
      "Olá! Seu horário na Manuhbarbers está confirmado.",
    );
  });
});
