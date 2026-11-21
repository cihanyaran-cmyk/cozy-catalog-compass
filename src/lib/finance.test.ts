import { describe, it, expect } from "vitest";
import { dueStatus, splitInstallments } from "./finance";

describe("vade durumu", () => {
  it("geçmiş vade gecikmiş", () => expect(dueStatus("2026-01-01", false, "2026-01-02")).toBe("overdue"));
  it("7 gün içi yaklaşıyor", () => expect(dueStatus("2026-01-08", false, "2026-01-01")).toBe("soon"));
  it("8 gün sonrası ileri vade", () => expect(dueStatus("2026-01-09", false, "2026-01-01")).toBe("later"));
  it("ödenmiş", () => expect(dueStatus("2025-01-01", true, "2026-01-01")).toBe("paid"));
});
describe("taksit bölme", () => {
  it("10.000 TL 3 taksit toplamı korur", () => {
    const r = splitInstallments(10000, 3, "2026-01-31");
    expect(r.map((x) => x.amount)).toEqual([3333.33, 3333.33, 3333.34]);
    expect(r[1]?.due_date).toBe("2026-02-28");
  });
});
