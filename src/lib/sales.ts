export type DraftItem = { product_id: string; quantity: number; unit_price: number; discount_pct: number; vat_rate: number; description?: string };

export const lineTotal = (i: Pick<DraftItem, "quantity" | "unit_price" | "discount_pct">) =>
  Math.round(i.quantity * i.unit_price * (1 - i.discount_pct / 100) * 100) / 100;

/** Fiyatlar KDV dahil. Toplam = kalemler − indirim + nakliye + montaj (negatif olamaz). */
export function saleTotals(items: DraftItem[], discount: number, shipping: number, assembly: number) {
  const subtotal = Math.round(items.reduce((a, i) => a + lineTotal(i), 0) * 100) / 100;
  const total = Math.max(0, Math.round((subtotal - discount + shipping + assembly) * 100) / 100);
  const vat = Math.round(items.reduce((a, i) => a + lineTotal(i) - lineTotal(i) / (1 + i.vat_rate / 100), 0) * 100) / 100;
  return { subtotal, total, vat };
}

export const DOC_LABELS: Record<string, string> = { quote: "Teklif", order: "Sipariş", sale: "Satış" };

const LEDGER_DOCUMENT = /^Müşteri siparişi (#\d+)$/;
const DOCUMENT_CORRECTION = /^Belge düzeltmesi #\d+/;

/** Belge revizyonunun cariye yazdığı ara satır. Ekstrede ayrı gösterilmez. */
export function isDocumentCorrection(description: string | null | undefined) {
  return DOCUMENT_CORRECTION.test(description ?? "");
}

type StatementLine = { id: string; entry_type: string; amount: number | string; description: string | null; sale_id: string | null; payment_id?: string | null };

/** Düzeltme satırını gizler, tutarını aynı belgenin asıl satırına ekler. Kapanış bakiyesi korunur. */
export function statementLines<T extends StatementLine>(lines: readonly T[]) {
  const pending = new Map<string, number>();
  for (const line of lines) {
    if (!isDocumentCorrection(line.description) || !line.sale_id) continue;
    const sign = line.entry_type === "debit" ? 1 : -1;
    pending.set(line.sale_id, (pending.get(line.sale_id) ?? 0) + sign * Number(line.amount));
  }
  const used = new Set<string>();
  let run = 0;
  const out: (T & { entry_type: "debit" | "credit"; amount: number; run: number })[] = [];
  for (const line of lines) {
    if (isDocumentCorrection(line.description)) continue;
    let delta = (line.entry_type === "debit" ? 1 : -1) * Number(line.amount);
    if (line.sale_id && !line.payment_id && pending.has(line.sale_id) && !used.has(line.sale_id)) {
      delta += pending.get(line.sale_id) ?? 0;
      used.add(line.sale_id);
    }
    if (Math.abs(delta) < 0.005) continue;
    run = Math.round((run + delta) * 100) / 100;
    out.push({ ...line, entry_type: delta > 0 ? "debit" : "credit", amount: Math.round(Math.abs(delta) * 100) / 100, run });
  }
  let leftover = 0;
  for (const [saleId, delta] of pending) if (!used.has(saleId)) leftover += delta;
  const last = out.at(-1);
  if (last && Math.abs(leftover) >= 0.005) last.run = Math.round((last.run + leftover) * 100) / 100;
  return out;
}

/** Cari satırındaki genel “Müşteri siparişi #no” metnini belgenin güncel türüne çevirir. */
export function ledgerDocumentLabel(description: string, docType: string | null | undefined) {
  const match = description.match(LEDGER_DOCUMENT);
  const phrase = docType === "quote" ? "Teklif" : docType === "sale" ? "Satış" : docType === "order" ? "Müşteri siparişi" : null;
  if (!match || !phrase) return description;
  return `${phrase} ${match[1]}`;
}
export const METHOD_LABELS: Record<string, string> = { cash: "Nakit", card: "Kredi kartı", transfer: "Havale/EFT" };
