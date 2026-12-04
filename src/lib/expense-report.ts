/**
 * Gider özeti kuralları: yalnızca işletme giderlerini (kira, elektrik/su,
 * nakliye, mutfak, maaş…) kasa / banka çıkışlarından gider başlığına göre
 * gruplar. İptal edilen hareketler, kasa/banka virmanları ve cari hareketleri
 * (müşteri iadesi, tedarikçi ödemesi) gider sayılmaz; genel toplama girmez.
 */
import {
  CUSTOMER_REFUND_CATEGORY,
  FALLBACK_CATEGORY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
  cleanEntryDescription,
} from "./finance-entry";
import { NON_OPERATING_DEKONT_CATEGORIES } from "./dekont";

/** Rapora giren kasa hareketi (sorgu `cash_accounts(name)` ilişkisini de getirir). */
export type ExpenseMovement = {
  id: string;
  direction: string;
  category: string | null;
  amount: number | string;
  description?: string | null;
  created_at: string;
  cancelled_at?: string | null;
  ref_type?: string | null;
  ref_id?: string | null;
  cash_accounts?: { name: string | null } | null;
};

/** Hareketin karşı ucundaki cari türü; cari yoksa `null`. */
export type ExpenseCounterpart = "customer" | "supplier" | null;

export type ExpenseRow = {
  id: string;
  /** İstanbul günü (YYYY-AA-GG) — tarih aralığı süzgeci bununla çalışır. */
  date: string;
  title: string;
  account: string;
  description: string;
  amount: number;
};

export type ExpenseGroup = { title: string; count: number; total: number };

export function roundMoney(value: number): number {
  const n = Number(value || 0);
  return Math.round(n * 100) / 100;
}

/**
 * Gider sayılmayan başlıklar: cari hareketleri, kasa/banka virmanları ve
 * gider olmayan dekont başlıkları (açılış / devir, virman, kasa sayım
 * düzeltmesi, gelen-giden havale). Yalnızca `Banka masrafı / komisyon`
 * dekontu işletme gideridir.
 */
export const NON_OPERATING_TITLES: ReadonlySet<string> = new Set([
  CUSTOMER_REFUND_CATEGORY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
  ...NON_OPERATING_DEKONT_CATEGORIES,
]);

/** Başlık işletme gideri mi? Cari hareketleri ve virman başlıkları gider değildir. */
export function isOperatingExpenseTitle(title: string | null | undefined): boolean {
  return !NON_OPERATING_TITLES.has((title ?? "").trim());
}

/** Virman kayıt türleri (`virman`, `virman_internal`); cari transferleri de virmandır. */
function isTransferRefType(refType: string | null | undefined): boolean {
  return (refType ?? "").trim().startsWith("virman");
}

/**
 * Gider sayılan hareket: çıkış, iptal edilmemiş, virman / cari ödeme kaydı
 * olmayan ve başlığı işletme gideri olan hareket.
 */
export function isExpenseRow(movement: ExpenseMovement): boolean {
  if (movement.direction !== "out") return false;
  if (movement.cancelled_at) return false;
  if (isTransferRefType(movement.ref_type)) return false;
  if ((movement.ref_type ?? "") === "supplier_payment") return false;
  return isOperatingExpenseTitle(movement.category);
}

/**
 * Gider başlığı. `Virman` başlığıyla eski kaydedilmiş hareketler karşı uçtaki
 * cari türüne göre `Müşteri İadesi` / `Tedarikçi ödemesi` olarak okunur; bu
 * başlıklar özetten elenir (bkz. `isOperatingExpenseTitle`).
 */
export function expenseTitle(
  movement: ExpenseMovement,
  counterpart: ExpenseCounterpart = null,
): string {
  const raw = (movement.category ?? "").trim();
  if (raw && raw !== TRANSFER_CATEGORY) return raw;
  if (counterpart === "customer") return CUSTOMER_REFUND_CATEGORY;
  if (counterpart === "supplier") return SUPPLIER_PAYMENT_CATEGORY;
  return raw || FALLBACK_CATEGORY;
}

/** Hareketin İstanbul günü; geçersiz tarihte boş metin döner. */
export function expenseDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

/** Gün (YYYY-AA-GG) seçilen aralıkta mı? Boş sınır sınırsız sayılır. */
export function withinRange(date: string, from?: string | null, to?: string | null): boolean {
  if (!date) return false;
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

/** Tek hareketi rapor satırına çevirir. */
export function toExpenseRow(
  movement: ExpenseMovement,
  counterpart: ExpenseCounterpart = null,
): ExpenseRow {
  return {
    id: movement.id,
    date: expenseDate(movement.created_at),
    title: expenseTitle(movement, counterpart),
    account: movement.cash_accounts?.name ?? "",
    description: cleanEntryDescription(movement.description),
    amount: roundMoney(Number(movement.amount)),
  };
}

/**
 * Gider satırları: iptaller, virmanlar ve cari hareketleri (başlık bazında da)
 * elenir, tarih aralığı uygulanır ve satırlar tarihe göre yeniden eskiye sıralanır.
 */
export function expenseRowsOf(
  movements: ExpenseMovement[],
  counterpartOf: (movement: ExpenseMovement) => ExpenseCounterpart = () => null,
  range: { from?: string | null; to?: string | null } = {},
): ExpenseRow[] {
  return movements
    .filter(isExpenseRow)
    .map((movement) => toExpenseRow(movement, counterpartOf(movement)))
    .filter((row) => isOperatingExpenseTitle(row.title))
    .filter((row) => withinRange(row.date, range.from, range.to))
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "tr"));
}

/** Başlığa göre toplar: tutar büyükten küçüğe, `Diğer` her zaman en sonda. */
export function groupExpenses(rows: ExpenseRow[]): ExpenseGroup[] {
  const groups = new Map<string, ExpenseGroup>();
  for (const row of rows) {
    const group = groups.get(row.title) ?? { title: row.title, count: 0, total: 0 };
    group.count += 1;
    group.total = roundMoney(group.total + row.amount);
    groups.set(row.title, group);
  }
  return [...groups.values()].sort((a, b) => {
    if (a.title === FALLBACK_CATEGORY && b.title !== FALLBACK_CATEGORY) return 1;
    if (b.title === FALLBACK_CATEGORY && a.title !== FALLBACK_CATEGORY) return -1;
    return b.total - a.total || a.title.localeCompare(b.title, "tr");
  });
}

/** Genel toplam ve işlem adedi. */
export function expenseTotals(rows: ExpenseRow[]): { count: number; total: number } {
  return {
    count: rows.length,
    total: roundMoney(rows.reduce((sum, row) => sum + row.amount, 0)),
  };
}
