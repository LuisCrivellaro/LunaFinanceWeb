/**
 * App instalável (PWA): manifesto, ícones e service worker.
 * O service worker roda aqui num ambiente simulado para provar que dados de /api nunca passam por ele.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const pub = resolve(__dirname, "../../web/public");

function pngSize(file: string) {
  const b = readFileSync(resolve(pub, file.replace(/^\//, "")));
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

describe("manifesto do app", () => {
  const m = JSON.parse(readFileSync(resolve(pub, "manifest.webmanifest"), "utf8"));

  it("abre em tela cheia, em português, a partir da raiz", () => {
    expect(m).toMatchObject({ name: "Luna Finance", short_name: "Luna", lang: "pt-BR", start_url: "/", scope: "/", display: "standalone" });
  });

  it("tem ícones 192 e 512 (normal e maskable) com o tamanho declarado", () => {
    for (const purpose of ["any", "maskable"]) {
      for (const size of [192, 512]) {
        const icon = m.icons.find((i: { purpose: string; sizes: string }) => i.purpose === purpose && i.sizes === `${size}x${size}`);
        expect(icon, `${purpose} ${size}`).toBeTruthy();
        expect(pngSize(icon.src)).toEqual({ w: size, h: size });
      }
    }
  });

  it("index.html aponta para o manifesto e o ícone do iPhone", () => {
    const html = readFileSync(resolve(pub, "../index.html"), "utf8");
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="apple-mobile-web-app-capable"');
  });
});

/* ---------- service worker num ambiente simulado ---------- */

const ORIGIN = "https://luna.example";
type Handler = (e: unknown) => void;

function loadSw(opts: { online: boolean; oldCaches?: string[] }) {
  const store = new Map<string, Map<string, Response>>();
  for (const k of opts.oldCaches ?? []) store.set(k, new Map());
  const network: string[] = [];
  const open = async (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const c = store.get(name)!;
    const key = (r: Request | string) => (typeof r === "string" ? new URL(r, ORIGIN).href : r.url);
    return {
      match: async (r: Request | string) => c.get(key(r))?.clone(),
      put: async (r: Request | string, res: Response) => void c.set(key(r), res),
      addAll: async (urls: string[]) => {
        for (const u of urls) c.set(key(u), new Response(`cached ${u}`, { status: 200 }));
      },
      keys: async () => [...c.keys()].map((u) => new Request(u)),
      delete: async (r: Request) => c.delete(r.url),
    };
  };
  const caches = {
    open,
    keys: async () => [...store.keys()],
    delete: async (k: string) => store.delete(k),
    match: async (r: Request | string) => {
      for (const name of store.keys()) {
        const hit = await (await open(name)).match(r);
        if (hit) return hit;
      }
      return undefined;
    },
  };
  const fetchFn = async (r: Request) => {
    network.push(r.url);
    if (!opts.online) throw new TypeError("Failed to fetch");
    // Response criada no Node tem type "default"; o navegador dá "basic" para a mesma origem
    const res = new Response(`net ${r.url}`, { status: 200 });
    Object.defineProperty(res, "type", { value: "basic" });
    return res;
  };
  const handlers: Record<string, Handler> = {};
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (t: string, h: Handler) => (handlers[t] = h),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  vm.runInNewContext(readFileSync(resolve(pub, "sw.js"), "utf8"), { self, caches, fetch: fetchFn, URL, Response, Request, Promise, console });

  async function lifecycle(type: "install" | "activate") {
    let p: Promise<unknown> = Promise.resolve();
    handlers[type]({ waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
  }
  /** Devolve a resposta do service worker, ou null se ele deixou o navegador seguir direto. */
  async function request(path: string, init: { method?: string; mode?: "navigate" | "cors" } = {}) {
    const req = new Request(new URL(path, ORIGIN), { method: init.method ?? "GET" });
    Object.defineProperty(req, "mode", { value: init.mode ?? "cors" });
    let out: Promise<Response> | null = null;
    handlers.fetch({ request: req, respondWith: (r: Promise<Response>) => (out = r) });
    return out ? await out : null;
  }
  return { store, network, lifecycle, request };
}

describe("service worker", () => {
  it("nunca toca em /api (nem leitura, nem gravação) e não guarda nada dela", async () => {
    const sw = loadSw({ online: true });
    await sw.lifecycle("install");
    expect(await sw.request("/api/me")).toBeNull();
    expect(await sw.request("/api/transactions?view=me")).toBeNull();
    expect(await sw.request("/api/transactions", { method: "POST" })).toBeNull();
    expect(await sw.request("/healthz")).toBeNull();
    const cached = [...sw.store.values()].flatMap((c) => [...c.keys()]);
    expect(cached.some((u) => u.includes("/api"))).toBe(false);
  });

  it("ignora outros sites", async () => {
    const sw = loadSw({ online: true });
    expect(await sw.request("https://outro.site/x.js")).toBeNull();
  });

  it("páginas vêm sempre da rede (atualização aparece na hora) e não são guardadas", async () => {
    const sw = loadSw({ online: true });
    await sw.lifecycle("install");
    const res = await sw.request("/movimentacoes", { mode: "navigate" });
    expect(await res!.text()).toBe(`net ${ORIGIN}/movimentacoes`);
    const cached = [...sw.store.values()].flatMap((c) => [...c.keys()]);
    expect(cached).not.toContain(`${ORIGIN}/movimentacoes`);
  });

  it("sem internet, a página mostra o aviso offline", async () => {
    const sw = loadSw({ online: false });
    await sw.lifecycle("install");
    const res = await sw.request("/", { mode: "navigate" });
    expect(await res!.text()).toBe("cached /offline.html");
  });

  it("guarda arquivos do app (código, ícones) e reaproveita sem ir à rede", async () => {
    const sw = loadSw({ online: true });
    const first = await sw.request("/assets/index-abc123.js");
    expect(first!.status).toBe(200);
    const before = sw.network.length;
    await sw.request("/assets/index-abc123.js");
    expect(sw.network.length).toBe(before);
  });

  it("versão nova apaga caches antigos", async () => {
    const sw = loadSw({ online: true, oldCaches: ["luna-v0-static", "outra-coisa"] });
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    expect([...sw.store.keys()].every((k) => k.startsWith("luna-v1-"))).toBe(true);
  });
});
