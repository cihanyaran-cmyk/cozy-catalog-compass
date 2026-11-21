import { describe, it, expect } from "vitest";
import { formatTL, formatDate } from "./format";

describe("format", () => {
  it("TL biçimi Türkçe ayraçlarla", () => {
    expect(formatTL(1234.5).replace(/\s/g, " ")).toBe("₺1.234,50");
  });
  it("tarih gün.ay.yıl", () => {
    expect(formatDate("2026-03-05T10:00:00Z")).toBe("05.03.2026");
  });
});
