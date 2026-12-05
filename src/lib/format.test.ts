import { describe, it, expect } from "vitest";
import { EMPTY_VALUE, formatDate, formatDateTime, formatTL, safeDate } from "./format";

describe("format", () => {
  it("TL biçimi Türkçe ayraçlarla", () => {
    expect(formatTL(1234.5).replace(/\s/g, " ")).toBe("₺1.234,50");
  });
  it("tarih gün.ay.yıl", () => {
    expect(formatDate("2026-03-05T10:00:00Z")).toBe("05.03.2026");
  });
});

describe("format güvenliği (boş / bozuk değer)", () => {
  it("safeDate geçerli değeri tarihe çevirir", () => {
    expect(safeDate("2026-03-05T10:00:00Z")?.toISOString()).toBe("2026-03-05T10:00:00.000Z");
    expect(safeDate(new Date("2026-03-05T10:00:00Z"))?.toISOString()).toBe(
      "2026-03-05T10:00:00.000Z",
    );
  });

  it("safeDate boş ve bozuk değerde null döner", () => {
    expect(safeDate(null)).toBeNull();
    expect(safeDate(undefined)).toBeNull();
    expect(safeDate("")).toBeNull();
    expect(safeDate("bozuk-tarih")).toBeNull();
    expect(safeDate(Number.NaN)).toBeNull();
    expect(safeDate(new Date("bozuk-tarih"))).toBeNull();
  });

  it("geçersiz tarih RangeError atmaz, yedek değer döner", () => {
    // Eskiden Intl.format "RangeError: Invalid time value" atıyordu.
    expect(formatDate(null)).toBe(EMPTY_VALUE);
    expect(formatDate(undefined)).toBe(EMPTY_VALUE);
    expect(formatDate("")).toBe(EMPTY_VALUE);
    expect(formatDate("bozuk-tarih")).toBe(EMPTY_VALUE);
    expect(formatDateTime(null)).toBe(EMPTY_VALUE);
    expect(formatDateTime("bozuk-tarih")).toBe(EMPTY_VALUE);
  });

  it("geçersiz tarihte ekranı düşürmez", () => {
    expect(() => formatDate("2026-13-45")).not.toThrow();
    expect(() => formatDateTime("2026-13-45")).not.toThrow();
  });

  it("formatTL null / NaN / boş değerde sıfır gösterir", () => {
    const zero = formatTL(0).replace(/\s/g, " ");
    expect(formatTL(null).replace(/\s/g, " ")).toBe(zero);
    expect(formatTL(undefined).replace(/\s/g, " ")).toBe(zero);
    expect(formatTL(Number.NaN).replace(/\s/g, " ")).toBe(zero);
    expect(formatTL(Number.POSITIVE_INFINITY).replace(/\s/g, " ")).toBe(zero);
    expect(formatTL("tutar-yok").replace(/\s/g, " ")).toBe(zero);
  });
});
