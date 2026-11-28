import { describe, expect, it } from "vitest";
import { isRemovedLedgerEntry, transferForEntry } from "./transfer-history";

const transfer = { id: "12345678-1234-1234-1234-123456789abc", amount: 90_000, description: "KART 6 TAKSİT", cancelled_at: null };
describe("cari virman bağlantısı", () => {
  it("orijinal cari kaydını güncel virman tutarına bağlar", () => {
    expect(transferForEntry([transfer], `Virman ${transfer.id} — KART 6 TAKSİT`)).toEqual(transfer);
  });
  it("silinen virmanı yeniden düzenlemeye açmaz", () => {
    expect(transferForEntry([{ ...transfer, cancelled_at: "2026-11-26T12:00:00Z" }], `Virman ${transfer.id} — KART 6 TAKSİT`)).toBeUndefined();
  });
  it("aynı açıklamalı düzeltme veya tahsilatı virmanla eşleştirmez", () => {
    expect(transferForEntry([transfer], "Virman düzeltmesi — KART 6 TAKSİT")).toBeUndefined();
    expect(transferForEntry([transfer], "Tahsilat KART 6 TAKSİT")).toBeUndefined();
  });
});

describe("silinen cari hareketleri", () => {
  const cancelled = { ...transfer, cancelled_at: "2026-11-26T12:00:00Z" };
  it("silinen virmanın kendisini ve ters kaydını gizler", () => {
    expect(isRemovedLedgerEntry(`Virman ${transfer.id} — KART 6 TAKSİT`, false, [cancelled])).toBe(true);
    expect(isRemovedLedgerEntry("Virman silindi — KART 6 TAKSİT", false, [cancelled])).toBe(true);
  });
  it("aktif virmanı ve belge satırını bırakır", () => {
    expect(isRemovedLedgerEntry(`Virman ${transfer.id} — KART 6 TAKSİT`, false, [transfer])).toBe(false);
    expect(isRemovedLedgerEntry("Müşteri siparişi #1052", false, [cancelled])).toBe(false);
  });
  it("silinen tahsilatı ve ters kaydını gizler", () => {
    expect(isRemovedLedgerEntry("Tahsilat (Nakit)", true, [])).toBe(true);
    expect(isRemovedLedgerEntry("Tahsilat silindi", false, [])).toBe(true);
    expect(isRemovedLedgerEntry("Tahsilat (Nakit)", false, [])).toBe(false);
  });
});