import { describe, it, expect } from "vitest";
import { profitOf } from "./stock";

describe("profitOf", () => {
  it("KDV dahil 12.000 ₺ satış, %20 KDV, 7.000 ₺ alış → 3.000 ₺ kâr", () => {
    expect(profitOf(7000, 12000, 20).amount).toBe(3000);
  });
  it("%0 KDV'de kâr doğrudan fark", () => {
    expect(profitOf(500, 800, 0).amount).toBe(300);
  });
});
