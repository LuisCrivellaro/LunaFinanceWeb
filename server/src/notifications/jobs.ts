/**
 * Agendador: gera lançamentos recorrentes, enfileira os avisos do WhatsApp
 * (a entrega é feita pelo OpenBot, que busca a fila — ver queue.ts) e limpa
 * dados temporários. Rodar várias vezes é seguro: a fila tem deduplicação.
 */
import type { AppContext } from "../context.js";
import { now } from "../lib/clock.js";
import { generateAllRecurrences } from "../services/transactions.js";
import { enqueueChannelNotifications } from "./queue.js";

/** Ponto de entrada chamado pelo agendador interno ou por /api/cron/run. */
export async function runScheduledJobs(ctx: AppContext, opts: { force?: boolean } = {}) {
  const result: Record<string, number> = {};
  result.recurrences = await generateAllRecurrences(ctx.db);
  // fila do WhatsApp (OpenBot): só enfileira; a entrega é feita pelo OpenBot
  try {
    const queued = await enqueueChannelNotifications(ctx, opts);
    result.whatsappQueued = Object.values(queued).reduce((s, n) => s + n, 0);
  } catch (err) {
    ctx.log.warn("fila_whatsapp.falhou", { err: (err as Error).message.slice(0, 160) });
  }
  // limpeza de dados temporários
  await ctx.db.query("UPDATE telegram_pending_actions SET status = 'expired' WHERE status = 'pending' AND expires_at < $1", [now()]);
  await ctx.db.query("DELETE FROM integration_requests WHERE created_at < $1", [new Date(now().getTime() - 7 * 86400000)]);
  await ctx.db.query("DELETE FROM sessions WHERE expires_at < $1", [now()]);
  return result;
}

export function startScheduler(ctx: AppContext, intervalMs = 10 * 60000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const r = await runScheduledJobs(ctx);
      if (Object.values(r).some((v) => v > 0)) ctx.log.info("agendador.rodada", r);
    } catch (err) {
      ctx.log.error("agendador.erro", { err: (err as Error).message });
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  setTimeout(tick, 5000).unref();
  return () => clearInterval(timer);
}
