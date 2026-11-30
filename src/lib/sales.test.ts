import { describe, it, expect } from "vitest";
import { isDocumentCorrection, ledgerDocumentLabel, lineTotal, saleTotals, statementLines } from "./sales";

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

describe("cari belge açıklaması", () => {
  it("sipariş, teklif ve satış için ayrı ad kullanır", () => {
    expect(ledgerDocumentLabel("Müşteri siparişi #1052", "order")).toBe("Müşteri siparişi #1052");
    expect(ledgerDocumentLabel("Müşteri siparişi #1052", "quote")).toBe("Teklif #1052");
    expect(ledgerDocumentLabel("Müşteri siparişi #1052", "sale")).toBe("Satış #1052");
  });
  it("düzeltme ve tahsilat satırlarını olduğu gibi bırakır", () => {
    expect(ledgerDocumentLabel("Belge düzeltmesi #1052", "sale")).toBe("Belge düzeltmesi #1052");
    expect(ledgerDocumentLabel("Tahsilat (Havale/EFT)", "order")).toBe("Tahsilat (Havale/EFT)");
  });
  it("belge düzeltmesini ekstrede göstermez, tutarı asıl belgeye ekler", () => {
    expect(isDocumentCorrection("Belge düzeltmesi #1052")).toBe(true);
    const rows = statementLines([
      { id: "a", entry_type: "debit", amount: 290000, description: "Müşteri siparişi #1052", sale_id: "s1", payment_id: null },
      { id: "b", entry_type: "credit", amount: 10000, description: "Belge düzeltmesi #1052", sale_id: "s1", payment_id: null },
      { id: "c", entry_type: "credit", amount: 50000, description: "Tahsilat", sale_id: "s1", payment_id: "p1" },
    ]);
    expect(rows.map(r => r.id)).toEqual(["a", "c"]);
    const [first, second] = rows;
    expect(first).toMatchObject({ entry_type: "debit", amount: 280000, run: 280000 });
    expect(second?.run).toBe(230000);
  });
});
