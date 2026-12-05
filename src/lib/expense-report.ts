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
 *
 * “Ödeme yapılmadı (cariye işle)” seçilerek kaydedilen giderler kasa satırı
 * oluşturmaz: tutar cariye işlenir ve notu `Masraf (Başlık): açıklama` olur.
 * Bu satırlar `deferredExpenseRowsOf` ile okunur; her gider tek kaynaktan
 * geldiği için toplamda tam olarak bir kez sayılır.
 */
import {
  CUSTOMER_REFUND_CATEGORY,
  FALLBACK_CATEGORY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
  cleanEntryDescription,
  parseExpenseNote,
} from "./finance-entry";
import { NON_OPERATING_DEKONT_CATEGORIES } from "./dekont";
import { safeDate } from "./format";
import { PAYROLL_SCOPES } from "./payroll";

/** Gün metni biçimi (`YYYY-AA-GG`); bozuk değerler bu kalıpla elenir. */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * İstanbul günü. `en-CA` kısa tarih biçimi `YYYY-AA-GG` üretir; ortam biçimi
 * farklı dönerse (tam ICU olmayan tarayıcı) sonuç `ISO_DAY` ile doğrulanır.
 */
const istanbulDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Rapora giren kasa hareketi (sorgu `cash_accounts(name)` ilişkisini de getirir). */
export type ExpenseMovement = {
  id: string;
  direction: string;
  category: string | null;
  amount: number | string;
  description?: string | null;
  /** Veritabanı alanı; boş/bozuk gelse de tarih yardımcıları çökmez. */
  created_at?: string | null;
  cancelled_at?: string | null;
  ref_type?: string | null;
  ref_id?: string | null;
  /**
   * İlişkili hesap. PostgREST `cash_accounts(name)` ilişkisini nesne ya da dizi
   * olarak döndürebilir; okuma `toExpenseRow` içinde tek noktadan güvenli yapılır.
   */
  cash_accounts?: { name: string | null } | { name: string | null }[] | null;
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
  /**
   * Giderin kaynağı: `account` = kasa / banka çıkışı (fiş bu ekrandan düzeltilir),
   * `deferred` = ödeme yapılmadı, tutar cariye işlendi (kasa satırı yoktur; kayıt
   * cari ekranından düzeltilir).
   */
  source?: ExpenseRowSource;
};

/** Gider satırının kaynağı. */
export type ExpenseRowSource = "account" | "deferred";

/** Ödemesiz cari giderinin fiş listesindeki hesap etiketi (kasa satırı yoktur). */
export const DEFERRED_EXPENSE_ACCOUNT = "Cariye işlendi";

/** Ödemesiz cari giderinin kayıt türü; bu ekranda düzenlenemez (kasa hareketi değildir). */
export const DEFERRED_EXPENSE_REF_TYPE = "expense_deferred";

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
  const parsed = safeDate(iso);
  if (!parsed) return "";
  const day = istanbulDay.format(parsed);
  return ISO_DAY.test(day) ? day : "";
}

/**
 * Güvenli gün metni (`YYYY-AA-GG`): `null`, `undefined` ve kısa/bozuk
 * değerlerde boş metin döner; `.slice()` çağrısı hiçbir zaman çökmez.
 */
export function expenseDay(value: string | null | undefined): string {
  return String(value ?? "").slice(0, 10);
}

/** Geçerli bir gün metni mi (`YYYY-AA-GG`)? */
export function isExpenseDay(value: string | null | undefined): boolean {
  return ISO_DAY.test(expenseDay(value));
}

/** Gün (YYYY-AA-GG) seçilen aralıkta mı? Boş sınır sınırsız sayılır. */
export function withinRange(date: string, from?: string | null, to?: string | null): boolean {
  if (!date) return false;
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

/**
 * İlişkili kasa/banka hesabının adı.
 *
 * PostgREST `cash_accounts(name)` ilişkisini tekil nesne ya da (ilişki tekilliği
 * garanti değilse) dizi olarak döndürebilir; ayrıca hesap silinmişse `null`
 * gelir. Her durumda metin döner: `row.account` fiş listesinde güvenle yazılır.
 */
function accountNameOf(value: unknown): string {
  const first = Array.isArray(value) ? value[0] : value;
  const name = (first as { name?: string | null } | null | undefined)?.name;
  return String(name ?? "").trim();
}

/** Tek hareketi rapor satırına çevirir. */
export function toExpenseRow(
  movement: ExpenseMovement,
  counterpart: ExpenseCounterpart = null,
): ExpenseRow {
  return {
    id: String(movement.id ?? ""),
    date: expenseDate(movement.created_at),
    title: expenseTitle(movement, counterpart),
    account: accountNameOf(movement.cash_accounts),
    description: cleanEntryDescription(movement.description),
    amount: roundMoney(Number(movement.amount)),
    refType: String(movement.ref_type ?? "").trim() || null,
    source: "account",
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

/** Cariye işlenen (ödemesiz) gider kaydı: müşteri `payments` ya da tedarikçi düzeltmesi. */
export type ExpenseDeferredRecord = {
  id?: string | null;
  amount?: number | string | null;
  /** `payments.note` ya da `supplier_balance_adjustments.description` alanı. */
  description?: string | null;
  created_at?: string | null;
};

/**
 * Ödemesiz gider kaydını rapor satırına çevirir.
 *
 * Yalnızca `Masraf (Başlık): açıklama` biçimindeki kayıtlar gider sayılır; diğer
 * cari hareketleri (tahsilat, iade, dekont, avans) rapora girmez. Böylece kasa
 * satırı olmayan gider de toplamda tam olarak bir kez görünür.
 */
export function toDeferredExpenseRow(record: ExpenseDeferredRecord): ExpenseRow | null {
  const parsed = parseExpenseNote(record.description);
  if (!parsed) return null;
  return {
    id: String(record.id ?? ""),
    date: expenseDate(record.created_at),
    title: parsed.title,
    account: DEFERRED_EXPENSE_ACCOUNT,
    description: parsed.description,
    amount: roundMoney(Number(record.amount)),
    refType: DEFERRED_EXPENSE_REF_TYPE,
    source: "deferred",
  };
}

/** Cariye işlenen gider satırları: başlık ve tarih aralığı süzülür, tarihe göre sıralanır. */
export function deferredExpenseRowsOf(
  records: ExpenseDeferredRecord[],
  range: { from?: string | null; to?: string | null } = {},
): ExpenseRow[] {
  const rows: ExpenseRow[] = [];
  for (const record of records) {
    const row = toDeferredExpenseRow(record);
    if (!row) continue;
    if (!isOperatingExpenseTitle(row.title)) continue;
    if (!withinRange(row.date, range.from, range.to)) continue;
    rows.push(row);
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "tr"));
}

/**
 * Gider kaynaklarını (kasa fişleri + cariye işlenenler) tek listeye indirger.
 * Her kayıt yalnızca bir kaynaktan geldiği için toplam çift sayılmaz.
 */
export function mergeExpenseRows(...groups: ExpenseRow[][]): ExpenseRow[] {
  return groups
    .flat()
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
