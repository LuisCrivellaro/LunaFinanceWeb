/**
 * Backup e restauração: nenhum dado da família pode ficar de fora.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BACKUP_TABLES, EPHEMERAL_TABLES, createBackup, restoreBackup, type Backup } from "../src/db/backup.js";
import { createDb, type Db } from "../src/db/index.js";
import { migrate } from "../src/db/migrate.js";
import { setupTestApp, type TestApp } from "./helpers.js";

let t: TestApp;
let backup: Backup;

async function emptyDb(): Promise<Db> {
  const db = await createDb("pglite://memory");
  await migrate(db, () => {});
  return db;
}

beforeAll(async () => {
  t = await setupTestApp();
  const lu = await t.as("luciana");
  const r = await lu.post("/api/transactions").send({ kind: "expense", amountCents: 12345, description: "Mercado", date: "2026-11-10", status: "paid" });
  expect(r.status).toBeLessThan(300);
  const { luciana, lipe } = t.ids;
  await t.db.query("UPDATE card_settings SET holder_user_id = $1, closing_day = 5, due_day = 12, limit_cents = 2000000, updated_by = $1", [lipe]);
  await t.db.query("INSERT INTO card_invoice_payments (invoice_month, amount_cents, paid_at, paid_by) VALUES ('2026-10', 456789, '2026-10-12', $1)", [lipe]);
  await t.db.query("INSERT INTO budgets (scope, owner_id, amount_cents, created_by) VALUES ('individual', $1, 80000, $1)", [luciana]);
  await t.db.query("UPDATE integration_settings SET enabled = TRUE WHERE provider = 'openbot'");
  await t.db.query(
    "INSERT INTO integration_credentials (name, key_hash, key_prefix, scopes, created_by) VALUES ('OpenBot', 'hash-x', 'lfo_ab', $1, $2)",
    [["link", "read", "write"], lipe],
  );
  await t.db.query("INSERT INTO whatsapp_links (user_id, phone_e164, linked_via) VALUES ($1, '+5511999990000', 'code')", [luciana]);
  backup = await createBackup(t.db);
});
afterAll(async () => {
  await t.close();
});

describe("backup", () => {
  it("toda tabela do banco está classificada: vai no backup ou é temporária", async () => {
    const { rows } = await t.db.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' AND table_name <> 'schema_migrations'",
    );
    const known = new Set<string>([...BACKUP_TABLES, ...EPHEMERAL_TABLES]);
    const unclassified = rows.map((r) => r.table_name).filter((n) => !known.has(n));
    expect(unclassified, "tabela nova: inclua em BACKUP_TABLES ou EPHEMERAL_TABLES (server/src/db/backup.ts)").toEqual([]);
    for (const n of known) expect(rows.some((r) => r.table_name === n), `tabela ${n} não existe mais`).toBe(true);
  });

  it("restaura tudo num banco vazio: lançamentos, cartão, fatura paga, orçamentos e WhatsApp", async () => {
    const db = await emptyDb();
    try {
      const counts = await restoreBackup(db, JSON.parse(JSON.stringify(backup)) as Backup); // como lido do arquivo
      for (const tbl of BACKUP_TABLES) {
        const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${tbl}`);
        expect(rows[0].n, tbl).toBe(backup.data[tbl].length);
        expect(counts[tbl], tbl).toBe(backup.data[tbl].length);
      }
      const pay = await db.query<{ amount_cents: number }>("SELECT amount_cents FROM card_invoice_payments WHERE invoice_month = '2026-10'");
      expect(pay.rows[0].amount_cents).toBe(456789);
      const card = await db.query<{ closing_day: number; limit_cents: number }>("SELECT closing_day, limit_cents FROM card_settings");
      expect(card.rows).toEqual([{ closing_day: 5, limit_cents: 2000000 }]);
      const cred = await db.query<{ scopes: string[] }>("SELECT scopes FROM integration_credentials");
      expect(cred.rows[0].scopes).toEqual(["link", "read", "write"]);
      const tx = await db.query<{ amount_cents: number }>("SELECT amount_cents FROM transactions WHERE description = 'Mercado'");
      expect(tx.rows[0].amount_cents).toBe(12345);
      // contadores de id reposicionados: inserir depois da restauração não colide
      await db.query("INSERT INTO budgets (scope, amount_cents, created_by) VALUES ('family', 5000, $1)", [t.ids.lipe]);
      await db.query("INSERT INTO card_invoice_payments (invoice_month, amount_cents, paid_at, paid_by) VALUES ('2026-11', 1, '2026-11-12', $1)", [t.ids.lipe]);
    } finally {
      await db.close();
    }
  });

  it("recusa banco que já tem pessoas e não grava nada pela metade", async () => {
    await expect(restoreBackup(t.db, backup)).rejects.toThrow(/já tem dados/);
    const db = await emptyDb();
    try {
      const broken = JSON.parse(JSON.stringify(backup)) as Backup;
      broken.data.card_invoice_payments = [{ ...broken.data.card_invoice_payments[0], paid_by: 999999 }]; // viola chave estrangeira
      await expect(restoreBackup(db, broken)).rejects.toThrow();
      const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM users");
      expect(rows[0].n).toBe(0);
    } finally {
      await db.close();
    }
  });

  it("backup antigo (sem as tabelas novas) ainda restaura e mantém o padrão do cartão", async () => {
    const db = await emptyDb();
    try {
      const old = JSON.parse(JSON.stringify(backup)) as Backup;
      for (const tbl of ["integration_settings", "integration_credentials", "whatsapp_links", "integration_events", "budgets", "card_settings", "card_invoice_payments"]) {
        delete old.data[tbl];
      }
      await restoreBackup(db, old);
      const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM card_settings");
      expect(rows[0].n).toBe(1);
      const users = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM users");
      expect(users.rows[0].n).toBe(backup.data.users.length);
    } finally {
      await db.close();
    }
  });
});

describe("links de primeiro acesso pelo terminal", () => {
  it("recusa APP_URL local quando o banco é remoto; aceita em desenvolvimento", async () => {
    const { assertPublicLinks } = await import("../src/scripts/_cli.js");
    const remote = "postgresql://u:p@monorail.proxy.rlwy.net:41234/railway";
    expect(() => assertPublicLinks({ appUrl: "http://localhost:5173", databaseUrl: remote })).toThrow(/APP_URL/);
    expect(() => assertPublicLinks({ appUrl: "https://luna.up.railway.app", databaseUrl: remote })).not.toThrow();
    expect(() => assertPublicLinks({ appUrl: "http://localhost:5173", databaseUrl: "postgresql://u:p@127.0.0.1:5432/luna" })).not.toThrow();
    expect(() => assertPublicLinks({ appUrl: "http://localhost:5173", databaseUrl: "pglite://.data/luna" })).not.toThrow();
  });
});
