/**
 * Backup lógico completo em JSON (funciona com qualquer Postgres, sem pg_dump).
 *   npm run backup                 → backups/luna-AAAA-MM-DD_HHMM.json
 *   npm run backup -- --out x.json
 * Guarde o arquivo em local seguro: ele contém dados financeiros e hashes de senha.
 */
import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { createBackup } from "../db/backup.js";
import { arg, withContext } from "./_cli.js";

const stamp = new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "");
const out = arg("out") ?? `backups/luna-${stamp}.json`;

await withContext(async (ctx) => {
  const backup = await createBackup(ctx.db);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(backup));
  try {
    chmodSync(out, 0o600);
  } catch {
    /* Windows */
  }
  const counts = Object.entries(backup.data).map(([k, v]) => `${k}: ${v.length}`).join(", ");
  console.log(`Backup salvo em ${out}\n${counts}`);
});
