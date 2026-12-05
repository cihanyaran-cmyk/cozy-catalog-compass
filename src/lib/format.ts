const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const dt = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Istanbul",
});
const d = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Europe/Istanbul",
});

/** Boş / geçersiz alanlar için gösterilen yedek metin. */
export const EMPTY_VALUE = "—";

/**
 * Güvenli tarih ayrıştırma.
 *
 * `Intl.DateTimeFormat.format` geçersiz tarihte `RangeError: Invalid time value`
 * atar; veritabanından `null` / `undefined` ya da bozuk bir tarih geldiğinde
 * ekranın çökmemesi için tüm tarih biçimleri bu yardımcıdan geçer.
 * Ayrıştırılamayan değerde `null` döner.
 */
export function safeDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Tutar biçimi; `null`, boş veya sayı olmayan değerde `₺0,00` gösterir. */
export const formatTL = (v: number | string | null | undefined) => {
  const n = Number(v ?? 0);
  return tl.format(Number.isFinite(n) ? n : 0);
};

/** Tarih + saat biçimi; boş veya geçersiz değerde "—" döner (asla çökmez). */
export const formatDateTime = (v: string | number | Date | null | undefined) => {
  const date = safeDate(v);
  return date ? dt.format(date) : EMPTY_VALUE;
};

/** Gün.Ay.Yıl biçimi; boş veya geçersiz değerde "—" döner (asla çökmez). */
export const formatDate = (v: string | number | Date | null | undefined) => {
  const date = safeDate(v);
  return date ? d.format(date) : EMPTY_VALUE;
};

export const ROLE_LABELS = {
  admin: "Yönetici",
  sales: "Satış Personeli",
  warehouse: "Depo Personeli",
  accounting: "Muhasebe",
} as const;
export type AppRole = keyof typeof ROLE_LABELS;
