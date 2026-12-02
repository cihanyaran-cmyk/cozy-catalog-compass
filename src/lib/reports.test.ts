import { describe, it, expect } from "vitest";
import { summarize, dailySeries } from "./reports";

describe("rapor özeti", () => {
  it("kâr KDV hariç satıştan alış maliyeti düşülerek hesaplanır", () => {
    const r = summarize([{ product: "Berjer", quantity: 2, line_total: 12000, vat_rate: 20, purchase_price: 3000, staff: "Ali" }]);
    expect(r.revenue).toBe(12000);
    expect(r.profit).toBe(4000);
  });
  it("en çok satan adede göre sıralanır, personel ciroya göre", () => {
    const r = summarize([
      { product: "A", quantity: 1, line_total: 5000, vat_rate: 0, purchase_price: 0, staff: "Ali" },
      { product: "B", quantity: 3, line_total: 900, vat_rate: 0, purchase_price: 0, staff: "Veli" },
    ]);
    expect(r.topProducts[0]?.name).toBe("B");
    expect(r.topStaff[0]?.name).toBe("Ali");
  });
});
describe("günlük seri", () => {
  it("boş günleri 0 ile doldurur", () => {
    const s = dailySeries([{ date: "2026-01-03", total: 100 }, { date: "2026-01-03", total: 50 }], 3, "2026-01-03");
    expect(s.map((x) => x.total)).toEqual([0, 0, 150]);
    expect(s[0]?.date).toBe("2026-01-01");
  });
});

import { collectionsByMethod as cbm, summarize as sm } from "./reports";
describe("rapor tahsilat ve KDV hariç ciro", () => {
  it("KDV hariç ciroyu hesaplar", () => {
    expect(sm([{ product: "A", quantity: 1, line_total: 120, vat_rate: 20, purchase_price: 50, staff: "x" }]).netRevenue).toBe(100);
  });
  it("tahsilatları yönteme göre ayırır, iptal ve ödemeleri hariç tutar", () => {
    expect(cbm([
      { method: "cash", amount: 100, direction: "in", cancelled_at: null },
      { method: "card", amount: 50, direction: "in", cancelled_at: null },
      { method: "transfer", amount: 30, direction: "in", cancelled_at: null },
      { method: "cash", amount: 40, direction: "out", cancelled_at: null },
      { method: "cash", amount: 70, direction: "in", cancelled_at: "2026-01-01" },
    ])).toEqual({ cash: 100, card: 50, transfer: 30, other: 0 });
  });
});
