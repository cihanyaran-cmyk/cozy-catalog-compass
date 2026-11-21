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
export const METHOD_LABELS: Record<string, string> = { cash: "Nakit", card: "Kredi kartı", transfer: "Havale/EFT" };
