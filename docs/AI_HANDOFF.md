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

- Sessão de 28/11/2026 (3) — **primeiro teste real pelo WhatsApp falhou** e foi diagnosticado:
  o Luna não recebeu nada (nenhum lançamento `source='whatsapp'`, sem sessão aberta). A descrição do
  WhatsApp Orchestrator tinha sido trocada por uma frase só; sem a missão de repassar, ele respondeu sozinho e
  criou a tabela `expenses` no OpenBot (`~/OpenBot/Shared/Data/agent-data.db`, dono = orquestrador) com 2 linhas
  de teste. A regra de repasse tinha ido parar na descrição da Luna. Agentes estavam no Haiku.
  Correção: textos prontos em `integrations/openbot/orquestrador/` (`DESCRICAO.md` 1.393/2.000 caracteres,
  `INSTRUCOES.md` = AGENTS.md dele), formato da tarefa (`Remetente WhatsApp:` / `Id da mensagem:` /
  `Mensagem:` / `Última resposta da Luna:`), respostas da Luna em mini resumo (seção "Como responder"),
  Sonnet recomendado. O usuário recebeu um prompt para aplicar tudo com `openbot.update_profile` pelo agente
  geral (LunaFinanceBOT) e para apagar a tabela `expenses`. **Ainda não confirmado se funcionou.**
  Diagnóstico no PC do usuário (só leitura): agentes em `%APPDATA%/OpenBot/openbot.db`
  (`projection_agents.agent_json`), pastas em `~/OpenBot/Agents/<id>/` (AGENTS.md = instruções).

- 29/11: **formatação das respostas no servidor.** O usuário relatou que o WhatsApp não vinha no formato
  combinado (a IA do OpenBot montava o texto livremente). Agora `/drafts/*`, `confirm` e `cancel` devolvem
  `whatsappText` (gerado por `server/src/integrations/openbot/whatsapp-text.ts`, testado em `openbot.test.ts`)
  e as instruções mandam repassar exatamente esse texto. Consultas (/summary etc.) ainda são formatadas pelo
  agente — próximo passo, se o usuário quiser. O usuário precisa colar o `AGENT_INSTRUCTIONS.md` novo no agente Luna.

- 06/12: **auditoria de produção (site com dados reais, sem OpenBot)** — guia novo `docs/PRODUCAO.md`.
  Validado com o build de produção (igual ao Dockerfile: build + `npm prune --omit=dev`) e **Postgres 16 real**
  (antes só PGlite): migrações 1–5, `/healthz`, `family:setup` + `definir-senha` das 4 pessoas no navegador,
  link de uso único recusado na 2ª vez, nenhuma tela com ADM, `e2e` **23/23** com Postgres, isolamento
  (Luciana editar/excluir do João = 403), CSRF sem `x-luna-client` = 403, 6ª senha errada = 429,
  nenhuma resposta da API com `role`, CSP/HSTS ok, `trust proxy` = 1, OpenBot desligado por padrão (401 sem
  chave), `npm audit --omit=dev` = 0.
  **Bug corrigido:** o backup ignorava `budgets`, `card_settings`, `card_invoice_payments`, `whatsapp_links`,
  `integration_*` (restaurar perdia faturas pagas e orçamentos) e a restauração quebraria a lista `scopes`
  (TEXT[]). Lógica movida para `server/src/db/backup.ts` (`BACKUP_TABLES`/`EPHEMERAL_TABLES`), testes em
  `server/test/backup.test.ts` (toda tabela precisa estar classificada; ida e volta; backup antigo; banco não
  vazio). **Trava nova:** `family:setup` e `family:reset-link` recusam banco remoto com `APP_URL` local
  (links sairiam como localhost).

- 06/12: **app no celular (PWA)** — o site instala como app (ícone na tela inicial, tela cheia), sem loja.
  `web/public/manifest.webmanifest` (ícones 192/512 normal + maskable em `web/public/brand/icon-*.png`,
  atalhos `/?nova=despesa`, `/?nova=receita`, `/movimentacoes`), `web/public/sw.js` (cache só de `/assets`,
  `/brand`, `/fonts` e `/offline.html`; **nunca** intercepta `/api` nem `/healthz`; páginas sempre da rede →
  atualização aparece na hora; sem internet → `offline.html`), `web/src/lib/pwa.ts` (registra o SW só no build
  de produção; botão "Instalar app"), seção **Configurações → Instalar no celular** (passos do iPhone/Android),
  `theme-color` acompanha o tema, servidor manda `no-cache` em `sw.js`/manifesto/offline. Mudou `sw.js`?
  Troque `VERSION` lá dentro. Testes: `server/test/pwa.test.ts` (roda o SW simulado: /api nunca passa por ele)
  + 8 verificações novas no e2e (SW ativo, atalho, cache sem /api, tela offline). Chrome:
  `Page.getInstallabilityErrors` = nenhum erro. Futuro app de loja: empacotar este mesmo site (TWA no Android /
  Capacitor) sem reescrever.

## Pendente (próximas etapas, nesta ordem)
Decisão do usuário (28/11/2026): **só teste local por enquanto; Fase 2 (Railway, dados reais) fica para depois.**
O PR #2 (`feat/openbot-whatsapp` → `main`) já foi mergeado em 28/11 às 14:35, com o commit WIP do Telegram;
os commits a partir de 539a8f2 ainda não estão na `main`.
1. Confirmar com o usuário que o orquestrador agora repassa à Luna: lançamento aparece no site com ícone do
   WhatsApp e `source='whatsapp'`; resposta no formato de `AGENT_INSTRUCTIONS.md` → "Como responder".
2. Rodar os cenários 📱 de `TEST_CASES.md` (checklist no prompt `docs/prompts/continuar-projeto.md`).
3. ✅ (29/11) `iniciar-luna.cmd` / `demo:local` agora MANTÉM o banco (credencial, vínculos e PINs continuam);
   só cria a demo se `.data/luna` não existir. Recomeçar do zero: `npm run demo:reset` ou `iniciar-luna.cmd reset`.
4. Registrar os resultados em `TEST_CASES.md` e corrigir o que falhar.
5. Novo PR para a `main` — **só quando o usuário pedir**.
6. (Opcional) Avisos pelo WhatsApp (rotina no OpenBot); logo ≤ 32 px e no PDF de relatórios; Fase 2.

## Problemas conhecidos
- Vitest em paralelo no Windows às vezes derruba workers (0xC0000409, PGlite). Em série passa.
- Shell: heredocs grandes com aspas falham no Git Bash; grave scripts de edição em arquivo e rode com python.
- `playwright` não está no package.json nem global nesta máquina; o e2e roda com o pacote do cache do npx:
  `NODE_PATH=<npm-cache>/_npx/<hash>/node_modules` (navegadores já em `%LOCALAPPDATA%/ms-playwright`).
- `npm run demo:local` usa portas fixas (3000/5173) e mantém `.data/luna` (`demo:reset` recria); com outro `npm run dev` aberto ele recusa.

## Próxima ação exata
Perguntar ao usuário o resultado de "gastei 85 reais no restaurante" depois de aplicar os textos do orquestrador.
Se ainda falhar, ler (somente leitura) `projection_agents` em `%APPDATA%/OpenBot/openbot.db` e
`~/OpenBot/Agents/<id>/AGENTS.md` para ver a descrição/instruções reais de cada agente, e conferir no Luna
(`GET /api/integrations/openbot` logado como `lipe@demo`, cabeçalho `x-luna-client: web` nos POST) a
"última chamada" da credencial e as sessões. Detalhes de como subir o app: `README.md` e `iniciar-luna.cmd`
(`lipe@demo` / `teste123`; os outros perfis `DemoLuna2026`).
