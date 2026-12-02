import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/sys/admin/common";

export const Route = createFileRoute("/admin/ajuda")({ component: Ajuda });

/* Guia para quem administra a barbearia: o que é cada opção da Central, em linguagem simples. */
const OPCOES: { nome: string; para: string; quem: string }[] = [
  {
    nome: "Painel",
    para: "Números do dia e do mês, calculados a partir da agenda e do caixa.",
    quem: "Todos",
  },
  {
    nome: "Minha área",
    para: "Sua agenda, seus horários e seu perfil. As mudanças valem na hora para as reservas do site.",
    quem: "Barbeiros",
  },
  {
    nome: "Agenda",
    para: "Todos os agendamentos por dia e por profissional. Aqui você confirma, remarca, cancela e finaliza atendimentos.",
    quem: "Todos",
  },
  {
    nome: "Clientes",
    para: "Lista de clientes com o histórico de cortes e o contato para chamar no WhatsApp.",
    quem: "Todos",
  },
  {
    nome: "Lista de espera",
    para: "Clientes que pediram um dia ou período sem vaga. Quando abre um horário, você avisa a pessoa.",
    quem: "Todos",
  },
  {
    nome: "Meus ganhos",
    para: "Quanto cada barbeiro recebe pelos atendimentos feitos no período.",
    quem: "Barbeiros (se o proprietário liberar)",
  },
  {
    nome: "Clube de assinatura",
    para: "Planos mensais para clientes. Cada pagamento entra no caixa e o vencimento avança 1 mês.",
    quem: "Proprietário",
  },
  {
    nome: "Cupons",
    para: "Códigos de desconto para divulgar (por exemplo INSTA10, 10% para quem veio pelo Instagram). Você define o tipo, a validade e o limite de usos. O cliente digita o código ao reservar.",
    quem: "Proprietário",
  },
  {
    nome: "Aviso de retorno",
    para: "Lista de clientes que não voltam há um tempo e não têm horário marcado, com mensagem pronta para o WhatsApp.",
    quem: "Proprietário",
  },
  {
    nome: "Financeiro",
    para: "Caixa: o dinheiro que entrou (pagamentos registrados). Agendamento sozinho não conta como dinheiro recebido.",
    quem: "Proprietário",
  },
  {
    nome: "Remuneração",
    para: "A remuneração de cada profissional (comissão ou regra combinada). Mudanças valem para os próximos cálculos; o que já foi aprovado continua como estava.",
    quem: "Proprietário",
  },
  {
    nome: "Relatório mensal",
    para: "Resumo do mês: de onde veio o dinheiro e o desempenho da barbearia.",
    quem: "Proprietário",
  },
  {
    nome: "Estoque",
    para: "Produtos da barbearia. Venda registrada aqui entra no caixa, e a quantidade só muda por movimento, com histórico.",
    quem: "Proprietário",
  },
  {
    nome: "Equipe",
    para: "Cadastro de colaboradores com login. Gera o convite e define o que cada pessoa pode ver e fazer.",
    quem: "Proprietário",
  },
  {
    nome: "Serviços e profissionais",
    para: "Os serviços com preço e duração, e os profissionais que atendem. Até 3 profissionais atendendo ao mesmo tempo (o proprietário + 2 barbeiros).",
    quem: "Proprietário",
  },
  {
    nome: "Configurações",
    para: "Horário de funcionamento, endereço, WhatsApp, avisos automáticos e o que aparece no site.",
    quem: "Proprietário",
  },
];

const DUVIDAS: { p: string; r: string }[] = [
  {
    p: "Quantos profissionais posso ter?",
    r: "Até 3 atendendo ao mesmo tempo: você (proprietário) + 2 barbeiros. Para cadastrar um quarto, desative um dos atuais. Quem está inativo não conta.",
  },
  {
    p: "O proprietário precisa de convite?",
    r: "Não. Você já entra com o seu login. Os convites são para os 2 barbeiros da equipe.",
  },
  {
    p: "O cliente pode combinar serviços no mesmo horário?",
    r: "Sim. Ele escolhe quantos serviços quiser (ex.: corte + sobrancelha). A reserva ocupa o tempo somado de todos, e a agenda mostra todos os serviços. Um serviço que o profissional não faz não aparece para ele.",
  },
  {
    p: "O cliente paga algo antes do corte?",
    r: "Não. A reserva é confirmada sem pagamento antecipado, e o cliente paga na barbearia. Se o cliente marcar e não for, use Marcar falta (o horário fica livre e a falta entra na taxa do painel) ou Remover.",
  },
  {
    p: "Por que cada atendimento tem 15 minutos a mais?",
    r: "É o tempo de limpeza e preparo da cadeira entre um cliente e outro. Ele vale para todos os serviços e já fica reservado na agenda.",
  },
  {
    p: "Preço por profissional: como funciona?",
    r: "Em Serviços e profissionais, cada profissional pode ter o próprio preço para um serviço. Quem não tem preço próprio usa o preço padrão do serviço. O preço de cada um aparece para o cliente ao escolher o profissional.",
  },
  {
    p: "Como o cliente agenda?",
    r: "Pelo link da barbearia (o botão Agendar do site). Ele escolhe o serviço, o profissional, a data e o horário, e confirma com o nome e o telefone.",
  },
];

function Ajuda() {
  return (
    <div className="min-w-0">
      <PageHeader
        eyebrow="Ajuda"
        title="Como usar a Central"
        text="O que é cada opção do menu, quem pode usar e respostas para as dúvidas mais comuns."
      />
      <div className="app-page grid gap-6">
        <section className="grid gap-3" aria-labelledby="ajuda-opcoes">
          <h2 id="ajuda-opcoes" className="font-display text-xl uppercase">
            As opções do menu
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {OPCOES.map((o) => (
              <article key={o.nome} className="panel p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-medium">{o.nome}</h3>
                  <span className="text-xs text-muted-foreground">{o.quem}</span>
                </div>
                <p className="mt-1.5 text-sm text-muted-foreground">{o.para}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="grid gap-3" aria-labelledby="ajuda-duvidas">
          <h2 id="ajuda-duvidas" className="font-display text-xl uppercase">
            Dúvidas comuns
          </h2>
          <div className="grid gap-3">
            {DUVIDAS.map((d) => (
              <article key={d.p} className="panel p-4">
                <h3 className="font-medium">{d.p}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{d.r}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
