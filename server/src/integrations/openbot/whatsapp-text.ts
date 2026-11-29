/**
 * Mensagens prontas para o WhatsApp (campo `whatsappText` das respostas de escrita).
 *
 * Por que no servidor: deixar a formatação a cargo do modelo de IA no OpenBot
 * dava respostas diferentes a cada vez (às vezes parágrafo corrido, sem emoji).
 * Aqui o texto é determinístico, testado e usa só os dados gravados/validados.
 * O agente apenas repassa `whatsappText` sem alterar.
 *
 * Estilo (combinado com o usuário): mini resumo de até ~5 linhas, uma informação
 * por linha, *negrito* no título e no valor, _itálico_ na pergunta final.
 */
import { addDays, today } from "../../lib/clock.js";
import { formatBRL } from "../../lib/money.js";
import type { PaymentMethod } from "../../services/transactions.js";
import type { DraftView, WriteOutcome } from "./operations.js";

const CATEGORY_EMOJI: Record<string, string> = {
  "Alimentação fora": "🍽️",
  Mercado: "🛒",
  Moradia: "🏠",
  "Contas da casa": "💡",
  Transporte: "🚗",
  Saúde: "💊",
  Educação: "📚",
  Lazer: "🎉",
  Assinaturas: "📺",
  Compras: "🛍️",
  Pets: "🐾",
  "Impostos e taxas": "🧾",
  "Outras despesas": "💸",
  Salário: "💰",
  Freelance: "💼",
  Investimentos: "📈",
  "Outras receitas": "💵",
};

const PAYMENT: Record<PaymentMethod, string> = {
  pix: "⚡ Pix",
  credit_card: "💳 Cartão de crédito",
  debit_card: "💳 Cartão de débito",
  cash: "💵 Dinheiro",
  boleto: "🧾 Boleto",
  transfer: "🔁 Transferência",
  other: "💸 Outro",
};

const QUESTION = "_Confirma? Responda *sim* ou *não*._";

/** R$ 1.234,56 com espaço comum (o Intl usa espaço não separável). */
export const brl = (cents: number) => formatBRL(cents).replace(/\s/g, " ");
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
function dayLabel(iso: string) {
  const t = today();
  if (iso === t) return `Hoje (${ddmm(iso)})`;
  if (iso === addDays(t, -1)) return `Ontem (${ddmm(iso)})`;
  return ddmm(iso);
}
const emojiFor = (category: string | null | undefined, kind: "income" | "expense") =>
  (category && CATEGORY_EMOJI[category]) || (kind === "income" ? "💵" : "💸");

interface TxDraftData {
  kind: "income" | "expense";
  amountCents: number;
  description: string;
  date: string;
  categoryName?: string | null;
  accountName?: string | null;
  paymentMethod?: PaymentMethod | null;
  installments?: number | null;
  recurrence?: unknown;
  plan?: Array<{ date: string; amountCents: number }>;
}

/** Resumo para confirmar (rascunho pendente). */
export function draftText(view: DraftView): string {
  const lines: string[] = [];
  if (view.kind === "transaction") {
    const d = view.data as TxDraftData;
    const cat = d.categoryName && d.categoryName !== "Sem categoria" ? d.categoryName : null;
    lines.push(`${emojiFor(cat, d.kind)} *${d.description}* — *${brl(d.amountCents)}*`);
    if (d.installments && d.plan?.length) {
      const each = d.plan[1]?.amountCents ?? d.plan[0].amountCents;
      lines.push(`🗓️ ${d.installments}x de ${brl(each)} · 1ª em ${ddmm(d.plan[0].date)}${cat ? ` · ${cat}` : ""}`);
    } else {
      lines.push(`📅 ${dayLabel(d.date)}${cat ? ` · ${cat}` : ""}`);
    }
    const pay = [d.paymentMethod ? PAYMENT[d.paymentMethod] : null, d.accountName].filter(Boolean);
    if (pay.length) lines.push(d.paymentMethod ? pay.join(" · ") : `🏦 ${pay.join(" · ")}`);
    if (d.recurrence) lines.push("🔁 Todo mês");
  } else if (view.kind === "tx_update") {
    const u = (view.data as { update: { description: string; fromLabel: string; toLabel: string } }).update;
    lines.push(`✏️ *Corrigir* ${u.description}`);
    lines.push(`${u.fromLabel} → *${u.toLabel}*`);
  } else if (view.kind === "tx_delete") {
    const del = (view.data as { del: { description: string; amountCents: number; date: string } }).del;
    lines.push(`🗑️ *Excluir* ${del.description} — *${brl(del.amountCents)}*`);
    lines.push(`📅 ${ddmm(del.date)}`);
  } else if (view.kind === "invoice_payment") {
    const inv = (view.data as { invoice: { invoiceMonth: string; amountCents: number; paidAt: string } }).invoice;
    lines.push(`💳 *Fatura ${inv.invoiceMonth.slice(5, 7)}/${inv.invoiceMonth.slice(0, 4)}* — *${brl(inv.amountCents)}*`);
    lines.push(`📅 Paga em ${ddmm(inv.paidAt)} · não vira despesa nova`);
  } else if (view.kind === "transfer") {
    const tr = (view.data as { transfer: { amountCents: number; date: string } }).transfer;
    lines.push(`🔁 *Transferência* — *${brl(tr.amountCents)}*`);
    lines.push(`📅 ${dayLabel(tr.date)} · entre as suas contas`);
  } else {
    lines.push(view.summary);
  }
  for (const w of view.warnings) lines.push(`⚠️ ${w.message}`);
  lines.push(QUESTION);
  return lines.join("\n");
}

interface PublicTxLite {
  kind: "income" | "expense";
  amountCents: number;
  description: string;
  date: string;
  categoryName: string | null;
  paymentMethod: PaymentMethod | null;
  installmentTotal: number | null;
}

/** Confirmação depois de gravar (usa só o que foi gravado de fato). */
export function committedText(result: unknown): string {
  const r = (result ?? {}) as { kind?: string } & Record<string, unknown>;
  if (r.kind === "transaction") {
    const txs = (r.transactions as PublicTxLite[] | undefined) ?? [];
    const t = txs[0];
    if (!t) return "✅ *Lançado!*";
    const cat = t.categoryName;
    const pay = t.paymentMethod ? ` · ${PAYMENT[t.paymentMethod]}` : "";
    if (t.installmentTotal && t.installmentTotal > 1) {
      const total = txs.reduce((s, x) => s + x.amountCents, 0);
      const name = t.description.replace(/\s*\(\d+\/\d+\)$/, "");
      return `✅ *Lançado!* ${name} — *${brl(total)}*\n🗓️ ${t.installmentTotal}x · 1ª em ${ddmm(t.date)}${cat ? ` · ${cat}` : ""}${pay}`;
    }
    return `✅ *Lançado!* ${t.description} — *${brl(t.amountCents)}*\n📅 ${ddmm(t.date)}${cat ? ` · ${cat}` : ""}${pay}`;
  }
  if (r.kind === "transaction_updated") {
    const t = r.transaction as PublicTxLite;
    return `✏️ *Corrigido!* ${t.description} — *${brl(t.amountCents)}*\n📅 ${ddmm(t.date)}${t.categoryName ? ` · ${t.categoryName}` : ""}`;
  }
  if (r.kind === "transaction_deleted") {
    return `🗑️ *Excluído:* ${String(r.description)} — ${brl(Number(r.amountCents))}`;
  }
  if (r.kind === "transfer") {
    const tr = r.transfer as { amountCents: number; fromAccountName: string; toAccountName: string };
    return `✅ *Transferência registrada* — *${brl(tr.amountCents)}*\n${tr.fromAccountName} → ${tr.toAccountName}`;
  }
  if (r.kind === "invoice_payment") return "✅ *Fatura marcada como paga!*";
  return "✅ *Feito!*";
}

export const CANCELLED_TEXT = "👍 Tudo bem, não lancei nada.";

const NEEDS: Record<string, string> = {
  amount: "Quanto foi? 🙂",
  description: "Com o que foi esse lançamento? 🙂",
};

/** Texto final para qualquer resultado de escrita. */
export function outcomeText(out: WriteOutcome): string {
  if (out.status === "pending_confirmation") return draftText(out.draft);
  if (out.status === "committed") return committedText(out.result);
  return (out.missing.length === 1 && NEEDS[out.missing[0]]) || out.message;
}
