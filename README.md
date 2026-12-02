<div align="center">

# Manuh Barbers

**Agendamento online e central de gestão para uma barbearia real em Barreirinhas-MA**

[🔗 Ver site no ar](https://emanuelbarbers.netlify.app) · [📸 Telas](#-telas) · [⚙️ Como rodar](#️-como-rodar-localmente)

![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![TanStack](https://img.shields.io/badge/TanStack_Start-FF4154?style=for-the-badge&logo=reactquery&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)
![Netlify](https://img.shields.io/badge/Netlify-00C7B7?style=for-the-badge&logo=netlify&logoColor=white)

</div>

---

## 💡 O problema

A barbearia marcava todos os horários pelo WhatsApp, um a um. O dono perdia tempo respondendo mensagens, corria o risco de marcar dois clientes no mesmo horário e não tinha uma visão organizada da agenda, dos clientes, da equipe e do faturamento.

## ✅ A solução

Um sistema web completo, **em produção e usado no dia a dia da barbearia**:

- o **cliente** agenda sozinho pelo celular e só vê horários realmente livres;
- o **proprietário** e os **barbeiros** usam uma central de gestão em `/admin`, cada um com as permissões do seu papel;
- **todas as regras importantes são verificadas no banco** (Row Level Security e funções no Postgres), não só na tela.

---

## ✨ Funcionalidades

### Para o cliente
- Agendamento em **4 etapas**: serviço → profissional → data e horário → dados
- Calendário com **apenas horários livres**, considerando expediente, pausas, duração e serviços combinados
- **Link pessoal da reserva** para consultar, reagendar ou cancelar (`/reserva/:token`)
- Arquivo **.ics** para adicionar o horário ao calendário do celular
- Mensagens de **WhatsApp** geradas com os dados reais da reserva
- Layout **mobile-first**

### Central do proprietário (`/admin`)
- **Painel** com o que falta configurar e os números do dia
- **Agenda** por dia, semana e mês, com **atualização em tempo real** (Supabase Realtime)
- **Clientes** e **lista de espera**
- **Aviso de retorno** para clientes que estão há muito tempo sem voltar
- **Clube de assinatura** e **cupons de desconto**
- **Financeiro**, **relatório mensal** e **estoque**
- **Equipe**: convite de colaboradores por link, permissões por papel e limite de vagas
- **Remuneração** dos barbeiros (comissão) e tela de **ganhos** de cada um
- **Configurações**: horário de funcionamento, regras de antecedência, prazo de cancelamento e limite por telefone

### Papéis e segurança
- **Proprietário** vê tudo. **Barbeiro** vê só a própria agenda e os próprios ganhos, sem acesso ao financeiro.
- O acesso depende da tabela `staff`. Mesmo quem conseguir criar uma conta não acessa nada sem ser liberado.
- A chave `service_role` fica **só nas Edge Functions**, nunca no front-end.

---

## 📸 Telas

**Site da barbearia**

| Desktop | Celular |
|---|---|
| ![Site no desktop](./docs/desktop.jpg) | ![Site no celular](./docs/mobile.jpg) |

**Central do proprietário**

![Painel administrativo](./docs/painel.jpg)

| Equipe (desktop) | Equipe (celular) |
|---|---|
| ![Equipe no desktop](./docs/pc-1-equipe-inicial.png) | ![Equipe no celular](./docs/cel-equipe.png) |

> As telas de equipe foram geradas no **modo demonstração**, com dados de exemplo.

---

## 🛠️ Tecnologias

| Camada | Tecnologia |
|---|---|
| Front-end | React 19, TypeScript, TanStack Start / Router, TanStack Query |
| Estilo e UI | Tailwind CSS 4, Radix UI, componentes no padrão shadcn/ui |
| Banco e autenticação | Supabase: PostgreSQL, Auth, Row Level Security, Realtime |
| Back-end serverless | Supabase Edge Functions (Deno): convite de equipe e disparo de WhatsApp |
| Testes | Vitest (unidade), testes de banco em SQL com Postgres real e testes de concorrência |
| Deploy | Netlify (com cabeçalhos de segurança no `netlify.toml`) |

---

## 🧠 Desafios técnicos que resolvi

- **Nunca marcar dois clientes no mesmo horário.** A disponibilidade é calculada a partir do expediente de cada profissional, das pausas, da duração dos serviços (inclusive combinados) e do intervalo de limpeza. A validação final acontece **no banco**, e há testes de **concorrência** simulando reservas simultâneas.
- **Isolamento de dados por papel.** Políticas de RLS garantem que o barbeiro só enxergue o que é dele, mesmo chamando a API diretamente.
- **Convite de equipe com segurança.** Uma Edge Function cria o colaborador com `service_role`, e o banco confere de novo o proprietário e o limite de vagas.
- **Banco evoluindo sem perder dados.** São 13 migrações versionadas, com scripts de rollback e testes de atualização sobre dados antigos.
- **Modo demonstração.** Com `VITE_DEMO=1`, o sistema roda com um banco simulado no navegador, sem precisar do Supabase. É útil para demonstrar e testar.

---

## 🗂️ Estrutura

```
src/
  routes/        páginas (site, /agendar, /reserva/:token, /admin/*)
  components/    UI, identidade visual e animações
  lib/sys/       acesso ao banco, autenticação, realtime, regras de remuneração, modo demo
  config/        dados da barbearia, conteúdo e fotos
supabase/
  migrations/    esquema do banco, RLS e funções (em ordem)
  functions/     Edge Functions: team-invite e whatsapp-dispatch
tests/
  unit/          regras de negócio (Vitest)
  db/            testes de banco, isolamento e concorrência
  e2e/           fluxos completos
docs/            prints usados neste README
```

O guia completo de configuração, com as regras do banco, o WhatsApp e os testes, está em [SISTEMA.md](./SISTEMA.md).

---

## ⚙️ Como rodar localmente

```bash
# 1. Clone o repositório
git clone https://github.com/gustavopiresdev/Sistema-de-agendamento-Administrativo-.git
cd Sistema-de-agendamento-Administrativo-

# 2. Instale as dependências
npm install --legacy-peer-deps   # ou: bun install

# 3a. Rodar em modo demonstração (sem banco, com dados de exemplo)
VITE_DEMO=1 npm run dev

# 3b. Ou conectar ao seu próprio Supabase
cp .env.example .env              # preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
npm run dev

# Testes
npm test
```

---

## 🚀 Próximos passos

- [ ] Transformar em **SaaS multiempresa** com assinatura mensal, para barbeiros autônomos e barbearias com equipe
- [ ] Sinal antecipado via Pix (opcional por barbearia)

---

## 👨‍💻 Autor

**Gustavo Pires** — Desenvolvedor Full Stack · Barreirinhas-MA

Projeto desenvolvido para um cliente real, do levantamento de requisitos à entrega e ao suporte.

[![LinkedIn](https://img.shields.io/badge/LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/gustavopirescarneirodev)
[![GitHub](https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/gustavopiresdev)
