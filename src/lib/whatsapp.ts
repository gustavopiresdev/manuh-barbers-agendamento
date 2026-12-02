/* WhatsApp — ponto único de montagem de links e mensagens.
   - O número da barbearia vem SOMENTE de src/config/barbearia.ts (barbearia.whatsapp).
   - Mensagens trazem apenas dados reais disponíveis; campos ausentes são omitidos.
   - Abrir o WhatsApp não confirma nada: os textos nunca dizem "confirmado" sem que o sistema tenha confirmado. */
import { barbearia } from "@/config/barbearia";

const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** Número oficial (somente dígitos) e forma de exibição. */
export const WHATSAPP_OFICIAL = digits(barbearia.whatsapp);
export const WHATSAPP_EXIBICAO = barbearia.whatsappExibicao;

/** Monta https://wa.me/<numero>?text=<mensagem codificada>. Sem texto, devolve só o endereço da conversa. */
export function waUrl(numero: string, texto?: string | null) {
  const n = digits(numero);
  if (!/^\d{12,15}$/.test(n)) return "";
  const t = (texto ?? "").trim();
  return t ? `https://wa.me/${n}?text=${encodeURIComponent(t)}` : `https://wa.me/${n}`;
}

/** Conversa com a barbearia (número oficial). */
export const waBarbearia = (texto: string | null | undefined = barbearia.mensagemWhatsapp) =>
  waUrl(WHATSAPP_OFICIAL, texto);

/** Conversa com um cliente (painel). Aceita telefone com ou sem 55; devolve "" se o número for inválido. */
export function waCliente(telefone: string | null | undefined, texto: string) {
  let n = digits(telefone);
  if (n.length === 10 || n.length === 11) n = "55" + n;
  return waUrl(n, texto);
}

const linhas = (xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join("\n");
const campo = (rotulo: string, v: string | null | undefined) =>
  v && v.trim() ? `${rotulo}: ${v.trim()}` : null;

/** Pedido de horário (modo sem banco): é um pedido, não uma reserva. */
export function msgPedido(p: {
  servico?: string | null | undefined;
  data?: string | null | undefined;
  hora?: string | null | undefined;
  periodo?: string | null | undefined;
  nome?: string | null | undefined;
  observacao?: string | null | undefined;
}) {
  return linhas([
    `Olá! Gostaria de agendar um horário na ${barbearia.nome}.`,
    campo("Serviço", p.servico),
    campo("Data de preferência", p.data),
    p.hora ? campo("Horário de preferência", p.hora) : campo("Período de preferência", p.periodo),
    campo("Nome", p.nome),
    campo("Observação", p.observacao),
    "Pode me confirmar se há disponibilidade?",
  ]);
}

type Situacao = "pendente" | "confirmado" | "concluido" | "cancelado" | "falta";
const SITUACAO: Record<Situacao, string> = {
  pendente: "aguardando confirmação",
  confirmado: "confirmada pelo sistema",
  concluido: "concluída",
  cancelado: "cancelada",
  falta: "não compareci",
};

/** Cliente falando com a barbearia sobre uma reserva existente no sistema. */
export function msgSobreReserva(
  r: {
    servico?: string | null | undefined;
    barbeiro?: string | null | undefined;
    data?: string | null | undefined;
    hora?: string | null | undefined;
    situacao?: Situacao | null | undefined;
    nome?: string | null | undefined;
  },
  assunto = "minha reserva",
) {
  return linhas([
    `Olá! Quero falar sobre ${assunto} na ${barbearia.nome}.`,
    campo("Nome", r.nome),
    campo("Serviço", r.servico),
    campo("Profissional", r.barbeiro),
    campo("Data", r.data),
    campo("Horário", r.hora),
    r.situacao ? `Situação no site: ${SITUACAO[r.situacao]}` : null,
  ]);
}

/** Barbearia falando com o cliente (painel), com texto coerente com a situação real do agendamento. */
export function msgParaCliente(r: {
  nome?: string | null | undefined;
  servico?: string | null | undefined;
  barbeiro?: string | null | undefined;
  data?: string | null | undefined;
  hora?: string | null | undefined;
  situacao: Situacao;
}) {
  const ola = r.nome?.trim() ? `Olá, ${r.nome.trim().split(/\s+/)[0]}!` : "Olá!";
  const detalhes = [r.servico, r.barbeiro && `com ${r.barbeiro}`, r.data, r.hora && `às ${r.hora}`]
    .filter(Boolean)
    .join(" ");
  const sobre = detalhes ? ` (${detalhes})` : "";
  const corpo: Record<Situacao, string> = {
    confirmado: `Seu horário na ${barbearia.nome} está confirmado${sobre}.`,
    pendente: `Recebemos seu pedido de horário na ${barbearia.nome}${sobre}. Podemos confirmar?`,
    cancelado: `Seu horário na ${barbearia.nome}${sobre} foi cancelado. Quer remarcar?`,
    concluido: `Obrigado pela visita à ${barbearia.nome}${sobre}!`,
    falta: `Sentimos sua falta no horário${sobre}. Quer remarcar?`,
  };
  return `${ola} ${corpo[r.situacao]}`;
}
