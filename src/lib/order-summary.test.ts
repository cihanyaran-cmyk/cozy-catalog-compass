import { describe, expect, it } from "vitest";
import { orderTotal, purchaseMatches, readAllRows, roundMoney, totalsByParty, unshippedValue } from "./order-summary";

const purchase = (state: string, total: number) => ({ total, status: "ordered", archived_at: null, supplier_approval_required: true, supplier_approved_at: null, production_orders: { state } });
const rows = [purchase("requested", 100), purchase("accepted", 200), purchase("ready", 300), { ...purchase("received", 400), status: "received" }, purchase("rejected", 500)];
describe("sipariş toplamları ve filtreleri", () => {
  it("bekleyen siparişlerin toplamında onay bekleyen, üretimde ve hazır olanları içerir", () => { expect(orderTotal(rows.filter(p => purchaseMatches(p, "pending")))).toBe(600); });
  it("hazır filtresinin toplamı yalnız hazır ve teslim alınmamış siparişleri içerir", () => { expect(orderTotal(rows.filter(p => purchaseMatches(p, "ready")))).toBe(300); });
  it("onay bekleyen filtresi sadece istenen onayı henüz alınmamış siparişleri içerir", () => {
    expect(orderTotal(rows.filter(p => purchaseMatches(p, "awaiting")))).toBe(100);
    expect(purchaseMatches({ ...purchase("requested", 50), production_orders: null, supplier_approval_required: false }, "awaiting")).toBe(false);
    expect(purchaseMatches({ ...purchase("requested", 50), production_orders: null }, "awaiting")).toBe(true);
  });
  it("arşivlenmiş siparişler operasyonel filtrelere katılmaz", () => { expect(purchaseMatches({ ...purchase("ready", 100), archived_at: "2026-11-25" }, "ready")).toBe(false); });
  it("iptal edilen tutarları toplamdan çıkarır ve kuruşları korur", () => { expect(orderTotal([{ total: 10.1, status: "ordered" }, { total: 20.2, status: "ordered" }, { total: 500, status: "cancelled" }])).toBe(30.3); });
  it("müşteri ve tedarikçi toplamları birbirine karışmaz", () => { const totals = totalsByParty([{ total: 100, status: "ordered", party: "a" }, { total: 200, status: "ordered", party: "b" }, { total: 50, status: "ordered", party: "a" }], p => p.party); expect(totals.get("a")).toBe(150); expect(totals.get("b")).toBe(200); });
  it("ilk sayfanın dışındaki siparişleri de toplam için yükler", async () => { const source = Array.from({ length: 501 }, (_, i) => ({ total: i === 500 ? 200 : 1, status: "ordered" })); const all = await readAllRows(async (from, to) => ({ data: source.slice(from, to + 1), error: null })); expect(orderTotal(all)).toBe(700); });
  it("sevk edilen adedi bekleyen tutardan çıkarır", () => {
    expect(unshippedValue(4, 0, 1000)).toBe(1000);
    expect(unshippedValue(4, 1, 1000)).toBe(750);
    expect(unshippedValue(4, 4, 1000)).toBe(0);
    expect(roundMoney(unshippedValue(3, 1, 100))).toBe(66.67);
  });
});