/**
 * Backup lógico completo em JSON (qualquer Postgres, sem pg_dump) e restauração em banco vazio.
 * Usado por `npm run backup` / `npm run restore` e coberto por testes.
 *
 * Toda tabela criada nas migrações precisa estar em BACKUP_TABLES (dados que a família perderia)
 * ou em EPHEMERAL_TABLES (sessões, códigos e filas que se recriam sozinhos). Um teste garante isso:
 * tabela nova sem classificação faz a suíte falhar.
 */
import type { Db } from "./index.js";

/** Em ordem de dependência (chaves estrangeiras): quem é referenciado vem antes. */
export const BACKUP_TABLES = [
  "users", "accounts", "categories", "recurrences", "transactions", "transfers", "goals", "goal_contributions",
  "telegram_links", "notification_log", "audit_log",
  "integration_settings", "integration_credentials", "whatsapp_links", "integration_events",
  "budgets", "card_settings", "card_invoice_payments",
] as const;

/** Estado temporário: não entra no backup (sessões vencem, códigos expiram, filas se refazem). */
export const EPHEMERAL_TABLES = [
  "sessions", "auth_tokens",
  "telegram_link_codes", "telegram_updates", "telegram_link_attempts", "telegram_pending_actions",
  "telegram_conversations", "telegram_context",
  "whatsapp_link_codes", "integration_sessions", "integration_requests", "notification_queue",
] as const;

/** Tabelas que a migração já preenche com linhas padrão: o backup substitui essas linhas. */
const SEEDED_BY_MIGRATION = new Set(["categories", "integration_settings", "card_settings"]);

export interface Backup {
  app: "luna-finance";
  version: 1;
  schema: number;
  createdAt: string;
  data: Record<string, Record<string, unknown>[]>;
}

export async function createBackup(db: Db): Promise<Backup> {
  const data: Backup["data"] = {};
  for (const t of BACKUP_TABLES) {
    const { rows } = await db.query<Record<string, unknown>>(`SELECT * FROM ${t} ORDER BY 1`);
    data[t] = rows;
  }
  const { rows: mig } = await db.query<{ id: number }>("SELECT max(id) AS id FROM schema_migrations");
  return { app: "luna-finance", version: 1, schema: mig[0].id, createdAt: new Date().toISOString(), data };
}

/** Restaura num banco VAZIO (sem pessoas). Tudo numa transação: ou entra tudo, ou nada. */
export async function restoreBackup(db: Db, backup: Backup): Promise<Record<string, number>> {
  if (backup?.app !== "luna-finance") throw new Error("Arquivo não é um backup do Luna Finance");
  const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM users");
  if (rows[0].n > 0) throw new Error("O banco de destino já tem dados. Restaure em um banco vazio.");
  const counts: Record<string, number> = {};
  await db.tx(async (q) => {
    for (const t of BACKUP_TABLES) {
      const list = backup.data[t];
      // backup antigo sem esta tabela: mantém o que a migração criou
      if (!list) continue;
      if (SEEDED_BY_MIGRATION.has(t)) await q.query(`DELETE FROM ${t}`);
      const { rows: colInfo } = await q.query<{ column_name: string; data_type: string }>(
        "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1",
        [t],
      );
      const types = new Map(colInfo.map((c) => [c.column_name, c.data_type]));
      for (const row of list) {
        const cols = Object.keys(row).filter((c) => types.has(c)); // coluna removida desde o backup é ignorada
        const vals = cols.map((c) => {
          const v = row[c];
          // json/jsonb vão como texto JSON; listas (TEXT[]) vão como lista para o driver
          return v !== null && /^json/.test(types.get(c)!) ? JSON.stringify(v) : v;
        });
        await q.query(
          `INSERT INTO ${t} (${cols.map((c) => `"${c}"`).join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`,
          vals,
        );
      }
      counts[t] = list.length;
      // reposiciona o contador do id (só nas tabelas que têm coluna id com sequência)
      if (types.has("id")) {
        await q.query(
          `SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT max(id) FROM ${t}), 0) + 1, false)
            WHERE pg_get_serial_sequence('${t}', 'id') IS NOT NULL`,
        );
      }
    }
  });
  return counts;
}
