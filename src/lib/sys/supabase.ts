import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createDemoClient } from "./demo/client";

/* Conexão com o Supabase. As chaves vêm do ambiente de build (Netlify > Site settings > Environment):
   VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY. A chave "anon" é pública por definição;
   a segurança está nas regras do banco (RLS e funções). Nunca use a service_role aqui. */
declare global {
  interface Window {
    __MANUH__?: { supabaseUrl?: string; supabaseAnonKey?: string };
  }
}
/* Duas formas de configurar:
   1) variáveis de build (deploy pelo Git na Netlify);
   2) arquivo public/config.js editável (deploy arrastando a pasta no Netlify Drop). */
const runtime = typeof window !== "undefined" ? window.__MANUH__ : undefined;
const url =
  (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) || runtime?.supabaseUrl || undefined;
const key =
  (import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined) ||
  runtime?.supabaseAnonKey ||
  undefined;

/** Modo demonstração (build com VITE_DEMO=1): banco simulado no navegador, com dados de exemplo. */
export const isDemo = import.meta.env.VITE_DEMO === "1";
/** URL do projeto já resolvida (variável de build ou config.js). Usada para validar links de convite. */
export const supabaseUrl: string | undefined = url;
export const isConfigured = isDemo || Boolean(url && key);

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient {
  if (!isConfigured) throw new Error("SISTEMA_NAO_CONFIGURADO");
  if (import.meta.env.VITE_DEMO === "1") {
    client ??= createDemoClient() as unknown as SupabaseClient;
    return client;
  }
  if (!client) {
    client = createClient(url!, key!, {
      auth: {
        persistSession: typeof window !== "undefined",
        autoRefreshToken: true,
        storageKey: "manuh-auth",
      },
    });
  }
  return client;
}
