import { describe, expect, it } from "vitest";
import {
  DEKONT_CATEGORIES,
  DEKONT_FALLBACK_CATEGORY,
  DEKONT_KINDS,
  DEKONT_KIND_CATEGORIES,
  DEKONT_KIND_LABELS,
  NON_OPERATING_DEKONT_CATEGORIES,
  dekontCategoryOf,
  dekontDirection,
  dekontKindOf,
  dekontNeedsDirection,
  isDekontCategory,
  isOperatingDekont,
  normalizeDekontKind,
} from "./dekont";

describe("dekont türleri", () => {
  it("her türün başlığı ve etiketi vardır", () => {
    for (const kind of DEKONT_KINDS) {
      expect(DEKONT_KIND_LABELS[kind].length).toBeGreaterThan(0);
      expect(DEKONT_KIND_CATEGORIES[kind].length).toBeGreaterThan(0);
      expect(dekontCategoryOf(kind)).toBe(DEKONT_KIND_CATEGORIES[kind]);
    }
    expect(DEKONT_CATEGORIES).toHaveLength(DEKONT_KINDS.length);
    expect(new Set(DEKONT_CATEGORIES).size).toBe(DEKONT_CATEGORIES.length);
  });

  it("başlıktan türü bulur, bilinmeyen başlıkta nötr tür verir", () => {
    expect(dekontKindOf(DEKONT_KIND_CATEGORIES.incoming)).toBe("incoming");
    expect(dekontKindOf("  " + DEKONT_KIND_CATEGORIES.bank_fee + " ")).toBe("bank_fee");
    expect(dekontKindOf("Kira")).toBeNull();
    expect(dekontKindOf(null)).toBeNull();
    expect(normalizeDekontKind("Kira")).toBe("other");
    expect(normalizeDekontKind(DEKONT_KIND_CATEGORIES.opening)).toBe("opening");
    expect(DEKONT_FALLBACK_CATEGORY).toBe(DEKONT_KIND_CATEGORIES.other);
  });

  it("dekont başlığını cari başlıklarından ayırır", () => {
    expect(isDekontCategory(DEKONT_KIND_CATEGORIES.outgoing)).toBe(true);
    expect(isDekontCategory("Tahsilat")).toBe(false);
    expect(isDekontCategory(DEKONT_KIND_CATEGORIES.count.toLocaleLowerCase("tr"))).toBe(false);
  });

  it("gelen havale giriş, giden havale ve banka masrafı çıkıştır", () => {
    expect(dekontDirection("incoming")).toBe("in");
    expect(dekontDirection("outgoing")).toBe("out");
    expect(dekontDirection("bank_fee")).toBe("out");
    expect(dekontDirection("opening")).toBeNull();
    expect(dekontDirection("transfer")).toBeNull();
    expect(dekontDirection("count")).toBeNull();
    expect(dekontDirection("other")).toBeNull();
  });

  it("yalnızca yönü belirsiz türlerde yön sorulur", () => {
    expect(dekontNeedsDirection("opening")).toBe(true);
    expect(dekontNeedsDirection("count")).toBe(true);
    expect(dekontNeedsDirection("incoming")).toBe(false);
    expect(dekontNeedsDirection("bank_fee")).toBe(false);
    expect(dekontNeedsDirection(null)).toBe(false);
  });

  it("yalnızca banka masrafı / komisyon işletme gideridir", () => {
    expect(isOperatingDekont(DEKONT_KIND_CATEGORIES.bank_fee)).toBe(true);
    expect(isOperatingDekont(DEKONT_KIND_CATEGORIES.incoming)).toBe(false);
    expect(isOperatingDekont("Kira")).toBe(false);
    expect(isOperatingDekont(null)).toBe(false);
    expect(NON_OPERATING_DEKONT_CATEGORIES.has(DEKONT_KIND_CATEGORIES.bank_fee)).toBe(false);
    for (const kind of DEKONT_KINDS) {
      if (kind === "bank_fee") continue;
      expect(NON_OPERATING_DEKONT_CATEGORIES.has(DEKONT_KIND_CATEGORIES[kind])).toBe(true);
    }
  });
});
