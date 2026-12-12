/**
 * Restaura um backup JSON em um banco VAZIO (segurança: nunca sobrescreve dados).
 *   npm run restore -- --file backups/luna-....json --confirm
 * Para restaurar por cima de um banco existente, crie um banco novo, aponte
 * DATABASE_URL para ele e rode este comando.
 */
import { readFileSync } from "node:fs";
import { restoreBackup, type Backup } from "../db/backup.js";
import { arg, flag, withContext } from "./_cli.js";

const file = arg("file");
if (!file) throw new Error("Use --file caminho/do/backup.json");
if (!flag("confirm")) throw new Error("Adicione --confirm para confirmar a restauração.");
const backup = JSON.parse(readFileSync(file, "utf8")) as Backup;

await withContext(async (ctx) => {
  const counts = await restoreBackup(ctx.db, backup);
  console.log("Restauração concluída.\n" + Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(", "));
});
