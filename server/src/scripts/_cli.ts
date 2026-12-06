import { loadConfig } from "../config.js";
import { createContext } from "../bootstrap.js";

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0) return process.argv[i + 1];
  const pref = process.argv.find((a) => a.startsWith(`--${name}=`));
  return pref?.slice(name.length + 3);
}

export function flag(name: string) {
  return process.argv.includes(`--${name}`);
}

/**
 * Links de acesso usam APP_URL. Rodando do seu computador contra o banco de produção, sem APP_URL,
 * o link sairia como http://localhost:5173 — inútil no celular da família. Aqui isso vira erro.
 */
export function assertPublicLinks(cfg: { appUrl: string; databaseUrl: string }) {
  const remoteDb = /^postgres(ql)?:\/\//.test(cfg.databaseUrl) && !/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(cfg.databaseUrl);
  if (remoteDb && !cfg.appUrl.startsWith("https://")) {
    throw new Error(
      `APP_URL está como "${cfg.appUrl}", mas o banco é remoto. Os links não abririam para a família.\n` +
        "Defina APP_URL com o endereço público do site (ex.: APP_URL=https://seu-app.up.railway.app) e rode de novo.",
    );
  }
}

export async function withContext<T>(fn: (ctx: Awaited<ReturnType<typeof createContext>>) => Promise<T>) {
  const ctx = await createContext({ ...loadConfig(), schedulerEnabled: false });
  try {
    return await fn(ctx);
  } finally {
    await ctx.db.close();
  }
}
