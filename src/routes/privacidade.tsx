import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { barbearia } from "@/config/barbearia";
import { WHATSAPP_EXIBICAO, waBarbearia } from "@/lib/whatsapp";
import { Monogram } from "@/components/brand/monogram";

/* Política de privacidade (LGPD). Descreve exatamente o que o sistema faz com os dados.
   Se mudar o funcionamento (ex.: ligar a medição de visitas), atualize este texto e a data. */
const ATUALIZADO = "15 de outubro de 2026";

export const Route = createFileRoute("/privacidade")({
  head: () => ({
    meta: [
      { title: `Política de privacidade — ${barbearia.nome}` },
      {
        name: "description",
        content: `Como a ${barbearia.nome} usa e protege os seus dados pessoais.`,
      },
    ],
  }),
  component: Privacidade,
});

const S = ({ t, children }: { t: string; children: React.ReactNode }) => (
  <section className="mt-10">
    <h2 className="font-display text-2xl uppercase">{t}</h2>
    <div className="mt-3 grid gap-3 text-[15px] leading-relaxed text-muted-foreground">
      {children}
    </div>
  </section>
);

function Privacidade() {
  const wa = waBarbearia("Olá! Quero falar sobre os meus dados pessoais (LGPD).");
  return (
    <main className="mx-auto max-w-2xl px-5 pb-24 pt-10">
      <Link
        to="/"
        className="mb-10 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> {barbearia.nome}
      </Link>
      <Monogram className="mb-6 h-12 w-12" />
      <p className="eyebrow-gold">Transparência</p>
      <h1 className="mt-2 font-display text-4xl uppercase leading-tight md:text-5xl">
        Política de privacidade
      </h1>
      <p className="mt-3 text-sm text-muted-foreground">Atualizada em {ATUALIZADO}.</p>

      <S t="Quem cuida dos seus dados">
        <p>
          A {barbearia.nome} ({barbearia.cidade} - {barbearia.uf}) é a responsável pelos dados
          pessoais tratados neste site e na agenda da barbearia, conforme a Lei Geral de Proteção de
          Dados (Lei nº 13.709/2018). Contato: WhatsApp {WHATSAPP_EXIBICAO}.
        </p>
      </S>

      <S t="Quais dados coletamos">
        <p>
          <strong className="text-foreground">Ao agendar:</strong> nome, telefone (WhatsApp), e-mail
          se você informar, e a observação que escrever. Junto ficam o serviço, o profissional, a
          data e o horário.
        </p>
        <p>
          <strong className="text-foreground">Na lista de espera:</strong> nome, telefone, dia e
          período desejados.
        </p>
        <p>
          <strong className="text-foreground">Para segurança:</strong> para evitar abuso no
          formulário, registramos por pouco tempo uma versão embaralhada (hash) do endereço de
          internet. O endereço em si não é guardado.
        </p>
        <p>Não pedimos CPF, endereço residencial nem dados de pagamento pelo site.</p>
      </S>

      <S t="Para que usamos">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Marcar, confirmar, remarcar e cancelar o seu horário, e permitir que você gerencie a
            reserva pelo link recebido.
          </li>
          <li>
            Falar com você sobre o atendimento pelo WhatsApp (confirmação, lembrete do horário, vaga
            aberta na lista de espera).
          </li>
          <li>
            Registrar o histórico de atendimentos e pagamentos da barbearia, incluindo o cartão
            fidelidade e o clube de assinatura, quando você participar.
          </li>
          <li>
            Ocasionalmente, lembrar que já faz um tempo do seu último corte. Basta pedir para não
            receber mais.
          </li>
        </ul>
        <p>
          Bases legais: execução do serviço que você pediu, cumprimento de obrigações legais
          (registros financeiros) e legítimo interesse para lembretes, sempre com a opção de
          recusar.
        </p>
      </S>

      <S t="Com quem compartilhamos">
        <p>
          Não vendemos nem cedemos seus dados. Usamos apenas serviços necessários para o site
          funcionar:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Supabase, para guardar a agenda com acesso restrito à equipe;</li>
          <li>Netlify, para hospedar o site;</li>
          <li>WhatsApp (Meta), quando uma mensagem é trocada com você;</li>
          <li>Google Maps, somente se você tocar em “carregar o mapa”.</li>
        </ul>
      </S>

      <S t="No seu aparelho">
        <p>
          Para facilitar, o navegador guarda os links das suas últimas reservas e o que você digitou
          no formulário, apenas no seu aparelho. Não usamos cookies de publicidade nem de
          rastreamento.
        </p>
      </S>

      <S t="Por quanto tempo">
        <p>
          Mantemos os dados enquanto você for cliente. Se pedir a exclusão, apagamos nome, telefone,
          e-mail e observações. Os registros financeiros continuam, sem identificar você, porque a
          lei exige.
        </p>
      </S>

      <S t="Seus direitos">
        <p>
          Você pode, a qualquer momento, pedir para ver, corrigir, atualizar ou apagar seus dados,
          saber com quem foram compartilhados ou deixar de receber lembretes. É só chamar no
          WhatsApp:
        </p>
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" className="club-cta mt-1 w-fit">
            Falar sobre meus dados
          </a>
        )}
      </S>

      <S t="Segurança">
        <p>
          Só a equipe da barbearia, com login próprio, acessa a agenda. Cada barbeiro vê apenas os
          próprios atendimentos, e o link da sua reserva usa um código aleatório que não pode ser
          adivinhado.
        </p>
      </S>
    </main>
  );
}
