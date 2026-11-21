import { describe, it, expect } from "vitest";
import { lineTotal, saleTotals } from "./sales";

describe("satış hesapları", () => {
  it("kalem indirimi uygulanır: 2 × 10.000 ₺, %10 indirim = 18.000 ₺", () => {
    expect(lineTotal({ quantity: 2, unit_price: 10000, discount_pct: 10 })).toBe(18000);
  });
  it("toplam = kalemler − indirim + nakliye + montaj", () => {
    const t = saleTotals([{ product_id: "a", quantity: 1, unit_price: 20000, discount_pct: 0, vat_rate: 20 }], 1000, 500, 750);
    expect(t.total).toBe(20250);
  });
  it("toplam eksiye düşmez", () => {
    expect(saleTotals([], 500, 0, 0).total).toBe(0);
  });
});
