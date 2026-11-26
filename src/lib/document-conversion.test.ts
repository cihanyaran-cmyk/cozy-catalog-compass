import { describe, expect, it } from "vitest";
import { documentConversionTargets } from "./document-conversion";

describe("Belge türünü tekrar değiştirme", () => {
  it("satış tekrar siparişe veya teklife alınabilir", () => {
    expect(documentConversionTargets("sale", false, "received")).toEqual(["quote", "order"]);
  });
  it("sipariş tekrar teklife veya satışa alınabilir", () => {
    expect(documentConversionTargets("order", false, "received")).toEqual(["quote", "sale"]);
  });
  it("geri alınan teklif tekrar siparişe veya satışa çevrilebilir", () => {
    expect(documentConversionTargets("quote", false, "received")).toEqual(["order", "sale"]);
  });
  it("arşivlenmiş belgeler dönüştürülemez", () => {
    expect(documentConversionTargets("sale", true, "received")).toEqual([]);
  });
  it("iptal edilmiş belgeler dönüştürülemez", () => {
    expect(documentConversionTargets("sale", false, "cancelled")).toEqual([]);
  });
});