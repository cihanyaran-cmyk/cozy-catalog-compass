// Ürün arama yardımcısı: ad / kod / barkod yazılarak ürün bulunur.
// Türkçe karakter ve büyük-küçük harf farkı arama sonucunu etkilemez.

export type SearchableProduct = {
  id: string;
  name: string;
  code?: string | null;
  barcode?: string | null;
};

const TR_REPLACEMENTS: Array<[RegExp, string]> = [
  [/ı/g, "i"],
  [/ş/g, "s"],
  [/ğ/g, "g"],
  [/ü/g, "u"],
  [/ö/g, "o"],
  [/ç/g, "c"],
];

export function normalizeTr(input: string): string {
  let s = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("tr");
  for (const [re, to] of TR_REPLACEMENTS) s = s.replace(re, to);
  return s.replace(/[^a-z0-9]/g, "");
}

export function productHaystack(p: SearchableProduct): string {
  return normalizeTr([p.name, p.code, p.barcode].filter(Boolean).join(" "));
}

export function filterProducts<T extends SearchableProduct>(
  products: readonly T[],
  query: string,
  limit = 50,
): T[] {
  const q = normalizeTr(query);
  if (!q) return products.slice(0, limit);
  return products.filter((p) => productHaystack(p).includes(q)).slice(0, limit);
}
