import { describe, it, expect } from "vitest";
import { filterProducts, normalizeTr, type SearchableProduct } from "./product-search";

const P: SearchableProduct[] = [
  { id: "1", name: "Köşe Koltuk Takımı", code: "U0001", barcode: "8690000000001" },
  { id: "2", name: "Yemek Masası", code: "U0002", barcode: null },
  { id: "3", name: "Şişli Sehpa", code: "U0003", barcode: null },
];

const ids = (r: SearchableProduct[]) => r.map((p) => p.id);

describe("ürün arama", () => {
  it("isim parçasıyla bulur", () => {
    expect(ids(filterProducts(P, "koltuk"))).toEqual(["1"]);
  });
  it("ürün koduyla bulur", () => {
    expect(ids(filterProducts(P, "u0002"))).toEqual(["2"]);
  });
  it("barkodla bulur", () => {
    expect(ids(filterProducts(P, "8690000000001"))).toEqual(["1"]);
  });
  it("büyük/küçük harf ve Türkçe karakter fark etmez", () => {
    expect(ids(filterProducts(P, "SIŞLİ"))).toEqual(["3"]);
    expect(ids(filterProducts(P, "sislI"))).toEqual(["3"]);
    expect(ids(filterProducts(P, "YEMEK"))).toEqual(["2"]);
  });
  it("boş aramada tüm ürünleri döndürür", () => {
    expect(ids(filterProducts(P, "   "))).toEqual(["1", "2", "3"]);
  });
  it("eşleşme yoksa boş döndürür", () => {
    expect(filterProducts(P, "xxyz")).toEqual([]);
  });
  it("sonuç sayısı sınırlandırılır", () => {
    const many: SearchableProduct[] = Array.from({ length: 200 }, (_, i) => ({
      id: String(i),
      name: `Ürün ${i}`,
      code: null,
      barcode: null,
    }));
    expect(filterProducts(many, "urun").length).toBe(50);
  });
  it("Türkçe normalleştirme harf ve boşlukları atar", () => {
    expect(normalizeTr("Şişli Sehpa")).toBe("sislisehpa");
    expect(normalizeTr("İNEGÖL")).toBe("inegol");
  });
});
