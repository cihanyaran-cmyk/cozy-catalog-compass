import { describe, expect, it } from "vitest";
import { channelOf, collectedTotals, inDayRange, paymentTotals } from "./customer-collections";

describe("müşteri tahsilat toplamları", () => {
  const rows = [
    { customer_id: "a", amount: 100, method: "cash", created_at: "2026-11-26T10:00:00+03:00", cancelled_at: null },
    { customer_id: "a", amount: 40, method: "card", created_at: "2026-11-26T12:00:00+03:00", cancelled_at: null },
    { customer_id: "a", amount: 25, method: "transfer", created_at: "2026-11-20T12:00:00+03:00", cancelled_at: null },
    { customer_id: "b", amount: 70, method: "transfer", created_at: "2026-11-26T12:00:00+03:00", cancelled_at: null },
    { customer_id: "a", amount: 999, method: "cash", created_at: "2026-11-26T12:00:00+03:00", cancelled_at: "2026-11-26T13:00:00+03:00" },
  ];

  it("nakit, kart ve havale ayrı toplanır, silinen tahsilat katılmaz", () => {
    const { all, byCustomer } = paymentTotals(rows, new Set(["a"]));
    expect(all).toEqual({ cash: 100, card: 40, transfer: 25, total: 165 });
    expect(byCustomer.get("b")).toBeUndefined();
  });

  it("tarih aralığı İstanbul gününe göre süzer", () => {
    expect(inDayRange("2026-11-26T22:30:00Z", "2026-11-27", "2026-11-27")).toBe(true);
    expect(inDayRange("2026-11-26T20:00:00Z", "2026-11-27", "2026-11-27")).toBe(false);
    const dated = rows.filter(row => inDayRange(row.created_at, "2026-11-26", "2026-11-26"));
    expect(paymentTotals(dated).all).toEqual({ cash: 100, card: 40, transfer: 70, total: 210 });
  });

  it("müşteri ve tedarikçinin her iki yönündeki virmanı toplama ekler", () => {
    const transfers = [
      { amount: 90, description: "KART 6 TAKSİT", created_at: "2026-11-26T12:00:00+03:00", cancelled_at: null, source_kind: "customer", source_id: "a", target_kind: "supplier", target_id: "s" },
      { amount: 10, description: "GİDEN HAVALE", created_at: "2026-11-26T12:00:00+03:00", cancelled_at: null, source_kind: "cash", source_id: "kasa", target_kind: "customer", target_id: "a" },
      { amount: 30, description: "ESKİ ALACAK", created_at: "2026-11-26T12:00:00+03:00", cancelled_at: null, source_kind: "customer", source_id: "a", target_kind: "cash", target_id: "kasa" },
      { amount: 38, description: "BORÇ KAPAMA", created_at: "2026-11-26T12:00:00+03:00", cancelled_at: null, source_kind: "supplier", source_id: "s", target_kind: "cash", target_id: "kasa" },
      { amount: 15, description: "İPTAL", created_at: "2026-11-26T12:00:00+03:00", cancelled_at: "2026-11-26T13:00:00+03:00", source_kind: "customer", source_id: "a", target_kind: "supplier", target_id: "s" },
    ];
    const customer = collectedTotals({ payments: rows, transfers, party: "customer", ids: new Set(["a"]), accountKinds: new Map([["kasa", "cash"]]) });
    expect(customer.all).toEqual({ cash: 130, card: 130, transfer: 25, total: 285 });
    expect(customer.byCustomer.get("a")?.transfer).toBe(25);
    const supplier = collectedTotals({ payments: [], transfers, party: "supplier", ids: new Set(["s"]), accountKinds: new Map([["kasa", "cash"]]) });
    expect(supplier.all).toEqual({ cash: 38, card: 90, transfer: 0, total: 128 });
    expect(supplier.byCustomer.get("s")?.cash).toBe(38);
    expect(channelOf("KART 6 TAKSİT", "bank")).toBe("card");
  });
});
