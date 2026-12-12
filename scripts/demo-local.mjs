/**
 * Um comando para ver o Luna rodando no seu computador (Windows, macOS ou Linux):
 *   npm run demo:local        (no Windows também: dois cliques em iniciar-luna.cmd)
 *
 * Apaga o banco local de demonstração (.data), recria a família fictícia,
 * sobe API (porta 3000) + site (porta 5173), espera os dois responderem e
 * abre o navegador. Login: lipe@demo / teste123 — os outros perfis usam DemoLuna2026.
 *
 * Força um ambiente de desenvolvimento previsível: variáveis do sistema como
 * PORT, NODE_ENV ou DATABASE_URL (que têm prioridade sobre o .env) não podem
 * desviar a API para outra porta ou outro banco.
 */
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import net from "node:net";

const API = "http://127.0.0.1:3000";
const WEB = "http://localhost:5173";
const env = { ...process.env, NODE_ENV: "development", PORT: "3000", DATABASE_URL: "pglite://.data/luna", APP_URL: WEB };

const step = (msg) => console.log(`\n▶ ${msg}`);
const fail = (msg) => {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
};
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: true, env });
  if (r.status !== 0) fail(`"${cmd} ${args.join(" ")}" falhou (veja a mensagem acima).`);
};
const portFree = (port) =>
  new Promise((resolve) => {
    const srv = net.createServer().once("error", () => resolve(false)).once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port);
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, seconds) {
  for (let i = 0; i < seconds; i++) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return true;
    } catch {
      /* ainda subindo */
    }
    await sleep(1000);
  }
  return false;
}
function openBrowser(url) {
  const [cmd, args] =
    process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch {
    /* sem navegador: o endereço já foi impresso */
  }
}

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20 || (major === 20 && minor < 11)) {
  fail(`Seu Node.js é ${process.versions.node}; o Luna precisa da versão 20.11 ou mais nova.
  Instale a versão LTS em https://nodejs.org, feche este terminal, abra outro e rode de novo.`);
}

step("Conferindo as portas 3000 (API) e 5173 (site)");
for (const port of [3000, 5173]) {
  if (!(await portFree(port))) {
    fail(`A porta ${port} já está em uso — provavelmente um "npm run dev" antigo ainda aberto.
  Feche os outros terminais do Luna (ou reinicie o computador) e rode de novo.`);
  }
}

if (!existsSync("node_modules/.bin/tsx") && !existsSync("node_modules/.bin/tsx.cmd")) {
  step("Instalando as dependências (só na primeira vez, pode levar alguns minutos)");
  run("npm", ["install"]);
}

if (!existsSync(".env")) {
  step("Criando .env a partir do .env.example");
  copyFileSync(".env.example", ".env");
}

// Por padrão MANTÉM o banco: credencial do OpenBot, vínculos e PINs continuam valendo.
// Para recomeçar do zero: npm run demo:reset (ou iniciar-luna.cmd reset).
const reset = process.argv.includes("--reset");
const fresh = reset || !existsSync(".data/luna");
if (reset) {
  step("Apagando o banco local de demonstração (.data)");
  try {
    rmSync(".data", { recursive: true, force: true });
  } catch (e) {
    fail(`Não consegui apagar a pasta .data (${e.code ?? e.message}). Feche qualquer "npm run dev" aberto e tente de novo.`);
  }
}

step("Atualizando as tabelas");
run("npm", ["run", "db:migrate"]);
if (fresh) {
  step("Criando a família de demonstração");
  run("npm", ["run", "demo:seed"]);
} else {
  step("Mantendo seus dados (chave do OpenBot, vínculos e PINs). Para recomeçar do zero: npm run demo:reset");
}

step("Subindo API (3000) e site (5173). Para parar: Ctrl+C");
const dev = spawn("npm", ["run", "dev"], { stdio: "inherit", shell: true, env });
dev.on("exit", (code) => process.exit(code ?? 0));

const apiOk = await waitFor(`${API}/api/health/me`, 90);
const webOk = apiOk && (await waitFor(WEB, 60));
if (!apiOk) {
  console.error(`\n✗ A API (porta 3000) não respondeu. O motivo está nas linhas que começam com [api] acima.
  Sem a API, o login mostra "Não foi possível falar com o servidor".\n`);
} else if (!webOk) {
  console.error("\n✗ O site (porta 5173) não respondeu. Veja as linhas que começam com [web] acima.\n");
} else {
  console.log(`\n✓ Pronto! Abrindo ${WEB}\n  Login: lipe@demo  /  senha: teste123\n  Para parar: Ctrl+C\n`);
  openBrowser(WEB);
}
