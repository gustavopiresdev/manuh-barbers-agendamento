import { describe, expect, it } from "vitest";
import { lerLinkConvite } from "../../src/lib/sys/convite";
import { linkParaCompartilhar } from "../../supabase/functions/team-invite/core";

const projeto = "https://abc.supabase.co";
const verify =
  "https://abc.supabase.co/auth/v1/verify?token=T1&type=invite&redirect_to=https%3A%2F%2Fmanuh.test%2Fsenha";
const h = (x: string, p: string | undefined = projeto) =>
  lerLinkConvite("#u=" + encodeURIComponent(x), p);

describe("página /convite", () => {
  it("lê o link que o servidor gerou (ida e volta)", () => {
    const compartilhado = linkParaCompartilhar("https://manuh.test", verify);
    expect(lerLinkConvite(new URL(compartilhado).hash, projeto)).toBe(new URL(verify).toString());
  });

  it("aceita só o endereço de verificação do próprio projeto, em https", () => {
    expect(h(verify)).not.toBeNull();
  });

  it("recusa hash vazio, lixo e endereços de outros domínios ou caminhos", () => {
    expect(lerLinkConvite("", projeto)).toBeNull();
    expect(lerLinkConvite("#u=%E0%A4%A", projeto)).toBeNull();
    expect(h("https://evil.test/auth/v1/verify?token=x")).toBeNull();
    expect(h("https://abc.supabase.co.evil.test/auth/v1/verify?token=x")).toBeNull();
    expect(h("http://abc.supabase.co/auth/v1/verify?token=x")).toBeNull();
    expect(h("https://abc.supabase.co/outro?token=x")).toBeNull();
    expect(h("javascript:alert(1)")).toBeNull();
    expect(lerLinkConvite("#u=" + encodeURIComponent(verify), undefined)).toBeNull();
  });
});
