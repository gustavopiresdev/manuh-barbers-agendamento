# Manuhbarbers — sistema de agendamento e central do proprietário

O site institucional continua igual por fora. Por dentro, ele ganhou um sistema completo:

- **Cliente:** agenda pelo site em 4 etapas (serviço, profissional, data e horário, dados). Só aparecem horários realmente livres. Depois, consulta, reagenda ou cancela pelo link recebido.
- **Proprietário e barbeiros:** usam a central em `/admin`, com painel, agenda (dia, semana e mês), clientes, serviços e equipe, financeiro e configurações.
- **Banco:** Supabase (Postgres + login). Todas as regras importantes são verificadas no banco, não só na tela.

Todos os botões "Agendar" abrem o fluxo `/agendar`. Sem o Supabase conectado, esse fluxo vira um **pedido de horário pelo WhatsApp** (serviço → data e período de preferência → nome), que abre a conversa com a mensagem pronta. Ele não mostra disponibilidade e avisa que o horário só fica reservado quando a barbearia responder. Com o Supabase conectado, o fluxo usa horários reais e grava a reserva.

### WhatsApp oficial
- Número único: **+55 98 8549-8879** (`559885498879`), definido só em `src/config/barbearia.ts`.
- Todos os links são gerados por `src/lib/whatsapp.ts` (`waBarbearia`, `waCliente` e as mensagens), com o texto codificado corretamente (acentos, `&`, `%`, quebras de linha).
- As mensagens só incluem dados reais (serviço, profissional, data, hora, situação). Campos ausentes são omitidos. Um pedido pendente nunca é descrito como confirmado.
- Na central, o campo WhatsApp em Configurações é somente leitura. Para trocar o número, altere `src/config/barbearia.ts` e publique de novo. O banco recebe o mesmo número pela migração `20261012020000_whatsapp_oficial.sql`.
- O botão de WhatsApp de cada agendamento na central abre a conversa com o **telefone do cliente**, com texto de acordo com a situação (pendente, confirmado, cancelado…).

---

## 1. Colocar no ar (uma vez)

### 1.1 Criar o banco no Supabase
1. Crie uma conta em https://supabase.com e um projeto. Região sugerida: São Paulo.
2. Abra **SQL Editor** e rode, em ordem, o conteúdo de cada arquivo:
   - `supabase/migrations/20261012000000_manuh_core.sql`
   - `supabase/migrations/20261012010000_whatsapp_fila.sql`
   - `supabase/migrations/20261012020000_whatsapp_oficial.sql`
   - `supabase/migrations/20261015000000_crescimento.sql`
   - `supabase/migrations/20261016000000_p0_isolamento.sql`
   - `supabase/migrations/20261017000000_remuneracao.sql`
   - `supabase/migrations/20261018000000_equipe.sql`
   (as 7 em ordem; a lista completa e o passo a passo estão em `ROTEIRO-PUBLICAR.txt`, no pacote)
3. Vá em **Authentication → Sign In / Providers** e **desative "Allow new users to sign up"**. Os logins da equipe são criados por você, não pelo público. Mesmo que fique ativado, quem se cadastrar não acessa nada, porque o acesso depende da tabela `staff`.

### 1.2 Criar o seu login de proprietário
1. **Authentication → Users → Add user**: informe seu e-mail e uma senha forte e marque "Auto confirm".
2. No **SQL Editor**, troque o e-mail e o nome abaixo pelos seus e rode:
   ```sql
   insert into staff (user_id, role, display_name)
   select id, 'dono', 'Seu nome' from auth.users where email = 'seu@email.com';
   ```
   Isso só é preciso para o primeiro proprietário. Os próximos acessos são liberados pela própria central, em **Serviços e equipe → Acessos**.

### 1.3 Ligar o site ao banco
Pegue em **Project Settings → API** a *Project URL* e a chave *anon public*. Nunca use a chave *service_role* no site.

- **Opção A, Netlify Drop (arrastar a pasta):** abra `site-pronto-netlify/config.js`, preencha `supabaseUrl` e `supabaseAnonKey` e arraste a pasta para https://app.netlify.com/drop.
- **Opção B, Git:** em Netlify → Site settings → Environment variables, crie `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`. O `netlify.toml` já tem o comando de build, a pasta de publicação (`.output/public`), as rotas e os cabeçalhos de segurança.

### 1.4 Configurar a barbearia (pela central)
Entre em `https://SEU-SITE/entrar`. O painel mostra uma lista do que falta configurar:
1. **Configurações:** horário de funcionamento, endereço e regras (antecedência, prazo de cancelamento, limite por telefone).
2. **Serviços e equipe → Serviços:** preço e duração de cada serviço; depois marque "Disponível para reserva".
3. **Serviços e equipe → Profissionais:** cadastre quem atende, marque os serviços de cada um e, se quiser, defina o expediente individual com pausas.
4. **Acessos (opcional):** crie o login do barbeiro no Supabase (Authentication → Users) e libere aqui. O barbeiro vê só a própria agenda e não vê o financeiro.

Os serviços que já apareciam no site foram cadastrados inativos e sem preço. Nada foi inventado: preços, horários e profissionais são informados por você.

---

## 2. Como as regras funcionam

| Regra | Onde é garantida |
|---|---|
| Sem dupla reserva, inclusive com cliques simultâneos | Restrição de exclusão no Postgres (`appointments_sem_sobreposicao`) |
| Só horários dentro do expediente, fora de bloqueios e com antecedência mínima | Função `slot_problem` no banco, usada pelo site e pela equipe |
| Duração do serviço respeitada (um corte de 45 min ocupa 45 min) | `ends_at` é calculado no banco a partir da duração |
| Fuso horário fixo da barbearia (`America/Sao_Paulo`), seja qual for o aparelho | `settings.timezone` e funções do banco |
| Visitante não lê agendamentos nem clientes | RLS: o visitante só chama funções específicas |
| Reserva do cliente gerida por link com token aleatório de 192 bits (guardado só como hash) | `book_appointment`, `get_booking`, `cancel_booking`, `reschedule_booking` |
| Proprietário × barbeiro | Tabela `staff` + RLS + checagem em cada função |
| Dinheiro recebido = pagamento registrado (agendado não é receita) | `payments`; os relatórios separam agendado, recebido e pendente |
| Nada é apagado no financeiro: lançamentos são estornados com motivo | `owner_void_payment` e `owner_void_expense` |
| Histórico auditável | `audit_log`, que registra quais campos mudaram, sem copiar dados pessoais |
| Abuso no formulário público | Limite por IP (20 tentativas a cada 10 min), limite de reservas ativas por telefone e campo invisível anti-robô |
| LGPD | "Anonimizar cliente" apaga nome, telefone, e-mail e observações e mantém o histórico financeiro sem identificação |

---

## 3. WhatsApp automático (opcional)

Hoje cada agendamento na central tem o botão **"Mensagem no WhatsApp do cliente"**, que abre a conversa com o texto pronto para você enviar. Ele funciona sem configurar nada.

Para envio automático de confirmação, cancelamento e lembrete pela **API oficial do WhatsApp (Meta Cloud API)**:

1. Na Meta (business.facebook.com), crie o app do WhatsApp Business e obtenha:
   - o **token permanente**;
   - o **Phone number ID**.
2. Crie e aprove três **modelos de mensagem** em pt_BR, com estes parâmetros na ordem:
   - **Confirmação:** {{1}} nome, {{2}} serviço, {{3}} data, {{4}} hora, {{5}} profissional.
   - **Cancelamento:** {{1}} nome, {{2}} serviço, {{3}} data, {{4}} hora.
   - **Lembrete:** igual à confirmação.
3. Publique a função e defina os segredos (Supabase CLI):
   ```bash
   supabase functions deploy whatsapp-dispatch --no-verify-jwt
   supabase secrets set WHATSAPP_TOKEN=... WHATSAPP_PHONE_NUMBER_ID=... \
     WHATSAPP_TEMPLATE_CONFIRMACAO=nome_do_modelo WHATSAPP_TEMPLATE_CANCELAMENTO=nome_do_modelo \
     WHATSAPP_TEMPLATE_LEMBRETE=nome_do_modelo DISPATCH_SECRET=uma-senha-longa-aleatoria
   ```
4. Agende a função a cada 5 minutos. No SQL Editor, ative as extensões `pg_cron` e `pg_net` em Database → Extensions e rode:
   ```sql
   select cron.schedule('whatsapp-dispatch', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://SEU-PROJETO.supabase.co/functions/v1/whatsapp-dispatch',
       headers := jsonb_build_object('x-dispatch-secret', 'A-MESMA-SENHA-DO-DISPATCH_SECRET'));
   $$);
   ```
5. Na central, em **Configurações → Notificações por WhatsApp**, ligue confirmação e/ou lembrete.

Como o envio funciona:
- O banco só **enfileira** as mensagens.
- A função envia e marca como **"Enviado" somente quando a API da Meta devolve o identificador da mensagem**.
- Erros ficam visíveis na fila, em Configurações, e são tentados de novo até 5 vezes.
- Sem as credenciais, nada é enviado e nada é marcado como enviado.

---

## 4. Testes

```bash
bun install            # ou: npm install --legacy-peer-deps
npm test               # testes unitários (inclui o envio de WhatsApp com API simulada)
npm run build          # build de produção
npx eslint src tests && npx tsc --noEmit
```

**Testes do banco (contra um Supabase real ou local):**
```bash
SUPABASE_TEST_URL=... SUPABASE_TEST_ANON_KEY=... SUPABASE_TEST_SERVICE_KEY=... npm run test:db
```
Estes testes criam dados e usuários. Use um projeto de testes, nunca o de produção.

**Testes do banco num Postgres local e descartável** (sem Supabase). Usam as migrações e a RLS reais com um esboço mínimo do Supabase (`tests/db/postgres/supabase-stub.sql`). O script só aceita servidor local e recria o banco `manuh_teste`:
```bash
npm i --no-save pg
PGHOST=/tmp PGPORT=54329 node tests/db/postgres/run.cjs tests/db/p0_isolamento.sql tests/db/crescimento.sql tests/db/p0_concorrencia.cjs
# atualização de um banco que já tem dados:
node tests/db/postgres/run.cjs --semente-antes 20261016 tests/db/p0_dados_antigos.sql tests/db/p0_atualizacao.sql
```

**Testes de ponta a ponta no navegador** (Playwright): rode com o app apontando para um banco de testes com dados de exemplo e os logins de dono e barbeiro.
- `tests/e2e/fluxos.e2e.cjs`: agendamento, agenda, financeiro e permissões (`BASE_URL`, `OWNER_EMAIL`, `OWNER_PASS`, `BARBER_EMAIL`, `BARBER_PASS`).
- `tests/e2e/whatsapp.e2e.cjs`: auditoria de todos os botões de WhatsApp (`SEM_BANCO_URL`, `COM_BANCO_URL`, `OWNER_EMAIL`, `OWNER_PASS`). Os links `wa.me` são interceptados e conferidos, não abertos.

---

## 4.1 Experiência cinematográfica (home e agendamento)

Tudo fica em `src/components/cine/`. Com "reduzir movimento" ativado no aparelho, nada disso roda e o site aparece estático e completo.

| Peça | Onde | Arquivo |
|---|---|---|
| Abertura (M se desenha, navalha corta a tela) | 1ª visita da sessão | `experience.tsx` (`Intro`) + `styles.css` |
| Cursor dourado, botões magnéticos, rolagem suave | só com mouse | `experience.tsx` |
| Monograma em ouro 3D (three.js, carregado sob demanda) | seção "Assinatura" | `gold-mark.tsx`, `gold-mark-scene.ts` |
| Fotos líquidas (WebGL) | galeria e "Essência" (`data-liquid`) | `liquid.ts` |
| O ritual (seção fixa guiada pela rolagem) | depois da galeria | `ritual.tsx` + `src/config/photography.ts` |
| Antes e depois com a navalha | aparece quando houver fotos | `before-after.tsx` + `src/config/antes-depois.ts` |
| Cortina para o agendamento | links para `/agendar` | `experience.tsx` (`CurtainLinks`, `CurtainOut`) |
| Cerimônia da reserva (navalha, poeira de ouro, selo) | reserva concluída / pedido enviado | `ceremony.tsx` |

### Vídeo do corte no "O ritual"
1. Grave um corte do começo ao fim, celular parado (tripé), 10 a 20 s, luz constante, na vertical.
2. Converta para rolar liso (um quadro-chave por quadro, sem áudio):
   ```bash
   ffmpeg -i corte.mov -an -vf "scale=1080:-2,fps=30" -c:v libx264 -crf 24 -g 1 -pix_fmt yuv420p -movflags +faststart ritual.mp4
   ```
3. Coloque em `src/assets/manuh/ritual.mp4` e, em `src/config/photography.ts`, troque a última linha por:
   ```ts
   import ritualMp4 from "@/assets/manuh/ritual.mp4";
   export const ritualVideo: string | null = ritualMp4;
   ```
   (o `import` vai no topo do arquivo). As legendas das 5 etapas continuam por cima do vídeo.

### Antes e depois
Só fotos reais do mesmo cliente, mesmo ângulo e luz, de preferência 4:5. Siga o exemplo comentado em `src/config/antes-depois.ts`. Com a lista vazia, a seção não aparece.

## 4.1 Segurança P0 (auditoria de 16/10/2026)

**Banco:** rode `supabase/migrations/20261016000000_p0_isolamento.sql` depois das anteriores. A migração só acrescenta: não apaga dados.
- **Clientes por barbeiro.** O barbeiro vê e edita só os clientes que ele cadastrou (`customers.created_by_barber`, preenchido pelo banco) ou que têm agendamento com ele. O dono vê todos. Pela tela, só nome, telefone, e-mail e observação são editáveis. Assinaturas, fidelidade e o total de clientes do painel seguem a mesma regra.
- **Troca de profissional com pagamento.** Um horário com pagamento ativo não troca de barbeiro, nem pela equipe nem pelo link do cliente. Nada é movido nem estornado automaticamente. Para trocar, estorne antes.
- **Reversão:** `supabase/rollback/20261016000000_p0_isolamento.down.sql`, rodado manualmente. As instruções estão no topo do arquivo.

## 4.2 Crescimento: clube, fidelidade, retorno, lista de espera, estoque, comissões e relatório

**Banco:** rode também `supabase/migrations/20261015000000_crescimento.sql` (depois das três primeiras). Testado em Postgres com `tests/db/crescimento.sql` (permissões de dono, barbeiro e visitante).

| Módulo | Onde fica | Como funciona |
|---|---|---|
| Clube de assinatura | Central → Clube · site, seção "Clube" | Planos com preço mensal. "Receber" lança um pagamento normal no caixa e avança o vencimento em 1 mês. Atrasados aparecem em vermelho com cobrança pronta no WhatsApp. O site mostra os planos ativos quando "Mostrar o clube" está ligado em Configurações. |
| Cartão fidelidade | Ficha do cliente · página da reserva · faixa no site | A cada N atendimentos **concluídos**, um prêmio. Selos são automáticos; "Entregar prêmio" zera o cartão. |
| Aviso de retorno | Central → Retorno | Lista quem não volta há X dias e não tem horário marcado, com mensagem pronta. Envio automático opcional pela API oficial: modelo `retorno` com {{1}} nome e {{2}} dias; segredo `WHATSAPP_TEMPLATE_RETORNO`. |
| Lista de espera | Agendamento (etapa "Quando?") · Central → Espera | O cliente deixa dia e período. A equipe vê por dia e avisa a vaga no WhatsApp. |
| Estoque | Central → Estoque | Venda com forma de pagamento entra no caixa. Alerta de reposição pelo mínimo. A quantidade só muda por movimento (entrada, venda, perda e ajuste), com histórico. |
| Comissões e relatório | Central → Relatório · % em Serviços e equipe → Profissionais | Fechamento do mês comparado ao mesmo período do mês anterior, origem da receita, comissões a pagar. Botão "Imprimir / PDF". |

### Conteúdo do site (`src/config/conteudo.ts`)
Tudo vazio fica oculto. Preencha só com informação real:
- `sobre`: nome, título, parágrafos e foto do Emanuel (importe a foto de `src/assets`).
- `avaliacoes`: copie avaliações reais do perfil no Google (autor, nota e texto).
- `googlePerfil` / `googleAvaliar`: links do perfil (Google Meu Negócio → Compartilhar perfil / Pedir avaliações).
- `plausibleDominio`: liga a medição de visitas sem cookies (plausible.io). Mede cliques em Agendar e WhatsApp, reservas concluídas e lista de espera.

### Domínio próprio
1. Registre em https://registro.br (ex.: manuhbarbers.com.br).
2. Na Netlify: Domain management → Add domain e siga as instruções de DNS.
3. Preencha `siteUrl` em `src/config/barbearia.ts` e publique de novo (prévia de link e SEO).

### Perfil no Google (o que mais traz cliente local)
Crie em https://business.google.com com endereço, horários, fotos reais e o link do site. Peça avaliação aos clientes satisfeitos.

### Modo demonstração
`VITE_DEMO=1 npm run build` gera uma versão com banco simulado no navegador e dados de **exemplo** (faixa "Demonstração" visível). Login com qualquer e-mail e senha; com "barbeiro" no e-mail, abre a visão do barbeiro. O código da demonstração não entra no build normal.

## 4.3 Remuneração da equipe (regras, apuração e repasses)

**Banco:** rode `supabase/migrations/20261017000000_remuneracao.sql` depois das anteriores, **antes** de publicar o site novo. Ela só acrescenta e não apaga dados. Para desfazer, use `supabase/rollback/20261017000000_remuneracao.down.sql`, que preserva o histórico.

| Conceito | Onde fica | Como se calcula |
|---|---|---|
| Pagamento do cliente | `payments` (não mudou) | Dinheiro que entrou no caixa. A remuneração nunca vira entrada de caixa. |
| Regra | `commission_rules` | Percentual (em pontos-base) ou valor fixo, por profissional, geral ou por serviço, com data de início. Não é editada: cada mudança cria uma versão nova e a anterior fica no histórico. |
| Estimado | calculado na hora | Agendamentos futuros, pela regra atual, sobre o preço do serviço. |
| A aprovar | calculado na hora | Atendimentos concluídos, pela regra vigente no dia do atendimento e pela base escolhida. É provisório. |
| Aprovado | `commission_entries` (livro) | Congela a regra, a base e o resultado. Correções só por estorno ou ajuste, sempre com motivo. |
| Repasse | `commission_payouts` | Registro manual com data, período e referência. Não transfere dinheiro. Não pode passar do saldo e não duplica no clique duplo. |
| Saldo | livro − repasses | Os repasses cobrem primeiro os lançamentos mais antigos. |

- **Fórmula percentual:** `(base × pontos-base + 5000) / 10000`, em centavos inteiros, com meio centavo arredondado para cima. É igual no banco e no app; os casos de teste estão em `tests/fixtures/remuneracao-casos.json`.
- **Base de cálculo:** decisão do proprietário, tomada na tela Remuneração. As opções são o valor do serviço ou o valor recebido do cliente. Enquanto não houver escolha, nada é aprovado.
- **Precedência das regras:** a regra do serviço vence a regra geral; entre regras do mesmo tipo, vale a de vigência mais recente até a data do atendimento.
- **Barbeiro:** a tela "Meus ganhos" mostra só os dados dele. O banco ignora o profissional pedido pelo navegador.
- **Percentual antigo:** o campo `barbers.commission_pct` deixou de ser público, porque qualquer visitante podia lê-lo. O valor que já existia virou uma regra geral.

**Testes no Postgres local:**
```bash
node tests/db/postgres/run.cjs tests/db/remuneracao.sql tests/db/remuneracao_concorrencia.cjs
node tests/db/postgres/run.cjs --semente-antes 20261017 tests/db/remuneracao_dados_antigos.sql tests/db/remuneracao_atualizacao.sql
```

## 4.4 Equipe autônoma (até 2 colaboradores)

**Banco:** rode `supabase/migrations/20261018000000_equipe.sql` depois das anteriores e **antes** de publicar o site novo. Ela só acrescenta colunas e funções e não apaga dados. Para desfazer, use `supabase/rollback/20261018000000_equipe.down.sql`. O cabeçalho do arquivo explica o que volta e o que fica.

**Convites: o que precisa estar configurado (sem isso, a tela mostra "Função de convite indisponível")**
1. Publique a função: `supabase functions deploy team-invite`. A função usa `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`, que o Supabase já fornece. A chave service_role fica só no servidor.
2. Defina o endereço do site: `supabase secrets set SITE_URL=https://seu-dominio`. Sem ele, a função responde `SITE_URL_AUSENTE`.
3. Em Supabase → Authentication → URL Configuration, coloque o endereço do site em **Site URL** e adicione `https://seu-dominio/senha` em **Redirect URLs**.
4. **Convite por e-mail:** o e-mail padrão do Supabase só entrega para endereços da própria equipe do projeto Supabase e tem limite baixo. Para e-mail de verdade, configure um SMTP próprio em Authentication → SMTP Settings (por exemplo Resend, Brevo ou Zoho).
5. **Sem SMTP:** escolha "Gerar link para WhatsApp". O link sai só na tela do proprietário, vale uma vez e expira conforme a configuração do Auth.

**Regras**
- **Limite:** no máximo 2 colaboradores sem vínculo encerrado. O proprietário não entra na conta. Colaborador desativado continua ocupando a vaga; encerrar o vínculo libera a vaga. O limite é conferido no banco (trigger com trava), não só na tela. Um banco antigo com mais de 2 colaboradores não perde ninguém, mas não aceita novos.
- **Ciclo de vida:**
  - convite pendente → ativo → desativado (bloqueio imediato, mesmo com a sessão aberta) → reativado;
  - ou vínculo encerrado. Para encerrar, é preciso informar o motivo e não pode haver agendamentos futuros. O profissional sai do site e o histórico e os ganhos ficam.
- **Permissões delegadas:** editar o próprio perfil, editar os próprios horários e folgas, ver os próprios ganhos. O banco confere todas elas.
- **Horários:**
  - só mudam pela função `staff_set_hours`;
  - antes de salvar, a função lista os agendamentos que ficariam fora do novo horário;
  - **nenhum agendamento é apagado nem movido**; eles continuam na agenda para remarcar.
- **Mudança de comportamento:** quando um profissional tem horários próprios, o dia sem turno é folga. Antes, esse dia caía no horário da barbearia por engano.
- **Senha:** cada pessoa cria a própria senha em `/senha`, pelo link de convite ou de "Esqueci minha senha".

**Testes no Postgres local:**
```bash
node tests/db/postgres/run.cjs tests/db/equipe.sql tests/db/equipe_concorrencia.cjs
node tests/db/postgres/run.cjs --semente-antes 20261018 tests/db/equipe_dados_antigos.sql tests/db/equipe_atualizacao.sql
npx vitest run tests/unit/team-invite.test.ts   # lógica da função de convite
```

## 5. Estrutura

```
supabase/migrations/      banco: tabelas, RLS, funções, gatilhos, fila de WhatsApp
supabase/functions/       Edge Function de envio de WhatsApp (core.ts testável + index.ts)
src/lib/sys/              cliente Supabase, API tipada, erros traduzidos, datas no fuso, formatação
src/components/sys/       componentes do sistema (estados, diálogos, agenda, pagamentos)
src/routes/agendar.tsx    agendamento do cliente
src/routes/reserva.$token.tsx  consultar, reagendar e cancelar pelo link
src/routes/entrar.tsx     login da equipe
src/routes/admin*.tsx     central: painel, agenda, clientes, equipe, financeiro, configurações
tests/db, tests/unit, tests/e2e
```

O sistema de movimento usa três durações (`--dur-fast` 160 ms, `--dur-base` 280 ms e `--dur-slow` 560 ms) e duas curvas, definidas em `src/styles.css`. Com redução de movimento ativada no aparelho, as animações são desligadas.
