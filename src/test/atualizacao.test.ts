import { describe, expect, it } from "vitest";
import { precisaAtualizar, usuarioDigitando } from "@/lib/sys/atualizacao";

describe("precisaAtualizar", () => {
  it("pede atualização quando a versão publicada é outra", () => {
    expect(precisaAtualizar({ id: "novo" }, "antigo")).toBe(true);
  });
  it("não pede quando é a mesma versão", () => {
    expect(precisaAtualizar({ id: "igual" }, "igual")).toBe(false);
  });
  it("ignora respostas inválidas (sem rede, HTML de erro, JSON estranho)", () => {
    expect(precisaAtualizar(null, "x")).toBe(false);
    expect(precisaAtualizar("<html>", "x")).toBe(false);
    expect(precisaAtualizar({}, "x")).toBe(false);
    expect(precisaAtualizar({ id: 123 }, "x")).toBe(false);
    expect(precisaAtualizar({ id: "" }, "x")).toBe(false);
  });
  it("não recarrega em desenvolvimento", () => {
    expect(precisaAtualizar({ id: "novo" }, "dev")).toBe(false);
  });
});

describe("usuarioDigitando", () => {
  it("é falso quando nenhum campo está em foco", () => {
    document.body.innerHTML = "<button>x</button>";
    (document.querySelector("button") as HTMLButtonElement).focus();
    expect(usuarioDigitando()).toBe(false);
  });
  it("é verdadeiro quando um campo de texto está em foco", () => {
    document.body.innerHTML = '<input id="c" />';
    (document.getElementById("c") as HTMLInputElement).focus();
    expect(usuarioDigitando()).toBe(true);
  });
});
