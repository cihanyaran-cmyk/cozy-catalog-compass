/**
 * İşletme giderleri (masraf) raporu kuralları: yalnızca gerçek işletme
 * giderlerini (kira, elektrik/su, nakliye, mutfak, personel, banka masrafı…)
 * kasa / banka çıkışlarından gider başlığına göre gruplar.
 *
 * Gider sayılmayanlar: iptal edilen hareketler, kasa/banka virmanları, cari
 * hareketleri (müşteri tahsilatı / iadesi, tedarikçi ödemesi) ve gider olmayan
 * dekontlar (açılış/devir, virman, kasa sayım düzeltmesi). Ortak ödemeleri
 * (`partner_payment`) de standart işletme gideri toplamına ve listesine girmez;
 * gizlilik gereği yalnızca yöneticiye ayrı bilgi satırı olarak gösterilir.
 */
import {
  CUSTOMER_REFUND_CATEGORY,
  FALLBACK_CATEGORY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
  cleanEntryDescription,
} from "./finance-entry";
import { NON_OPERATING_DEKONT_CATEGORIES } from "./dekont";
import { PAYROLL_SCOPES } from "./payroll";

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
  /**
   * Kasa hareketinin kayıt türü (`ref_type`). Personel / ortak bordro satırları
   * (`personnel_payment`, `partner_payment`) fiş listesinde kilitlidir: yalnızca
   * bordro ekranından iptal edilebilirler (bkz. `expense-edit`).
   */
  refType?: string | null;
};

export type ExpenseGroup = { title: string; count: number; total: number };

export function roundMoney(value: number): number {
  const n = Number(value || 0);
  return Math.round(n * 100) / 100;
}

/** Personel ödemelerinin kasa başlığı; işletme gideri sayılır (ayrı kartta toplanır). */
export const PERSONNEL_EXPENSE_CATEGORY = PAYROLL_SCOPES.staff.expenseCategory;

/** Ortak ödemelerinin kasa başlığı; standart işletme gideri değildir. */
export const PARTNER_PAYMENT_CATEGORY = PAYROLL_SCOPES.partner.expenseCategory;

/** Ortak ödeme hareketinin `ref_type` değeri (`Ortak Ödemeleri` başlığı değişse de tanınır). */
export const PARTNER_PAYMENT_REF_TYPE = PAYROLL_SCOPES.partner.cashRefType;

/**
 * Gider sayılmayan başlıklar: cari hareketleri, kasa/banka virmanları, ortak
 * ödemeleri ve gider olmayan dekont başlıkları (açılış / devir, virman, kasa
 * sayım düzeltmesi, gelen-giden havale). Yalnızca `Banka masrafı / komisyon`
 * dekontu işletme gideridir.
 */
export const NON_OPERATING_TITLES: ReadonlySet<string> = new Set([
  CUSTOMER_REFUND_CATEGORY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
  PARTNER_PAYMENT_CATEGORY,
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
 * Gider adayı: çıkış, iptal edilmemiş, virman veya tedarikçi ödemesi kaydı
 * olmayan hareket. Ortak ödemeleri burada elenmez; ayrı raporlanır.
 */
function isExpenseCandidate(movement: ExpenseMovement): boolean {
  if (movement.direction !== "out") return false;
  if (movement.cancelled_at) return false;
  if (isTransferRefType(movement.ref_type)) return false;
  if ((movement.ref_type ?? "").trim() === "supplier_payment") return false;
  return true;
}

/**
 * Ortak ödeme hareketi mi? Hem `ref_type` (`partner_payment`) hem kasa başlığı
 * (`Ortak Ödemeleri`) ile tanınır; gizlilik gereği standart gider raporunda
 * gösterilmez, yalnızca yöneticiye ayrı bilgi satırı olarak verilir.
 */
export function isPartnerPayment(movement: ExpenseMovement): boolean {
  return (
    (movement.ref_type ?? "").trim() === PARTNER_PAYMENT_REF_TYPE ||
    (movement.category ?? "").trim() === PARTNER_PAYMENT_CATEGORY
  );
}

/**
 * Gider sayılan hareket: çıkış, iptal edilmemiş, virman / cari ödeme / ortak
 * ödemesi kaydı olmayan ve başlığı işletme gideri olan hareket.
 */
export function isExpenseRow(movement: ExpenseMovement): boolean {
  if (!isExpenseCandidate(movement)) return false;
  if (isPartnerPayment(movement)) return false;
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
    refType: (movement.ref_type ?? "").trim() || null,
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

/**
 * Ortak ödeme satırları: standart işletme gideri listesine ve toplamına
 * GİRMEZ. Yalnızca yöneticinin göreceği gizlilik bilgi satırı için üretilir.
 */
export function partnerPaymentRowsOf(
  movements: ExpenseMovement[],
  counterpartOf: (movement: ExpenseMovement) => ExpenseCounterpart = () => null,
  range: { from?: string | null; to?: string | null } = {},
): ExpenseRow[] {
  return movements
    .filter((movement) => isExpenseCandidate(movement) && isPartnerPayment(movement))
    .map((movement) => toExpenseRow(movement, counterpartOf(movement)))
    .filter((row) => withinRange(row.date, range.from, range.to))
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "tr"));
}

/** Belirli bir başlıktaki giderlerin toplamı (ör. personel giderleri kartı). */
export function expenseTotalOfTitle(rows: ExpenseRow[], title: string): number {
  const key = (title ?? "").trim();
  return roundMoney(
    rows.filter((row) => row.title === key).reduce((sum, row) => sum + row.amount, 0),
  );
}

/** Kategori payının genel toplam içindeki yüzdesi (onda bir duyarlıkla). */
export function expenseSharePercent(part: number, total: number): number {
  const base = Number(total || 0);
  if (!base) return 0;
  return Math.round((Number(part || 0) / base) * 1000) / 10;
}
