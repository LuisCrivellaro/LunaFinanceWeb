# AI Handoff — integração OpenBot + WhatsApp

> Arquivo de continuidade entre sessões. Atualize ao fim de cada etapa.

## Objetivo
Preparar o Luna Finance para um agente externo no OpenBot atender os 4 membros da família pelo WhatsApp.
Branch: `feat/openbot-whatsapp` (criada de `feat/cartoes-da-familia`, PR #1, porque usa o Wallet Stack).
**Não fazer merge na main.** Sessão anterior parou por limite de consumo (88% da janela de 5 h).

## Decisões técnicas
- **OpenBot (verificado na doc e no código):** app local/servidor que roda agentes de IA; WhatsApp por cliente
  não oficial (linked device). O remetente real (`authorId`) é da plataforma, mas quem chama a API é o agente —
  nada prova o remetente ao servidor; não há webhook de saída do OpenBot.
- **Autenticação em 3 camadas:** credencial (`Bearer lfo_…`, hash, escopos link/read/write/notifications,
  revogável) + vínculo do número (código de uso único gerado no site, ou admin) + **sessão por pessoa com PIN**
  (`X-Luna-Session`, conferida contra `X-Luna-Sender` a cada chamada; 5 erros = bloqueio 15 min).
- Escrita sempre por rascunho (`telegram_pending_actions.channel='whatsapp'`), versionado, 15 min, confirmação
  atômica. Executor: `server/src/channels/execute.ts`; parser, NLU, dados e rascunhos em `server/src/channels/`.
- Idempotência: `Idempotency-Key` obrigatório em POST (`integration_requests`) + `external_ref` nos rascunhos.
- Cartões/fatura: `card_settings`, `card_invoice_payments` (pagar fatura não cria despesa). Ciclo: fatura M =
  compras de [fechamento M−1, fechamento M).
- Orçamentos: `budgets` + `services/budgets.ts`. Fila de avisos: `notification_queue` (claim/ack, dedup).
- Sincronização do site: `GET /api/sync` + `useLiveSync()` (polling 20 s, invalida queries).

## Concluído (commits na branch)
- Migração 5; serviços `cards`, `budgets`, `channels/execute`; origem `whatsapp`.
- `server/src/integrations/phone.ts` e `integrations/openbot/{identity,operations,queries,router,openapi,overview}.ts`.
- `server/src/notifications/queue.ts` (+ gancho em `jobs.ts`).
- Rotas do site (`routes/api.ts`): `/cards`, `/cards/settings`, `/budgets`, `/sync`, `/me/whatsapp*`,
  `/integrations/openbot*` (painel, settings, credenciais, vínculo/PIN/sessões por pessoa, teste).
- Frontend: ícone WhatsApp em `pages/Transactions.tsx`; `useLiveSync` em `components/Layout.tsx`.
- Docs `integrations/openbot/`: AGENT_INSTRUCTIONS(.md/_SHORT.md), TOOLS.md, SETUP.md, TEST_CASES.md,
  `.env.example`, `openapi.json` (gerado por `npm run openbot:openapi`; teste garante sincronia).
- Testes: `server/test/openbot.test.ts` (38). Suíte completa: **239/239** (`npx vitest run --no-file-parallelism`).
  `npm run typecheck` OK, `npm run build` OK.

- **Frontend — Configurações → Integrações** (sessão de 26/11/2026): `web/src/pages/SettingsIntegrations.tsx`
  (`WhatsAppSection`, `OpenBotSection`, `CardsSettingsSection`, `BudgetsSection`), `Section` extraído para
  `web/src/components/SettingsSection.tsx`, helper `put` em `web/src/lib/api.ts`, links na navegação lateral
  (Integrações: Seu WhatsApp, OpenBot*; Finanças: Orçamentos, Cartões e fatura*; *só `manageMembers`), CSS
  `.integration-status`, `.list-item.ob-member`, `.list-item.budget-row` em `styles/pages.css`.
  Só usa rotas existentes; nenhuma mudança no backend.
- README (seção "Integração OpenBot/WhatsApp") e `docs/SEGURANCA.md` (seção "WhatsApp via OpenBot").
- `e2e/smoke.mjs`: verifica "Seu WhatsApp"/"Orçamentos" para todos e OpenBot/cartões só para quem gerencia.
- Verificação: `npm run typecheck` OK · `npx vitest run --no-file-parallelism` **239/239** · `npm run build` OK ·
  `npm run e2e` **23/23** (servidor `npm start` + PGlite com `db:migrate` + `demo:seed`). Fluxos exercitados no
  Chromium (Playwright): gerar código, definir PIN, ligar integração, criar credencial (chave exibida uma vez;
  `GET /health` com ela = 200), vincular número pelo painel, testar integração, criar orçamento, salvar cartão;
  login de não-gestor sem OpenBot/cartões; 375 px sem rolagem horizontal; zero erros de JS.

- Sessão de 27/11/2026: login demo do Lipe virou `lipe@demo` / `teste123` (demais: `DemoLuna2026`);
  `npm run demo:local` (scripts/demo-local.mjs) recria o banco de demo e sobe API + site num comando, conferindo
  as portas 3000/5173; **nova logo** (husky no círculo roxo) em `web/public/brand/`, usada pelo `LunaMark`
  (menu, topo no celular, login) e nos favicons; `luna.svg` removido. e2e 23/23.

- Sessão de 28/11/2026 — **Telegram removido "por enquanto"** (commits b24a311 + seguinte):
  - Lógica compartilhada com o WhatsApp movida para `server/src/channels/` (`parser.ts`, `nlu.ts`, `data.ts`,
    `pending.ts` — este último com os rascunhos, antes em `telegram/state.ts`).
  - Apagados: `server/src/telegram/*` (bot, api, vínculo, setup, throttle, respostas, formatação e assistente de
    IA), scripts `telegram-*`, testes do Telegram (telegram, bot-v3, menu), `docs/TELEGRAM.md`, a dependência
    `@anthropic-ai/sdk` e a config `TELEGRAM_*` / `ANTHROPIC_*` / `LUNA_AI_*`.
  - Agendador (`notifications/jobs.ts`) só gera recorrências e enfileira os avisos do WhatsApp (`queue.ts`).
  - Site: seção Telegram saiu; "Avisos no WhatsApp" (só atrasadas e resumo semanal, o que a fila respeita);
    chip das pessoas virou "WhatsApp". README, `docs/SEGURANCA.md` e `.env.example` atualizados.
  - **Decisão: o banco não muda.** As tabelas `telegram_*` continuam; `telegram_pending_actions` guarda os
    rascunhos do WhatsApp (nome histórico). Não criar migração para apagar/renomear. Backup/restore seguem
    listando `telegram_links`; `insights.ts` mantém o rótulo "Telegram" para lançamentos antigos.
    `docs/prompts/redesign-dark-premium.md` fica como está (histórico).
  - `TEST_CASES.md`: caso 32 virou "rascunho antigo de outro canal (Telegram, removido)"; caso 42 saiu.
  - Verificação: `npm run typecheck` OK · `npx vitest run --no-file-parallelism` **132/132** (5 arquivos;
    `openbot.test.ts` segue com 38) · `npm run build` OK · `npm run e2e` **23/23** (servidor isolado: `npm start`
    na porta 3100 com PGlite próprio + `db:migrate` + `demo:seed`, porque havia um `npm run dev` aberto na 3000/5173).
  - `git grep -i telegram` agora só acha: migrações, backup/restore, `insights.ts`, `channels/pending.ts`,
    `identity.ts`, `jobs.ts` e `SEGURANCA.md` (nome da tabela), o teste do rascunho antigo e estes docs.

- Sessão de 28/11/2026 (2) — **OpenBot conferido no código** (nightly-labs/openbot @ e828f4d):
  `openbot.request_api_key` existe (só não está no site); no WhatsApp quem responde é o **WhatsApp
  Orchestrator**, que vê `Author: nome (WhatsApp user <número>)` e repassa ao agente Luna por `send_message` —
  por isso o orquestrador deve pôr `Remetente WhatsApp: <número>` no início da tarefa (AGENT_INSTRUCTIONS
  ajustados). Modo "número pessoal" não serve (self-chat sem número; respostas saem como o dono). Bugs abertos
  #15279 (mensagens de contatos liberados não chegam) e #18303 (recebimento para após horas); #13868/#14599
  fechados. `SETUP.md` reescrito em Fase 1 (local, `http://localhost:3000`) e Fase 2 (Railway).

## Pendente (próximas etapas, nesta ordem)
1. Abrir PR de `feat/openbot-whatsapp` (base: `feat/cartoes-da-familia`, ou `main` depois do PR #1). **Sem merge na main.**
2. Teste ponta a ponta real com o OpenBot + WhatsApp (seguir `integrations/openbot/TEST_CASES.md`) — exige a
   instalação do OpenBot e um número; não é possível no container.
3. (Opcional) MCP: a doc do OpenBot não descreve config de MCP externo; integração oficial segue HTTP+OpenAPI.
4. (Opcional) Versão simplificada da logo para tamanhos ≤ 32 px (favicon); logo no cabeçalho do PDF de relatórios.

## Problemas conhecidos
- Vitest em paralelo no Windows às vezes derruba workers (0xC0000409, PGlite). Em série passa.
- Shell: heredocs grandes com aspas falham no Git Bash; grave scripts de edição em arquivo e rode com python.
- `playwright` não está no package.json nem global nesta máquina; o e2e roda com o pacote do cache do npx:
  `NODE_PATH=<npm-cache>/_npx/<hash>/node_modules` (navegadores já em `%LOCALAPPDATA%/ms-playwright`).
- `npm run demo:local` usa portas fixas (3000/5173) e recria `.data/luna`; com outro `npm run dev` aberto ele recusa.

## Próxima ação exata
Abrir o PR de `feat/openbot-whatsapp` (item 1) e, com o OpenBot instalado, rodar os cenários de
`integrations/openbot/TEST_CASES.md`. Para ver o app no computador do usuário (Windows): feche terminais antigos
do Luna, `git pull origin feat/openbot-whatsapp` e dê dois cliques em `iniciar-luna.cmd` (ou `npm run demo:local`):
instala dependências se faltarem, força PORT=3000/NODE_ENV=development/PGlite, espera a API e abre
http://localhost:5173 (`lipe@demo` / `teste123`). Com a API fora do ar, o login agora diz "Não foi possível falar
com o servidor" (antes: "Algo deu errado"). Proxy do Vite aponta para 127.0.0.1 (localhost→IPv6 no Windows).
