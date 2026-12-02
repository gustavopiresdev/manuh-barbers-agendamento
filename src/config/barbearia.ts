// Edite aqui todas as informações da barbearia.
// Campos vazios ("") ficam ocultos ou exibem um aviso "a definir".
export const barbearia = {
  nome: "Manuhbarbers",
  // WhatsApp OFICIAL da barbearia — única fonte do número em todo o site e no painel.
  // Apenas números, com DDI e DDD (formato dos links wa.me).
  whatsapp: "559885498879",
  // Como o número aparece escrito para o visitante.
  whatsappExibicao: "+55 98 8549-8879",
  mensagemWhatsapp: "Olá! Gostaria de agendar um horário.",
  // Link externo de agendamento (opcional). Tem prioridade sobre o WhatsApp.
  linkAgendamento: "",
  // Endereço completo (rua, número, bairro, cidade-UF). Aparece no site com o botão "Como chegar".
  endereco: "",
  cidade: "Barreirinhas",
  uf: "MA",
  // Endereço público do site, sem barra no final (ex.: https://manuhbarbers.netlify.app).
  // Necessário para a foto de prévia aparecer quando o link é enviado no WhatsApp/Instagram.
  siteUrl: "",
  instagram: "",
  horarios: [
    { dia: "Segunda a Sexta", hora: "" },
    { dia: "Sábado", hora: "" },
    { dia: "Domingo", hora: "" },
  ],
  servicos: [
    {
      nome: "Corte Masculino",
      descricao: "Forma, textura e proporção. Um corte que valoriza o seu jeito de ser.",
      preco: "",
    },
    {
      nome: "Degradê",
      descricao: "Da pele ao volume, uma transição suave que dá definição ao visual.",
      preco: "",
    },
    {
      nome: "Barba",
      descricao: "Contornos que valorizam o rosto e dão expressão à sua barba.",
      preco: "",
    },
    {
      nome: "Cabelo + Barba",
      descricao: "Duas partes do mesmo estilo. Cabelo e barba em harmonia, do corte ao contorno.",
      preco: "",
    },
    {
      nome: "Acabamento",
      descricao: "Nuca, linhas e contornos. O toque final que faz o corte ganhar outra presença.",
      preco: "",
    },
  ],
};

/** Destino de todos os botões "Agendar".
 *  Um link externo (se configurado) tem prioridade; senão abre o fluxo de agendamento do próprio site (/agendar).
 *  Antes, sem WhatsApp configurado, o destino era "#agendar" e o clique só rolava a página — parecia não abrir nada. */
export function linkAgendar() {
  if (barbearia.linkAgendamento) return barbearia.linkAgendamento;
  return "/agendar";
}

// Links e mensagens de WhatsApp: src/lib/whatsapp.ts (usa o número acima).
