/* Tradução dos códigos de erro do banco para mensagens claras. Nada técnico chega ao usuário. */
const MSG: Record<string, string> = {
  HORARIO_INDISPONIVEL: "Esse horário acabou de ser ocupado. Escolha outro, por favor.",
  ANTECEDENCIA_MINIMA:
    "Esse horário está próximo demais. Escolha um horário com mais antecedência.",
  FORA_DA_JANELA: "Essa data ainda não está aberta para reservas.",
  FORA_DO_EXPEDIENTE: "Fora do horário de atendimento.",
  HORARIO_BLOQUEADO: "Esse horário está bloqueado na agenda.",
  SERVICO_INDISPONIVEL: "Esse serviço não está disponível no momento.",
  BARBEIRO_INDISPONIVEL: "Esse profissional não está disponível.",
  BARBEIRO_NAO_FAZ_SERVICO: "Esse profissional não realiza o serviço escolhido.",
  NOME_INVALIDO: "Informe o nome (mínimo 2 letras).",
  TELEFONE_INVALIDO: "Informe um telefone com DDD, por exemplo (98) 99999-0000.",
  EMAIL_INVALIDO: "E-mail inválido.",
  MUITAS_TENTATIVAS: "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.",
  LIMITE_RESERVAS:
    "Já existem reservas ativas para este telefone. Consulte ou cancele uma delas antes.",
  AGENDA_FECHADA: "O agendamento online está pausado no momento.",
  RESERVA_NAO_ENCONTRADA: "Reserva não encontrada. Confira o link recebido.",
  NAO_PODE_ALTERAR: "Esta reserva não pode mais ser alterada.",
  PRAZO_ENCERRADO: "O prazo para alterar online terminou. Fale com a barbearia.",
  SEM_PERMISSAO: "Você não tem permissão para essa ação.",
  NAO_ENCONTRADO: "Registro não encontrado.",
  AINDA_NAO_ACONTECEU: "Só é possível marcar depois do horário de início.",
  CANCELE_ANTES: "Cancele o agendamento antes de removê-lo.",
  TEM_PAGAMENTO: "Há pagamento registrado. Estorne o pagamento antes.",
  TEM_PAGAMENTO_TROCA_BARBEIRO:
    "Este horário já tem pagamento registrado com o profissional atual. Mantenha o profissional ou estorne o pagamento antes de trocar. Se você é cliente, fale com a barbearia.",
  BASE_INDEFINIDA: "Defina a base de cálculo da comissão antes de aprovar.",
  PERCENTUAL_INVALIDO: "Informe um percentual entre 0 e 100.",
  JA_ESTORNADO: "Este lançamento já foi estornado.",
  SALDO_INSUFICIENTE: "O valor é maior que o saldo aprovado a repassar.",
  CHAVE_REPETIDA:
    "Esta operação já foi registrada com outros dados. Feche e abra a janela de novo.",
  REGISTRO_IMUTAVEL: "Registros financeiros não podem ser alterados. Use estorno ou ajuste.",
  TEM_REMUNERACAO: "Este atendimento tem remuneração apurada e não pode ser removido.",
  SEM_PROFISSIONAL: "Seu acesso não está vinculado a um profissional. Fale com o proprietário.",
  DADOS: "Confira os dados informados.",
  LIMITE_EQUIPE:
    "A equipe já tem 2 colaboradores. Para cadastrar outro, encerre o vínculo de alguém que saiu (a vaga é liberada) ou fale com o desenvolvedor para ampliar o plano.",
  LIMITE_PROFISSIONAIS:
    "A agenda já tem 3 profissionais (o proprietário + 2 barbeiros). Para cadastrar outro, desative ou encerre um deles.",
  JA_NA_EQUIPE: "Este e-mail já tem acesso à equipe.",
  CONVITE_FALHOU:
    "Não foi possível enviar o convite. Se for por e-mail, confira se o envio de e-mails está configurado no Supabase; ou gere um link para enviar pelo WhatsApp.",
  FUNCAO_INDISPONIVEL:
    "O serviço de convites ainda não foi publicado no Supabase (função team-invite). Veja SISTEMA.md, item 4.4.",
  SITE_URL_AUSENTE: "Falta configurar o endereço do site (SITE_URL) na função de convites.",
  NAO_AUTENTICADO: "Sua sessão expirou. Entre de novo.",
  ENCERRADO: "Este vínculo foi encerrado. Faça um novo convite.",
  TEM_AGENDAMENTOS_FUTUROS:
    "Este profissional tem agendamentos futuros. Remarque ou cancele na Agenda antes de encerrar o vínculo.",
  HORARIO_INVALIDO: "Confira os horários: use o formato 09:00 e termine depois de começar.",
  TURNOS_SOBREPOSTOS: "Dois turnos do mesmo dia estão se sobrepondo.",
  MUITOS_TURNOS: "Use no máximo 3 turnos por dia.",
  FOTO_INVALIDA: "Use um endereço de imagem que comece com https://",
  TEXTO_LONGO: "Texto muito longo.",
  SENHA_FRACA: "A senha precisa ter pelo menos 8 caracteres.",
  PAGAMENTO_BARBEIRO_DIVERGENTE:
    "O profissional deste horário acabou de mudar. Atualize a tela e registre o pagamento de novo.",
  VALOR_INVALIDO: "Informe um valor maior que zero.",
  CANCELADO: "Esse agendamento está cancelado.",
  MOTIVO_OBRIGATORIO: "Informe o motivo.",
  TEM_RESERVA_FUTURA: "Cancele as reservas futuras do cliente antes de anonimizar.",
  USUARIO_NAO_EXISTE:
    "Usuário não encontrado. Crie o login em Authentication > Users no Supabase primeiro.",
  BARBEIRO_OBRIGATORIO: "Escolha o profissional vinculado a este acesso.",
  NAO_REBAIXE_A_SI: "Você não pode retirar o próprio acesso de proprietário.",
  NAO_REMOVA_A_SI: "Você não pode remover o próprio acesso.",
  PERIODO_INVALIDO: "Período inválido (máximo de 1 ano).",
  STATUS_INVALIDO: "Status inválido.",
  CLIENTE_INVALIDO: "Cliente não encontrado.",
  DATA_INVALIDA: "Data inválida.",
  PLANO_INDISPONIVEL: "Esse plano não está disponível.",
  JA_ASSINANTE: "Este cliente já tem uma assinatura em andamento.",
  FIDELIDADE_DESATIVADA: "O programa de fidelidade está desativado.",
  SELOS_INSUFICIENTES: "O cliente ainda não completou o cartão fidelidade.",
  LIMITE_ESPERA: "Você já está em 3 listas de espera. Aguarde nosso contato.",
  QUANTIDADE_INVALIDA: "Informe uma quantidade válida.",
  ESTOQUE_INSUFICIENTE: "Quantidade maior que o estoque disponível.",
  SISTEMA_NAO_CONFIGURADO: "O sistema de agendamento ainda não foi conectado ao banco de dados.",
};

export class AppError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message ?? MSG[code] ?? "Não foi possível concluir. Tente novamente.");
    this.code = code;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toAppError(e: any): AppError {
  if (e instanceof AppError) return e;
  const raw: string = e?.message ?? String(e ?? "");
  if (MSG[raw]) return new AppError(raw);
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(raw))
    return new AppError(
      "REDE",
      "Sem conexão com o servidor. Verifique a internet e tente de novo.",
    );
  if (e?.code === "42501") return new AppError("SEM_PERMISSAO");
  if (e?.code === "23514" || e?.code === "22P02")
    return new AppError("DADOS", "Confira os dados informados.");
  if (e?.code === "23505")
    return new AppError("DUPLICADO", "Já existe um registro com esses dados (telefone repetido?).");
  if (e?.code === "23503")
    return new AppError(
      "EM_USO",
      "Este item já está ligado a agendamentos. Desative em vez de excluir.",
    );
  if (/Invalid login credentials/i.test(raw))
    return new AppError("LOGIN", "E-mail ou senha incorretos.");
  if (/JWT expired|refresh_token/i.test(raw))
    return new AppError("SESSAO", "Sua sessão expirou. Entre novamente.");
  console.error("[manuh] erro não mapeado", e);
  return new AppError("DESCONHECIDO");
}
