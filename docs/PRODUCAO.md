# Colocar o Luna no ar para a família

Guia para usar o **site** com dados reais. O WhatsApp (OpenBot) é opcional e pode ficar desligado:
o site funciona sozinho.

Validado em 06/12/2026 com o build de produção (o mesmo do `Dockerfile`) e **Postgres 16 real**:
servidor sobe e aplica as migrações, primeiro acesso das 4 pessoas, login, link de uso único,
permissões entre pessoas, bloqueio após 5 senhas erradas, e2e 23/23, backup → restauração idênticos.

---

## 1. Railway (uma vez, uns 15 minutos)

1. Entre em **railway.com** com o GitHub. O plano tem mensalidade: confira o valor no site.
2. **New Project → Deploy from GitHub repo → LunaFinanceWeb**. Em *Settings* do serviço, escolha a branch
   que vai para a família (recomendado: `main`, depois de juntar as últimas mudanças nela).
3. No projeto: **+ New → Database → PostgreSQL**. Em *Backups* do Postgres, ligue o backup automático
   (se o seu plano oferecer).
4. No serviço do site → **Variables**:
   ```
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   ```
   É a única obrigatória. O endereço público e o modo produção são detectados sozinhos.
5. No serviço do site → **Settings → Networking → Generate Domain**.
6. Abra `https://<seu-domínio>/healthz`. O certo é `{"ok":true,"db":{"ok":true,...}}`.
   Se não abrir, veja os *Deploy Logs*: o servidor diz exatamente o que falta.

## 2. Primeiro acesso da família (do seu computador)

Precisa do projeto no seu PC (`npm install` já feito).

1. Copie `family.example.json` para `family.json` e coloque os **e-mails reais**.
   O `family.json` não vai para o GitHub (está no `.gitignore`).
2. No Railway, abra o **Postgres → Variables** e copie o valor de `DATABASE_PUBLIC_URL`.
3. No **PowerShell**, dentro da pasta do projeto:
   ```powershell
   $env:DATABASE_URL = "<cole o DATABASE_PUBLIC_URL>"
   $env:APP_URL = "https://<seu-domínio>"
   npm run family:setup -- --file family.json
   ```
   Saem 4 links de uso único, válidos por 72 h. Mande **cada link só para a pessoa certa**
   (mensagem privada). Ela abre o link e cria a própria senha (mínimo 10 caracteres).
   Se você esquecer o `APP_URL`, o comando para e avisa: sem ele os links não abririam no celular.
4. Feche o PowerShell depois: assim a senha do banco não fica na janela.

## 3. Dia a dia

| Situação | O que fazer |
|---|---|
| Alguém esqueceu a senha | O Lipe: **Configurações → Pessoas da família → Link de acesso** e manda para a pessoa |
| O Lipe esqueceu a senha | PowerShell (como no passo 2): `npm run family:reset-link -- --email lipe@...` |
| Pessoa nova | O Lipe: **Configurações → Pessoas da família → Adicionar pessoa** |
| Backup manual (1 vez por mês) | PowerShell com `DATABASE_URL` (passo 2): `npm run backup` → arquivo em `backups/`. Guarde fora do PC (contém dados financeiros) |
| Restaurar | Crie um Postgres **vazio**, aponte `DATABASE_URL` para ele e rode `npm run restore -- --file backups/<arquivo>.json --confirm` |
| Atualizar o site | Envie para a branch escolhida no passo 1.2: o Railway publica sozinho e as migrações rodam ao iniciar. Faça um backup antes |

O backup inclui pessoas, contas, categorias, lançamentos, recorrências, transferências, metas, orçamentos,
cartão, faturas pagas e vínculos do WhatsApp. Um teste automático impede que uma tabela nova fique de fora.

## 4. Conferência depois de publicar (10 minutos)

- [ ] `/healthz` responde `"ok":true`
- [ ] As 4 pessoas criaram a senha e entram no site (no celular também)
- [ ] Um gasto de teste lançado por uma pessoa aparece só para ela (e no resumo da família, conforme a permissão)
- [ ] Ninguém vê "ADM" ou "administrador" em nenhuma tela
- [ ] `npm run backup` do seu PC gera o arquivo
- [ ] Exclua os lançamentos de teste

## 5. O que fica para depois

- **WhatsApp (OpenBot):** deixe a integração **desligada** em Configurações → Integrações até o teste local
  passar (`integrations/openbot/SETUP.md`, Fase 2).
- **Recuperar senha por e-mail:** não existe; o caminho é o link gerado pelo Lipe (tabela acima).
- **`CRON_SECRET`:** só se a hospedagem "dormir". O Railway não dorme.
