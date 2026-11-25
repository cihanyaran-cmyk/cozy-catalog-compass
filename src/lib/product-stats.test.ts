import { describe, it, expect } from "vitest";
import { productStats } from "./product-stats";
const h = (doc_type: string, status = "approved", archived_at: string | null = null) => ({ doc_type, status, archived_at });
describe("productStats", () => {
  it("separates quote, order, sale and purchase totals, skipping cancelled/archived", () => {
    const m = productStats([
      { product_id: "a", quantity: 2, line_total: 200, sales: h("quote") },
      { product_id: "a", quantity: 3, line_total: 300, sales: h("order") },
      { product_id: "a", quantity: 1, line_total: 100, sales: h("sale") },
      { product_id: "a", quantity: 9, line_total: 900, sales: h("order", "cancelled") },
      { product_id: "a", quantity: 9, line_total: 900, sales: h("sale", "approved", "2026-01-01") },
    ], [{ product_id: "a", quantity: 4, unit_cost: 50, purchase_orders: { status: "ordered", archived_at: null } }]);
    const s = m.get("a")!;
    expect(s.quote).toEqual({ qty: 2, amount: 200 });
    expect(s.order).toEqual({ qty: 3, amount: 300 });
    expect(s.sale).toEqual({ qty: 1, amount: 100 });
    expect(s.purchase).toEqual({ qty: 4, amount: 200 });
  });
});
