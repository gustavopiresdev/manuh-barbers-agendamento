/* MODO DEMONSTRAÇÃO — textos e avaliações de EXEMPLO, só para mostrar como o site fica.
   Não são depoimentos reais. Usado apenas no build de demonstração (VITE_DEMO=1). */
import type { Conteudo } from "./conteudo";

export const conteudoDemo: Conteudo = {
  sobre: {
    nome: "Emanuel",
    titulo: "Fundador e barbeiro",
    paragrafos: [
      "Texto de exemplo: aqui entra a história real do Emanuel — onde começou, o que aprendeu e por que abriu a Manuhbarbers.",
      "Um parágrafo curto sobre o jeito de trabalhar: ouvir o cliente antes da máquina, cuidar do acabamento e fazer cada um sair se reconhecendo no espelho.",
    ],
    foto: null,
    destaques: [
      { valor: "+00", rotulo: "anos de profissão" },
      { valor: "+000", rotulo: "clientes atendidos" },
      { valor: "0,0", rotulo: "nota no Google" },
    ],
  },
  avaliacoes: [
    {
      autor: "Cliente de exemplo",
      nota: 5,
      texto:
        "Avaliação de exemplo. No site oficial entram as avaliações reais copiadas do perfil no Google.",
      quando: "há 1 semana",
    },
    {
      autor: "Outro cliente",
      nota: 5,
      texto:
        "Exemplo: atendimento no horário, degradê perfeito e o agendamento pelo site foi muito rápido.",
      quando: "há 3 semanas",
    },
    {
      autor: "Mais um cliente",
      nota: 5,
      texto: "Exemplo: ambiente tranquilo e acabamento caprichado. Já marquei o próximo.",
      quando: "há 1 mês",
    },
  ],
  googlePerfil: "https://www.google.com/maps/search/?api=1&query=Manuhbarbers%20Barreirinhas",
  googleAvaliar: "",
  plausibleDominio: "",
};
