export type ProductStat = { qty: number; amount: number };
export type ProductStats = { quote: ProductStat; order: ProductStat; sale: ProductStat; purchase: ProductStat };
export const emptyStats = (): ProductStats => ({ quote: { qty: 0, amount: 0 }, order: { qty: 0, amount: 0 }, sale: { qty: 0, amount: 0 }, purchase: { qty: 0, amount: 0 } });

type SaleLine = { product_id: string; quantity: number; line_total: number; sales: { doc_type: string; status: string; archived_at: string | null } | null };
type BuyLine = { product_id: string; quantity: number; unit_cost: number; purchase_orders: { status: string; archived_at: string | null } | null };

/** Per-product quantities and amounts; cancelled and archived documents are excluded. */
export function productStats(sales: SaleLine[], buys: BuyLine[]) {
  const map = new Map<string, ProductStats>();
  const get = (id: string) => { let s = map.get(id); if (!s) { s = emptyStats(); map.set(id, s); } return s; };
  for (const l of sales) {
    const h = l.sales; if (!h || h.status === "cancelled" || h.archived_at) continue;
    const k = h.doc_type === "quote" ? "quote" : h.doc_type === "order" ? "order" : h.doc_type === "sale" ? "sale" : null;
    if (!k) continue;
    const s = get(l.product_id)[k]; s.qty += Number(l.quantity); s.amount = Math.round((s.amount + Number(l.line_total)) * 100) / 100;
  }
  for (const l of buys) {
    const h = l.purchase_orders; if (!h || h.status === "cancelled" || h.archived_at) continue;
    const s = get(l.product_id).purchase; s.qty += Number(l.quantity); s.amount = Math.round((s.amount + Number(l.quantity) * Number(l.unit_cost)) * 100) / 100;
  }
  return map;
}
