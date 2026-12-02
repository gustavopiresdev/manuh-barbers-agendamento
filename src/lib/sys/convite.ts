/* Lê o link de convite que veio no fragmento (#u=...) da página /convite.
   Só aceita o endereço de verificação do próprio projeto Supabase, em https. Qualquer outra coisa é recusada. */
export function lerLinkConvite(hash: string, projeto: string | undefined): string | null {
  if (!projeto) return null;
  const m = /^#u=(.+)$/.exec(hash);
  const codificado = m?.[1];
  if (!codificado) return null;
  let host: string;
  let url: URL;
  try {
    host = new URL(projeto).host;
    url = new URL(decodeURIComponent(codificado));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.host !== host || url.pathname !== "/auth/v1/verify")
    return null;
  return url.toString();
}
