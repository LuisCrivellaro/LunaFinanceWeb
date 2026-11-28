/**
 * Rascunhos aguardando confirmação (canais de mensagem: hoje, WhatsApp via OpenBot).
 * Cada rascunho tem VERSÃO — toda edição incrementa a versão e só a versão atual
 * pode ser confirmada — e expira em PENDING_TTL_MIN minutos.
 *
 * A tabela se chama `telegram_pending_actions` por histórico (o Telegram foi o
 * primeiro canal e foi removido); o nome fica para não exigir migração de dados.
 * A coluna `chat_id` também é histórica e recebe 0.
 */
import { randomBytes } from "node:crypto";
import type { Db, Queryable } from "../db/index.js";
import { now } from "../lib/clock.js";
import type { Draft } from "./parser.js";

// ------------------------------ ações pendentes ------------------------------

export type PendingKind = "transaction" | "goal" | "contribution" | "transfer" | "tx_update" | "tx_delete" | "invoice_payment";
/** Canal de onde veio o rascunho: um canal nunca confirma rascunho de outro. */
export type Channel = "whatsapp";

export interface GoalPayload {
  name: string;
  targetCents: number;
  deadline: string | null;
  scope: "individual" | "family";
}
export interface ContributionPayload {
  goalId: number;
  goalName: string;
  amountCents: number; // negativo = retirada
}

export interface TransferPayload {
  amountCents: number;
  fromAccountId: number | null;
  toAccountId: number | null;
  date: string;
}
/** Alteração de um lançamento JÁ registrado (mostra antes → depois). */
export interface TxUpdatePayload {
  txId: number;
  description: string;
  field: "amount" | "description" | "date" | "category";
  fromLabel: string;
  toLabel: string;
  patch: Record<string, unknown>;
}
export interface TxDeletePayload {
  txId: number;
  description: string;
  amountCents: number;
  date: string;
  kind: "income" | "expense";
}

/** Marca a fatura da família como paga (não cria despesa: as compras já foram contadas). */
export interface InvoicePaymentPayload {
  invoiceMonth: string;
  amountCents: number;
  paidAt: string;
}

export type PendingPayload =
  | { kind: "transaction"; draft: Draft }
  | { kind: "goal"; goal: GoalPayload }
  | { kind: "contribution"; contribution: ContributionPayload }
  | { kind: "transfer"; transfer: TransferPayload }
  | { kind: "tx_update"; update: TxUpdatePayload }
  | { kind: "tx_delete"; del: TxDeletePayload }
  | { kind: "invoice_payment"; invoice: InvoicePaymentPayload };

export interface Pending {
  id: string;
  userId: number;
  kind: PendingKind;
  payload: PendingPayload;
  status: "pending" | "confirmed" | "cancelled" | "expired";
  version: number;
  expiresAt: Date;
  resultId: number | null;
  channel: Channel;
  externalRef: string | null;
}

export const PENDING_TTL_MIN = 15;

export async function createPending(
  q: Queryable,
  userId: number,
  payload: PendingPayload,
  opts: { channel?: Channel; externalRef?: string | null } = {},
): Promise<Pending> {
  const id = randomBytes(9).toString("base64url"); // 12 caracteres
  const expiresAt = new Date(now().getTime() + PENDING_TTL_MIN * 60000);
  const channel = opts.channel ?? "whatsapp";
  await q.query(
    `INSERT INTO telegram_pending_actions (id, user_id, chat_id, payload, kind, expires_at, channel, external_ref) VALUES ($1,$2,0,$3,$4,$5,$6,$7)`,
    [id, userId, JSON.stringify(payload), payload.kind, expiresAt, channel, opts.externalRef ?? null],
  );
  return {
    id, userId, kind: payload.kind, payload, status: "pending", version: 1, expiresAt, resultId: null, channel, externalRef: opts.externalRef ?? null,
  };
}

/** Rascunho já criado para a mesma mensagem externa (idempotência por canal e pessoa). */
export async function findPendingByRef(q: Queryable, channel: Channel, userId: number, externalRef: string): Promise<Pending | null> {
  const { rows } = await q.query<{ id: string }>(
    "SELECT id FROM telegram_pending_actions WHERE channel = $1 AND user_id = $2 AND external_ref = $3",
    [channel, userId, externalRef],
  );
  return rows[0] ? getPending(q, rows[0].id) : null;
}

export async function getPending(q: Queryable, id: string): Promise<Pending | null> {
  const { rows } = await q.query<{
    id: string; user_id: number; kind: PendingKind; payload: PendingPayload | string; status: Pending["status"];
    version: number; expires_at: Date; result_id: number | null; channel: Channel; external_ref: string | null;
  }>(
    "SELECT id, user_id, kind, payload, status, version, expires_at, result_id, channel, external_ref FROM telegram_pending_actions WHERE id = $1",
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    userId: r.user_id,
    kind: r.kind,
    payload: typeof r.payload === "string" ? JSON.parse(r.payload) : r.payload,
    status: r.status,
    version: r.version,
    expiresAt: r.expires_at,
    resultId: r.result_id,
    channel: r.channel,
    externalRef: r.external_ref,
  };
}

/** Motivo pelo qual uma ação não pode mais ser usada (ou null se pode). */
export function pendingProblem(p: Pending | null, userId: number, version?: number, channel: Channel = "whatsapp"): string | null {
  if (!p || p.userId !== userId || p.channel !== channel) return "Esta ação não está mais disponível.";
  if (p.status === "confirmed") return "Isso já foi registrado. ✅";
  if (p.status === "cancelled") return "Esta ação foi cancelada.";
  if (p.status === "expired" || p.expiresAt < now()) return "Esta confirmação expirou. Envie a mensagem de novo.";
  if (version !== undefined && version !== p.version) return "Este resumo foi alterado. Use a versão mais recente, logo abaixo.";
  return null;
}

/** Atualiza o rascunho e incrementa a versão (só enquanto pendente). Retorna a nova versão. */
export async function updatePending(q: Queryable, id: string, payload: PendingPayload): Promise<number | null> {
  const { rows } = await q.query<{ version: number }>(
    `UPDATE telegram_pending_actions SET payload = $2, version = version + 1, expires_at = $3
      WHERE id = $1 AND status = 'pending' RETURNING version`,
    [id, JSON.stringify(payload), new Date(now().getTime() + PENDING_TTL_MIN * 60000)],
  );
  return rows[0]?.version ?? null;
}

export async function cancelPending(q: Queryable, id: string, userId: number, channel: Channel = "whatsapp") {
  const r = await q.query(
    "UPDATE telegram_pending_actions SET status = 'cancelled' WHERE id = $1 AND user_id = $2 AND channel = $3 AND status = 'pending'",
    [id, userId, channel],
  );
  return r.rowCount > 0;
}

export async function cancelAllPending(q: Queryable, userId: number, channel: Channel = "whatsapp") {
  const r = await q.query("UPDATE telegram_pending_actions SET status = 'cancelled' WHERE user_id = $1 AND channel = $2 AND status = 'pending'", [userId, channel]);
  return r.rowCount;
}

/**
 * Confirmação atômica: trava a ação (status pending → confirmed, conferindo a
 * versão e a validade) E executa a gravação na MESMA transação de banco.
 * Se a gravação falhar, nada é salvo e a ação continua pendente.
 */
export async function confirmPending<T>(
  db: Db,
  id: string,
  userId: number,
  version: number,
  execute: (q: Queryable, p: Pending) => Promise<{ resultId: number; value: T }>,
  channel: Channel = "whatsapp",
): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
  return db.tx(async (q) => {
    const { rows } = await q.query<{ id: string }>(
      `UPDATE telegram_pending_actions SET status = 'confirmed'
        WHERE id = $1 AND user_id = $2 AND channel = $5 AND status = 'pending' AND version = $3 AND expires_at > $4
        RETURNING id`,
      [id, userId, version, now(), channel],
    );
    if (!rows[0]) {
      const p = await getPending(q, id);
      return { ok: false as const, reason: pendingProblem(p, userId, version, channel) ?? "Esta ação não está mais disponível." };
    }
    const p = (await getPending(q, id))!;
    const out = await execute(q, p);
    await q.query("UPDATE telegram_pending_actions SET result_id = $2 WHERE id = $1", [id, out.resultId]);
    return { ok: true as const, value: out.value };
  });
}
