# Configurar o agente Luna no OpenBot e conectar o WhatsApp

Nada aqui exige desenvolvimento novo no Luna Finance. São duas fases:
**Fase 1** testa tudo no computador com o banco de demonstração; **Fase 2** coloca no ar (Railway) com os dados reais.

## O que foi verificado no OpenBot (nightly-labs/openbot, código e `docs/` em 28/11/2026)
- App desktop (Windows 10+ x64, macOS, Linux) ou servidor/Docker que roda agentes de IA pelas CLIs já
  logadas no computador (Claude Code, Codex…). Licença PolyForm Noncommercial (uso familiar ok).
- Agentes rodam com acesso total à máquina, sem pedir aprovação por ação, e todos sob o mesmo usuário do
  sistema. Use só a chave da integração (escopos mínimos) e, na Fase 2, um computador dedicado.
- **WhatsApp** (`docs/messaging.md`): aparelho conectado (Baileys, cliente não oficial), por QR code ou
  código de pareamento. O WhatsApp pode restringir números que pareçam automatizados; o aparelho cai após
  ~14 dias offline; mensagens com mais de 1 dia não são respondidas.
- **Quem responde no WhatsApp é o "WhatsApp Orchestrator"**, um agente que o OpenBot cria ao conectar o
  número. Ele responde coisas simples sozinho e repassa o resto a **um** agente da equipe com
  `send_message` (a resposta do agente volta pela mesma conversa). O agente Luna é esse colega.
- **Remetente:** para mensagens de outra pessoa, o prompt do orquestrador traz
  `Author: <nome> (WhatsApp user <número com país>)`; o número vem do protocolo do WhatsApp
  (`src/backend/messaging/whatsapp/whatsapp-events.ts`, `messaging-prompt.ts`), não do texto.
  O agente Luna **só recebe o número se o orquestrador o incluir na tarefa** — por isso o passo 2.4.
  Quem chama a API do Luna continua sendo um agente de IA: por isso o Luna exige, além da chave, a
  **sessão por pessoa aberta com PIN** (um número repassado errado não abre nada sem o PIN daquela pessoa).
- **Use um número só para o OpenBot.** No modo "meu número pessoal", só o seu "Message yourself" chega
  sem regra extra, esse chat **não traz o número do remetente**, e as respostas aos contatos aparecem como
  mensagens suas. No modo "número só para o OpenBot", quem não foi liberado recebe um código de 6 caracteres
  e o pedido aparece no OpenBot para aprovar.
- **Chave da API:** a ferramenta `openbot.request_api_key` existe (`src/backend/openbot-tools.ts`,
  `docs/architecture/skills-and-plugins.md`), mas não está documentada no site. Ela abre um formulário
  com um campo secreto e, com o Vault pronto, a opção "Save for": **All agents (Vault)** ou
  **Only this agent**. Sem Vault, a chave fica num arquivo sem criptografia em
  `<userData>/agent-api-keys/<agente>/<NOME>`. O agente recebe só o nome e o caminho, nunca o valor.
  Peça a chave **pelo chat do app** (o formulário é recusado em chats externos). "Only this agent" escolhe
  a quem o OpenBot entrega a chave; como todos os agentes rodam no mesmo usuário, outro agente ainda
  consegue ler o arquivo.
- Não há webhook de saída do OpenBot. Os avisos do Luna ficam numa fila que o agente busca
  (`/notifications/pending`) e entrega com `openbot.messaging_post`.
- **Bugs abertos do WhatsApp** (conferidos em 28/11/2026):
  [#15279](https://github.com/nightly-labs/openbot/issues/15279) mensagens de contatos liberados (inclusive
  +55) não chegam ao agente — marcado "sem contorno";
  [#18303](https://github.com/nightly-labs/openbot/issues/18303) depois de algumas horas as mensagens
  recebidas param de chegar, enquanto o envio continua funcionando.
  [#13868](https://github.com/nightly-labs/openbot/issues/13868) e
  [#14599](https://github.com/nightly-labs/openbot/issues/14599) (resposta não volta ao WhatsApp) estão
  fechados. Se a mensagem não chegar ao agente na Fase 1, confira estes dois antes de mexer no Luna.

## Antes de começar
- Um **número de WhatsApp só para a Luna** (outro chip/eSIM, num celular que possa ficar com o WhatsApp
  instalado para parear) e o seu celular pessoal para escrever para ele.
- Claude Code (ou outra CLI de agente) instalada e **logada** no computador — o OpenBot usa esse login.
- OpenBot desktop instalado a partir de [Releases](https://github.com/nightly-labs/openbot/releases)
  (`OpenBot-*-x64.exe`; o SmartScreen pode avisar).

## Fase 1 — teste local no Windows (banco de demonstração)
O OpenBot e o Luna rodam no mesmo computador, então a URL é `http://localhost:3000` (sem HTTPS).

### 1. Luna local
1. Feche qualquer `npm run dev` antigo do Luna (as portas 3000 e 5173 precisam estar livres).
2. Dois cliques em `iniciar-luna.cmd` (ou `npm run demo:local`). **Ele recria o banco de demonstração.**
3. Entre em http://localhost:5173 como `lipe@demo` / `teste123`.
4. **Configurações → Integrações → OpenBot**: ligue a integração, mantenha **"Exigir PIN" ligado** e
   **"Confirmação automática" desligada**, crie uma credencial (`link`, `read`, `write`, `notifications`)
   e **copie a chave `lfo_…`** (ela não aparece de novo).
5. **Configurações → Integrações → Seu WhatsApp**: defina o PIN (6–8 dígitos) e gere o código de
   vinculação para o **seu número pessoal** (vale 10 min, uso único). Para testar outra pessoa, entre com o
   login dela (`luciana@demo.luna` / `DemoLuna2026`…) e repita.
6. Clique em **Testar** no painel do OpenBot.

### 2. OpenBot
1. **Marketplace → Apps → WhatsApp → Link WhatsApp** → **A number only for OpenBot** → QR code (no
   celular da Luna: WhatsApp → Aparelhos conectados → Conectar aparelho). Escolha o modelo do WhatsApp
   Orchestrator e **Add agent**.
2. **Who can write**: adicione só o seu número pessoal (na Fase 2, os 4 da família). Pedidos de outros
   números: recuse.
3. Crie um agente **Luna**, título "Finanças da família (Luna Finance)", descrição
   "Assistente financeira da família: lança gastos e receitas e responde saldo, fatura, orçamento e metas
   pela API do Luna Finance. Recebe do WhatsApp Orchestrator as mensagens de dinheiro.", com
   `AGENT_INSTRUCTIONS.md` como instruções e `TOOLS.md` + `openapi.json` na pasta do agente.
   Use **Sonnet** (ou melhor) na Luna e no orquestrador: o Haiku não segue bem instruções longas.
4. Configure o orquestrador com os textos prontos de `integrations/openbot/orquestrador/`:
   **descrição** = `DESCRICAO.md` (1.393 caracteres; a descrição é a "missão" dele, limite 2.000) e
   **instruções** (`AGENTS.md` da pasta dele) = `INSTRUCOES.md`. Não apague a descrição sem pôr outra:
   sem ela o orquestrador para de repassar e responde sozinho (em 28/11 ele chegou a criar uma tabela
   `expenses` no próprio OpenBot). Pelo app: orquestrador → nome no topo → **Descrição** e **Sabe →
   Instruções → Editar**; ou peça ao agente geral com `openbot.update_profile`.
5. No chat do app com o agente **Luna**: peça para guardar a chave com `openbot.request_api_key`, nome
   `LUNA_OPENBOT_API_KEY`, "Only this agent", e cole a chave `lfo_…` no formulário (não na conversa).
   Diga também que `LUNA_API_URL=http://localhost:3000`.
6. Ainda no app, peça ao Luna: `GET http://localhost:3000/api/integrations/openbot/v1/health` com a chave.
   Deve dar 200, e o painel do Luna passa a mostrar "última chamada".

### 3. Teste pelo WhatsApp (do seu celular pessoal para o número da Luna)
1. "vincular K7M2Q9PX" (o código do passo 1.5) → `/links/claim`.
2. O PIN quando pedir → `/sessions`.
3. "Gastei 85 reais no restaurante" → resumo → "sim" → aparece no site em até ~20 s com o ícone do WhatsApp.
4. Siga os cenários 📱 de `TEST_CASES.md`. Confira no histórico do agente Luna que a tarefa chegou com
   `Remetente WhatsApp:` igual ao seu número.

## Fase 2 — no ar (Railway) com os dados reais
1. Publique o Luna com HTTPS e rode `npm run family:setup` para criar a família real (ver README).
2. Repita o passo 1.4–1.6 no site publicado; **Cartões e fatura**: titular (Luís Carlos), fechamento,
   vencimento e, se quiser, limite; cada pessoa cadastra o final do próprio cartão e faz o passo 1.5 na
   própria conta (ou quem gerencia a família vincula pelo painel).
3. No OpenBot: troque `LUNA_API_URL` pela URL pública, gere uma credencial nova no site publicado e
   guarde-a de novo com `request_api_key` (a da demonstração não vale lá). Adicione os 4 números em
   **Who can write**.
4. (Opcional) Avisos: rotina agendada (ex.: a cada 15 min) no agente Luna: "Busque
   `GET /notifications/pending`, entregue cada aviso ao número do destinatário com
   `openbot.messaging_post` e confirme com `/ack`."
5. Deixe o computador do OpenBot ligado: o aparelho cai depois de ~14 dias offline.

## Revogar acesso
- Uma pessoa: **Desvincular** (site) — corta sessões e rascunhos na hora.
- Todas as sessões: trocar o PIN, desligar a integração ou revogar a credencial.
- Número perdido/roubado: desvincule e redefina o PIN.

## O que depende da conexão real (não testado aqui)
- Pareamento do WhatsApp no OpenBot, entrega de mensagens e avisos, repasse do orquestrador ao agente
  Luna e o comportamento do modelo com as instruções.
- O que foi testado automaticamente no Luna está em `TEST_CASES.md`.
