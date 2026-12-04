/**
 * Kasa / banka dekontu kuralları.
 *
 * Bankadan gelen-giden havale, banka masrafı / komisyon, açılış-devriye ve kasa
 * sayım düzeltmesi kayıtları cari gerektirmez; yalnızca kasa / banka hesabının
 * bakiyesini `cash_movements` üzerinden değiştirir (bkz. `CashWorkspace`).
 *
 * Kâr / zarar hesabında yalnızca **banka masrafı / komisyon** işletme gideridir.
 * Açılış-devriye, virman dekontu ve kasa sayım düzeltmesi gider değildir; bu
 * yüzden `expense-report` bu başlıkları `NON_OPERATING_TITLES` üzerinden eler.
 */

export type DekontKind =
  | "incoming"
  | "outgoing"
  | "bank_fee"
  | "opening"
  | "transfer"
  | "count"
  | "other";

/** Dekont türü seçimindeki kullanıcıya gösterilen ad. */
export const DEKONT_KIND_LABELS: Record<DekontKind, string> = {
  incoming: "Gelen havale / EFT dekontu",
  outgoing: "Giden havale / EFT dekontu",
  bank_fee: "Banka masrafı / komisyon dekontu",
  opening: "Açılış / devir bakiyesi dekontu",
  transfer: "Kasa ↔ banka virman dekontu",
  count: "Kasa sayım düzeltmesi",
  other: "Diğer dekont",
};

/** Dekont türünün kasa hareketine yazılan başlığı (kategori). */
export const DEKONT_KIND_CATEGORIES: Record<DekontKind, string> = {
  incoming: "Gelen havale / EFT (dekont)",
  outgoing: "Giden havale / EFT (dekont)",
  bank_fee: "Banka masrafı / komisyon",
  opening: "Açılış / devir bakiyesi",
  transfer: "Banka virman dekontu",
  count: "Kasa sayım düzeltmesi",
  other: "Dekont — diğer",
};

export const DEKONT_KINDS: readonly DekontKind[] = [
  "incoming",
  "outgoing",
  "bank_fee",
  "opening",
  "transfer",
  "count",
  "other",
];

/** Başlık seçilmediğinde kullanılan nötr dekont başlığı. */
export const DEKONT_FALLBACK_CATEGORY = DEKONT_KIND_CATEGORIES.other;

/** Tüm dekont başlıkları — dekont penceresindeki başlık listesi. */
export const DEKONT_CATEGORIES: readonly string[] = DEKONT_KINDS.map(
  (kind) => DEKONT_KIND_CATEGORIES[kind],
);

/** Tek işletme gideri sayılan dekont türü. */
export const OPERATING_DEKONT_KIND: DekontKind = "bank_fee";

/**
 * Gider sayılmayan dekont başlıkları: açılış / devir, virman ve kasa sayım
 * düzeltmesi bir gider değildir. Cari hareketi olmadıkları için cari işlemleri
 * de düşülmez; bu yüzden ayrı liste tutulur.
 */
export const NON_OPERATING_DEKONT_CATEGORIES: ReadonlySet<string> = new Set(
  DEKONT_KINDS.filter((kind) => kind !== OPERATING_DEKONT_KIND).map(
    (kind) => DEKONT_KIND_CATEGORIES[kind],
  ),
);

/** Başlık bir dekont başlığı mı? */
export function isDekontCategory(category: string | null | undefined): boolean {
  return DEKONT_CATEGORIES.includes((category ?? "").trim());
}

/** Başlığın dekont türü; dekont başlığı değilse `null`. */
export function dekontKindOf(category: string | null | undefined): DekontKind | null {
  const text = (category ?? "").trim();
  if (!text) return null;
  return DEKONT_KINDS.find((kind) => DEKONT_KIND_CATEGORIES[kind] === text) ?? null;
}

/** Dekont türünün başlığı. */
export function dekontCategoryOf(kind: DekontKind): string {
  return DEKONT_KIND_CATEGORIES[kind];
}

/** Dekont türü işletme gideri mi? Yalnızca banka masrafı / komisyon giderdir. */
export function isOperatingDekont(category: string | null | undefined): boolean {
  return dekontKindOf(category) === OPERATING_DEKONT_KIND;
}

/**
 * Dekont türünün zorunlu yönü: gelen havale giriş, giden havale ve banka
 * masrafı çıkıştır. Açılış, virman ve sayım düzeltmesinde yönü kullanıcı seçer,
 * bu yüzden `null` döner.
 */
export function dekontDirection(kind: DekontKind): "in" | "out" | null {
  if (kind === "incoming") return "in";
  if (kind === "outgoing" || kind === "bank_fee") return "out";
  return null;
}

/** Yönü kullanıcıya bırakılan dekont türleri (açılış, virman, sayım, diğer). */
export function dekontNeedsDirection(kind: DekontKind | null): boolean {
  return kind !== null && dekontDirection(kind) === null;
}

/** Başlığa karşılık gelen tür yoksa `other` kabul edilir. */
export function normalizeDekontKind(category: string | null | undefined): DekontKind {
  return dekontKindOf(category) ?? "other";
}
