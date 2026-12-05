/**
 * Gider fişi (kasa / banka çıkışı) düzeltme ve silme kuralları.
 *
 * Gider raporundaki fiş listesi (`ExpenseReport`) ile Kasa & Finans ekranı
 * (`CashWorkspace`) aynı role-checked veritabanı işlemlerini kullanır:
 * `revise_cash_movement` (tutar / başlık / açıklama / hesap düzeltmesi ve iptal)
 * ile `set_cash_movement_date` (hareket günü). Böylece iki ekrandan yapılan
 * düzeltme aynı denetim kaydını, aynı bakiye etkisini ve aynı korumaları üretir.
 *
 * Personel ve ortak bordro satırları (`ref_type` = `personnel_payment` /
 * `partner_payment`) bu ekrandan düzenlenemez veya silinemez: kişi bakiyesi,
 * avans ve kasa satırı TEK veritabanı işleminde birlikte iptal edilmelidir; bu
 * da yalnızca `cancel_personnel_movement` fonksiyonundan geçer (bkz. `payroll`).
 */
import { expenseCategoryNames } from "./cash-workspace";
import { isDekontCategory } from "./dekont";
import { DEFERRED_EXPENSE_REF_TYPE, expenseDate } from "./expense-report";
import {
  FALLBACK_CATEGORY,
  NO_PARTY,
  TRANSFER_CATEGORY,
  cleanEntryDescription,
  resolveCategory,
  type FinanceEntryValues,
  type FinanceMode,
} from "./finance-entry";
import { isPayrollCashRef } from "./payroll";

/** Düzeltme / iptal için gereken kasa hareketi alanları. */
export type EditableExpenseMovement = {
  id: string;
  /** Hesap silinmiş / boş gelirse düzeltme reddedilir, ekran çökmez. */
  account_id?: string | null;
  direction?: string | null;
  category?: string | null;
  amount?: number | string | null;
  description?: string | null;
  /** Boş veya geçersiz gelse de tarih yardımcıları çökmez. */
  created_at?: string | null;
  cancelled_at?: string | null;
  ref_type?: string | null;
  supplier_id?: string | null;
  due_date?: string | null;
  document_no?: string | null;
};

/** `revise_cash_movement` çağrı parametreleri (gider fişi düzeltmesi). */
export type ExpenseReviseArgs = {
  _id: string;
  _account: string;
  _direction: "in" | "out";
  _amount: number;
  _category: string;
  _description: string;
  _supplier?: string;
  _due?: string;
  _document?: string;
};

/** Gider fişi iptali (soft delete): tutar ve hesap etkisi veritabanında geri alınır. */
export type ExpenseCancelArgs = ExpenseReviseArgs & { _cancel: true };

const text = (value: string | null | undefined) => String(value ?? "").trim();

/** Tutar alanı boş / bozuk geldiğinde `0` (veritabanı kendi doğrulamasını yapar). */
const finiteAmount = (value: number | string | null | undefined) => {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
};

/**
 * Bu kasa satırı personel / ortak bordro satırı mı?
 * Evet ise düzenleme ve silme düğmeleri kilitlidir.
 */
export function expenseEditLocked(refType?: string | null): boolean {
  return isPayrollCashRef(refType);
}

/**
 * Kasa hareketi olmayan gider satırı mı? “Ödeme yapılmadı (cariye işle)”
 * seçilerek kaydedilen giderler kasa / banka bakiyesini değiştirmez: tutar
 * cariye işlenir (`payments` / `supplier_balance_adjustments`) ve not
 * `Masraf (Başlık): açıklama` olur. `revise_cash_movement` ile düzeltilemez ve
 * bu ekrandan silinemez; düzeltme cari ekranından yapılır.
 */
export function isDeferredExpenseRow(refType?: string | null): boolean {
  return text(refType) === DEFERRED_EXPENSE_REF_TYPE;
}

/** Gider fişi hangi modda düzenlenir? Banka masrafı dekontu ise dekont modunda. */
export function expenseEditMode(
  movement?: Pick<EditableExpenseMovement, "category"> | null,
): FinanceMode {
  return isDekontCategory(movement?.category) ? "dekont" : "out";
}

/**
 * Veritabanı hareketini düzenleme formuna çevirir.
 *
 * Cari alanları boş bırakılır ve cari türü `none` olur: gider fişi cari
 * hareketine dönüşmemeli, başlık (gider başlığı) korunmalıdır. Tedarikçi
 * bağlantısı varsa düzeltme sırasında `_supplier` ile aynen geri yazılır
 * (bkz. `expenseReviseArgs`).
 */
export function expenseEditValues(movement: EditableExpenseMovement): FinanceEntryValues {
  const amount = Number(movement.amount ?? 0);
  const base: FinanceEntryValues = {
    mode: expenseEditMode(movement),
    account_id: text(movement.account_id),
    direction: "out",
    category: text(movement.category),
    amount: Number.isFinite(amount) ? String(amount) : "",
    description: cleanEntryDescription(movement.description),
    customer_id: NO_PARTY,
    supplier_id: NO_PARTY,
    out_party_kind: "none",
    source_kind: "account",
    source_id: "",
    target_kind: "account",
    target_id: "",
    party_kind: "customer",
    party_id: "",
    due_date: text(movement.due_date),
    document_no: text(movement.document_no),
    date: expenseDate(movement.created_at),
  };
  return { ...base, category: resolveCategory(base) };
}

/**
 * Düzeltme parametreleri. Veritabanı `due_date` / `document_no` alanlarını her
 * zaman yazar; bu yüzden formda boş bırakılsalar bile hareketin mevcut değerleri
 * korunur. Tedarikçi bağlantısı da aynı şekilde korunur.
 */
export function expenseReviseArgs(
  movement: EditableExpenseMovement,
  values: FinanceEntryValues,
): ExpenseReviseArgs {
  const category = resolveCategory(values);
  const supplier = text(movement.supplier_id);
  const due = text(values.due_date) || text(movement.due_date);
  const document = text(values.document_no) || text(movement.document_no);
  return {
    _id: movement.id,
    _account: text(values.account_id) || text(movement.account_id),
    _direction: values.direction === "in" ? "in" : "out",
    _amount: finiteAmount(values.amount),
    _category: category,
    _description: text(values.description) || category,
    ...(supplier ? { _supplier: supplier } : {}),
    ...(due ? { _due: due } : {}),
    ...(document ? { _document: document } : {}),
  };
}

/**
 * İptal (silme) parametreleri. Tutar, başlık ve açıklama hareketin kendi
 * değerleridir; veritabanı iptalde tutarı değiştirmez, hesap bakiyesindeki
 * etkiyi geri alır ve satırı `cancelled_at` ile arşivler.
 */
export function expenseCancelArgs(movement: EditableExpenseMovement): ExpenseCancelArgs {
  const supplier = text(movement.supplier_id);
  const due = text(movement.due_date);
  const document = text(movement.document_no);
  return {
    _id: movement.id,
    _account: text(movement.account_id),
    _direction: movement.direction === "in" ? "in" : "out",
    _amount: finiteAmount(movement.amount),
    _category: text(movement.category) || FALLBACK_CATEGORY,
    _description: text(movement.description),
    _cancel: true,
    ...(supplier ? { _supplier: supplier } : {}),
    ...(due ? { _due: due } : {}),
    ...(document ? { _document: document } : {}),
  };
}

/**
 * Düzenleme penceresindeki başlık listesi: varsayılan gider başlıkları, kayıtlı
 * başlıklar ve hareketin kendi başlığı. Virman ve dekont başlıkları sunulmaz
 * (dekont kaydı kendi kapalı listesini kullanır, bkz. `allowedCategories`).
 */
export function expenseEditCategories(
  custom: readonly (string | null | undefined)[] | null | undefined,
  current?: string | null,
): string[] {
  const own = text(current);
  return expenseCategoryNames([...(custom ?? []), isDekontCategory(own) ? "" : own]).filter(
    (name) => name !== TRANSFER_CATEGORY && !isDekontCategory(name),
  );
}
