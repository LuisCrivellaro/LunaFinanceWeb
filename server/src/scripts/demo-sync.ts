/**
 * Mantém o banco LOCAL de demonstração em dia com os logins atuais, sem apagar nada.
 * Roda sozinho antes da API em `npm run dev` (dev:api).
 *
 * Só age num banco PGlite que seja a demonstração (tem luciana@demo.luna) e
 * nunca em produção nem em Postgres. Hoje:
 *   - Lipe criado pela demo antiga (lipe@demo.luna / DemoLuna2026) → lipe@demo / teste123;
 *   - destrava a conta do Lipe se ficou bloqueada por senhas erradas.
 * Qualquer falha aqui é ignorada: nunca impede a API de subir.
 */
import { hashPassword } from "../lib/crypto.js";
import { withContext } from "./_cli.js";

const LIPE = "lipe@demo";

try {
  if (process.env.NODE_ENV !== "production") {
    await withContext(async ({ db }) => {
      if (db.driver !== "pglite") return;
      const { rows: demo } = await db.query("SELECT 1 FROM users WHERE lower(email) = 'luciana@demo.luna'");
      if (!demo[0]) return;
      const { rows: old } = await db.query<{ id: number }>("SELECT id FROM users WHERE lower(email) = 'lipe@demo.luna'");
      const { rows: cur } = await db.query<{ id: number; locked: boolean }>(
        "SELECT id, (locked_until IS NOT NULL AND locked_until > now()) OR failed_logins > 0 AS locked FROM users WHERE lower(email) = $1",
        [LIPE],
      );
      if (old[0] && !cur[0]) {
        await db.query("UPDATE users SET email = $2, password_hash = $3, failed_logins = 0, locked_until = NULL WHERE id = $1", [
          old[0].id, LIPE, await hashPassword("teste123"),
        ]);
        console.log("[demo] Conta do Lipe atualizada: entre com lipe@demo / teste123");
      } else if (cur[0]?.locked) {
        await db.query("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1", [cur[0].id]);
        console.log("[demo] Conta lipe@demo destravada.");
      }
    });
  }
} catch (e) {
  console.warn(`[demo] ajuste da demonstração ignorado: ${e instanceof Error ? e.message : e}`);
}
