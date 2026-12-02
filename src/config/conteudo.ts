/* Conteúdo editorial do site. Tudo aqui é opcional: o que estiver vazio NÃO aparece no site.
   Só coloque informação real (história, avaliações copiadas do Google, foto do Emanuel). */
import { isDemo } from "@/lib/sys/supabase";
import { conteudoDemo } from "./conteudo-demo";

export interface Avaliacao {
  autor: string;
  nota: number; // 1 a 5
  texto: string;
  quando?: string; // ex.: "há 2 semanas"
}
export interface Conteudo {
  sobre: {
    nome: string;
    titulo: string;
    paragrafos: string[];
    foto: string | null; // importe a foto em src/assets e coloque aqui
    destaques: { valor: string; rotulo: string }[];
  } | null;
  avaliacoes: Avaliacao[];
  /** Link do perfil no Google (Google Meu Negócio). Mostra "Ver no Google" e "Avaliar no Google". */
  googlePerfil: string;
  /** Link direto para escrever avaliação (opcional; no Google: Perfil > Pedir avaliações). */
  googleAvaliar: string;
  /** Medição de visitas sem cookies (Plausible). Ex.: "manuhbarbers.com.br". Vazio = desligado. */
  plausibleDominio: string;
}

const conteudoReal: Conteudo = {
  sobre: null,
  avaliacoes: [],
  googlePerfil: "",
  googleAvaliar: "",
  plausibleDominio: "",
};

export const conteudo: Conteudo = isDemo ? conteudoDemo : conteudoReal;
