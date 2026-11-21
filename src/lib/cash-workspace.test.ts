import { describe, expect, it } from "vitest";
import { movementMatches, validCashAmount, expenseCategoryNames } from "./cash-workspace";
describe("kasa finans başlıkları", () => {
  it("banka ve kasa kayıtlarını ayrı tutar", () => {
    expect(movementMatches("bank", "bank", "in")).toBe(true);
    expect(movementMatches("bank", "cash", "in")).toBe(false);
    expect(movementMatches("cash", "cash", "out")).toBe(true);
  });
  it("çek ve senetleri birlikte gösterir", () => {
    expect(movementMatches("instruments", "check", "in")).toBe(true);
    expect(movementMatches("instruments", "note", "out")).toBe(true);
    expect(movementMatches("instruments", "bank", "in")).toBe(false);
  });
  it("giren ve çıkan kayıtları ayrı tutar", () => {
    expect(movementMatches("in", "bank", "in")).toBe(true);
    expect(movementMatches("in", "cash", "out")).toBe(false);
    expect(movementMatches("out", "note", "out")).toBe(true);
  });
  it("yeni gider başlıkları mevcutlara eklenir", () => {
    expect(expenseCategoryNames(["Sigorta", "Kira"])).toContain("Sigorta");
    expect(expenseCategoryNames(["Kira"]).filter(name => name === "Kira")).toHaveLength(1);
  });
  it("düzenleme geçerli para tutarı ister", () => {
    expect(validCashAmount(100.25)).toBe(true);
    expect(validCashAmount(0)).toBe(false);
    expect(validCashAmount(100.251)).toBe(false);
  });
});