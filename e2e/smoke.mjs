/**
 * Teste de fumaça no navegador (Playwright) contra um servidor rodando com
 * os dados de demonstração (npm run demo:seed).
 *   BASE_URL=http://localhost:3000 node e2e/smoke.mjs
 */
import { createRequire } from "node:module";
// usa o Playwright instalado (local ou global via NODE_PATH)
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASS = "DemoLuna2026";
// o Lipe tem login próprio na demonstração (server/src/scripts/demo-seed.ts)
const LIPE = "lipe@demo";
const passwordFor = (email) => (email === LIPE ? "teste123" : PASS);
const forbidden = /\b(adm|admin|administrador|propriet[aá]rio|fundador|dono)\b/i;
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "✓" : "✗"} ${msg}`);
  if (!ok) failures++;
};

const browser = await chromium.launch();

async function login(email, viewport = { width: 1280, height: 860 }) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}/entrar`);
  await page.fill("input[type=email]", email);
  await page.fill("input[type=password]", passwordFor(email));
  await page.click("button.btn-primary");
  await page.waitForSelector(".hero .balance");
  return { ctx, page, errors };
}

// 1) Nenhuma tela mostra hierarquia — para ninguém, inclusive o Lipe
for (const email of [LIPE, "luciana@demo.luna"]) {
  const { ctx, page } = await login(email);
  let found = [];
  for (const path of ["/", "/movimentacoes", "/contas", "/metas", "/relatorios", "/configuracoes"]) {
    await page.goto(BASE + path);
    await page.waitForTimeout(900);
    const text = await page.locator("body").innerText();
    if (forbidden.test(text)) found.push(path);
  }
  check(found.length === 0, `${email}: nenhuma tela exibe ADM/administrador/dono ${found.join(",")}`);
  const hasPeople = await page.getByRole("heading", { name: "Pessoas da família" }).count();
  check(email.startsWith("lipe") ? hasPeople === 1 : hasPeople === 0, `${email}: área de pessoas ${hasPeople ? "visível" : "oculta"} conforme permissão interna`);
  // Integrações: todos veem "Seu WhatsApp" e "Orçamentos"; OpenBot e cartão só quem gerencia
  const heading = (name) => page.getByRole("heading", { name, exact: true }).count();
  check((await heading("Seu WhatsApp")) === 1 && (await heading("Orçamentos")) === 1, `${email}: "Seu WhatsApp" e "Orçamentos" visíveis`);
  const manage = (await heading("OpenBot")) + (await heading("Cartões e fatura"));
  check(email.startsWith("lipe") ? manage === 2 : manage === 0, `${email}: OpenBot/cartões ${manage ? "visíveis" : "ocultos"} conforme permissão interna`);
  await ctx.close();
}

// 2) Cadastro, edição e exclusão pelo formulário
{
  const { ctx, page, errors } = await login("joao@demo.luna");
  await page.goto(`${BASE}/movimentacoes`);
  await page.locator(".sidebar .btn-primary").click();
  await page.fill(".money-input input", "87,45");
  await page.fill("input[placeholder='Ex.: Supermercado']", "Teste E2E livraria");
  await page.selectOption(".modal select >> nth=0", { label: "Educação" });
  await page.click(".modal-foot .btn-primary");
  await page.waitForSelector(".toast");
  await page.fill("input[placeholder^='Pesquisar']", "livraria");
  await page.waitForTimeout(800);
  const row = page.locator(".list-item", { hasText: "Teste E2E livraria" });
  check((await row.count()) === 1, "despesa criada aparece na lista (busca)");
  check((await row.innerText()).includes("87,45"), "valor exibido corretamente");
  await row.click();
  await page.fill(".money-input input", "90,00");
  await page.click(".modal-foot .btn-primary");
  await page.waitForTimeout(900);
  check((await row.innerText()).includes("90,00"), "edição salva");
  await row.click();
  page.once("dialog", (d) => d.accept());
  await page.click(".modal-foot .btn-danger");
  await page.waitForTimeout(900);
  check((await row.count()) === 0, "exclusão remove da lista");
  check(errors.length === 0, `sem erros de JavaScript ${errors.join(" | ")}`);
  await ctx.close();
}

// 2b) Transferência entre contas pelo site (requer 2+ contas; cria a segunda se faltar)
{
  const { ctx, page, errors } = await login("joao@demo.luna");
  await page.goto(`${BASE}/configuracoes`);
  await page.waitForSelector("#contas");
  if (!(await page.getByRole("button", { name: "Transferir entre contas" }).count())) {
    await page.getByRole("button", { name: "Nova conta" }).click();
    await page.fill(".modal input[placeholder='Ex.: Nubank']", "Cofrinho E2E");
    await page.click(".modal-foot .btn-primary");
    await page.waitForTimeout(800);
  }
  await page.getByRole("button", { name: "Transferir entre contas" }).click();
  await page.fill(".modal .money-input input", "12,34");
  await page.click(".modal-foot .btn-primary");
  const ok = await page.getByText("Transferência registrada").waitFor({ timeout: 5000 }).then(() => true, () => false);
  check(ok, "transferência pelo site registrada");
  await page.waitForTimeout(600);
  check((await page.getByText("Transferências recentes").count()) === 1, "lista de transferências recentes aparece");
  check(errors.length === 0, `sem erros de JavaScript na transferência ${errors.join(" | ")}`);
  await ctx.close();
}

// 3) Responsividade: sem rolagem horizontal no celular
{
  const { ctx, page } = await login("luciana@demo.luna", { width: 375, height: 760 });
  for (const path of ["/", "/movimentacoes", "/contas", "/metas", "/relatorios", "/configuracoes"]) {
    await page.goto(BASE + path);
    await page.waitForTimeout(800);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 1, `375px ${path}: sem rolagem horizontal (${overflow}px)`);
  }
  check(await page.locator(".tabbar").isVisible(), "barra de navegação inferior visível no celular");
  await ctx.close();
}

// 4) App instalável (PWA): manifesto, service worker, atalho e tela sem internet
{
  const man = await fetch(`${BASE}/manifest.webmanifest`);
  check(man.ok && /manifest\+json/.test(man.headers.get("content-type") ?? ""), `manifesto servido como JSON de app (${man.headers.get("content-type")})`);
  const sw = await fetch(`${BASE}/sw.js`);
  check(sw.ok && /no-cache/.test(sw.headers.get("cache-control") ?? ""), "sw.js sempre revalidado (no-cache)");
  const { ctx, page, errors } = await login("luciana@demo.luna", { width: 390, height: 844 });
  const controlled = await page
    .waitForFunction(() => navigator.serviceWorker?.controller !== null, null, { timeout: 8000 })
    .then(() => true, () => false);
  if (!controlled) await page.reload(); // primeira visita: o SW assume na próxima navegação
  const ready = await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  check(ready, "service worker registrado e ativo");
  await page.goto(`${BASE}/?nova=despesa`);
  const form = await page.locator(".modal").waitFor({ timeout: 5000 }).then(() => true, () => false);
  check(form, "atalho do ícone (?nova=despesa) abre a nova despesa");
  check(!page.url().includes("nova="), "atalho limpa o endereço depois de abrir");
  await page.goto(`${BASE}/movimentacoes`);
  await page.waitForTimeout(800);
  const cachedUrls = await page.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url);
    return out;
  });
  check(cachedUrls.length > 0 && !cachedUrls.some((u) => u.includes("/api")), `cache só com arquivos do app, nada de /api (${cachedUrls.length} itens)`);
  await ctx.setOffline(true);
  await page.goto(`${BASE}/relatorios`).catch(() => {});
  const offline = await page.getByRole("heading", { name: "Sem internet" }).waitFor({ timeout: 5000 }).then(() => true, () => false);
  check(offline, "sem internet: aparece o aviso, sem dados guardados");
  await ctx.setOffline(false);
  check(errors.length === 0, `sem erros de JavaScript no app ${errors.join(" | ")}`);
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} falha(s)` : "\nTudo certo.");
process.exit(failures ? 1 : 0);
