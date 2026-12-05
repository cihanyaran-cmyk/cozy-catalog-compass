/**
 * Tahsilat (`payments`) ve tedarikçi ödemesi (`supplier_payments`) düzeltme kuralları.
 *
 * Cari ekstrelerindeki “Tahsilatı Düzenle” penceresi (`PaymentEditButton`) ile
 * Kasa & Finans ekranındaki düzeltme yolu aynı kuralları kullanır:
 *
 * - Bağlı kasa hareketi varsa tutar / başlık / açıklama `revise_cash_movement`
 *   ile düzeltilir; para yönü ve bağlı belge veritabanı tarafından korunur.
 * - Hesap veya cari değişiyorsa eski kayıt `cancel_payment` ile iptal edilip
 *   yenisi role-checked yoldan yazılır (`payments` / `supplier_payments` insert
 *   + `payment_to_cash` / `apply_supplier_payment` trigger'ı). Böylece eski
 *   hesabın bakiyesi geri alınır, yeni hesabın bakiyesi eklenir; çift sayım olmaz.
 * - Eski “Finansal İşlem Ekle” akışı kasa satırını cari kaydına BAĞLAMADAN
 *   yazıyordu (`ref_type` boş, `payments.account_id` boş). Bu satırlar
 *   `isLegacyPaymentCashRow` ile (aynı tutar + aynı zaman damgası) tanınır:
 *   hesap oradan doldurulur ve düzeltmede satır `cancelled_at` ile iptal edilir,
 *   aksi halde aynı tahsilat kasa bakiyesinde iki kez görünür.
 */
import { expenseCancelArgs, type EditableExpenseMovement } from "./expense-edit";
import { expenseDate } from "./expense-report";
import {
  COLLECTION_CATEGORY,
  NO_PARTY,
  SUPPLIER_PAYMENT_CATEGORY,
  cleanEntryDescription,
  hasParty,
  paymentDescriptionLabel,
  resolveCategory,
  type FinanceEntryValues,
} from "./finance-entry";

/** Düzeltilen kayıt türü: müşteri tahsilatı ya da tedarikçi ödemesi. */
export type PaymentEditKind = "customer" | "supplier";

/** `payments` / `supplier_payments` satırının düzeltmede gereken alanları. */
export type EditablePayment = {
  customer_id?: string | null;
  supplier_id?: string | null;
  account_id?: string | null;
  amount?: number | string | null;
  note?: string | null;
  created_at?: string | null;
  sale_id?: string | null;
  method?: string | null;
};

/** Bağlı ya da bağlantısız kasa hareketi satırı. */
export type PaymentCashRow = EditableExpenseMovement;

/** Düzenleme penceresini besleyen kaynaklar (ödeme satırı + kasa hareketleri). */
export type PaymentEditSources = {
  kind: PaymentEditKind;
  /** Butona geçilen tutar: ödeme satırı okunamazsa yedek değer. */
  amount: number;
  /** Butona geçilen tarih: ödeme satırı okunamazsa yedek değer. */
  createdAt: string;
  payment?: EditablePayment | null | undefined;
  /** `ref_type='payment' | 'supplier_payment'` ile bağlı kasa hareketi. */
  movement?: PaymentCashRow | null | undefined;
  /** Bağlantısız eski kasa satırı (yalnızca müşteri tahsilatında aranır). */
  legacyCash?: PaymentCashRow | null | undefined;
};

/** Kaydın ilk (değişmemiş) hâli; kaydetmede “değişti mi?” karşılaştırması bununla yapılır. */
export type PaymentEditOrigin = {
  accountId: string;
  direction: "in" | "out";
  customerId: string;
  supplierId: string;
  saleId: string | null;
  method: string;
  /** Kaydın ilk günü (`YYYY-AA-GG`); tarih karşılaştırması bununla yapılır. */
  date: string;
  movementId: string | null;
  legacyCash: PaymentCashRow | null;
};

/** Kaydetme yolu: yalnızca tutar, bağlı hareketin düzeltmesi ya da iptal + yeniden kayıt. */
export type PaymentEditDecision = "amount" | "revise" | "repost";

const text = (value: string | null | undefined) => String(value ?? "").trim();

/** Tutar alanı boş / bozuk geldiğinde sayıya çevrilir (0 ise doğrulama yakalar). */
const numeric = (value: number | string | null | undefined) => {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
};

/**
 * Eski akışın cari kaydına bağlamadan yazdığı kasa tahsilatı mı?
 *
 * Eski “Finansal İşlem Ekle → Giriş / Tahsilat” aynı form gönderiminde hem
 * `cash_movements` hem `payments` satırını AYNI zaman damgası ve aynı tutarla
 * yazıyordu; `payments.account_id` ise boş kalıyordu. Bu iki alan birlikte
 * eşleşiyorsa satır aynı tahsilata aittir: hesap buradan okunur ve düzeltmede
 * satır iptal edilir (aksi halde kasa bakiyesi iki kez sayılır).
 */
export function isLegacyPaymentCashRow(
  row: PaymentCashRow | null | undefined,
  payment: EditablePayment | null | undefined,
): boolean {
  if (!row || !payment) return false;
  if (!text(row.id) || !text(row.account_id)) return false;
  if (text(row.ref_type)) return false;
  if (row.cancelled_at) return false;
  if (row.direction !== "in") return false;
  const paid = numeric(payment.amount);
  if (!(paid > 0) || Math.abs(numeric(row.amount) - paid) > 0.005) return false;
  const created = text(payment.created_at);
  return Boolean(created) && text(row.created_at) === created;
}

/** Önceden doldurulacak kasa / banka hesabı: bağlı hareket, cari kaydı, eski satır. */
export function paymentAccountId(sources: PaymentEditSources): string {
  return (
    text(sources.movement?.account_id) ||
    text(sources.payment?.account_id) ||
    text(sources.legacyCash?.account_id)
  );
}

/** Kaydetme sırasında karşılaştırılacak ilk hâl. */
export function paymentEditOrigin(sources: PaymentEditSources): PaymentEditOrigin {
  const customerId = sources.kind === "customer" ? text(sources.payment?.customer_id) : "";
  const supplierId =
    sources.kind === "supplier"
      ? text(sources.payment?.supplier_id) || text(sources.movement?.supplier_id)
      : "";
  const direction =
    sources.movement?.direction === "in" || sources.movement?.direction === "out"
      ? sources.movement.direction
      : sources.kind === "customer"
        ? "in"
        : "out";
  return {
    accountId: paymentAccountId(sources),
    direction,
    customerId,
    supplierId,
    saleId: text(sources.payment?.sale_id) || null,
    method: text(sources.payment?.method) || "transfer",
    date: expenseDate(sources.payment?.created_at) || expenseDate(sources.createdAt),
    movementId: text(sources.movement?.id) || null,
    legacyCash: sources.legacyCash ?? null,
  };
}

/**
 * Kaydın günü değişti mi?
 *
 * Tarih `set_payment_entry_date` ile değiştirilemez: o fonksiyon yalnızca kaydı
 * kendi oluşturan kullanıcıya izin verir, başka kullanıcının yazdığı tahsilatta
 * hata verir. Bu yüzden var olan kayıtta tarih `revise_payment` ile (tutar ve
 * tarih tek işlemde) taşınır; o fonksiyon cari hareketini ve kasa satırını da
 * aynı güne çeker.
 */
export function paymentDateChanged(originDate: string, nextDate: string): boolean {
  const next = text(nextDate);
  return Boolean(next) && next !== text(originDate);
}

/**
 * Düzenleme formunun ilk değerleri: tutar, tarih, açıklama ve hesap gerçek
 * kayıttan okunur. Başlık cari bilgisinden çözülür; böylece kayıt hangi
 * ekrandan açılırsa açılsın “Tahsilat” / “Tedarikçi ödemesi” yazılır.
 */
export function paymentEditValues(sources: PaymentEditSources): FinanceEntryValues {
  const kind = sources.kind;
  const payment = sources.payment ?? null;
  const customerId = kind === "customer" ? text(payment?.customer_id) : "";
  const supplierId = kind === "supplier" ? text(payment?.supplier_id) : "";
  const amount = numeric(payment?.amount ?? sources.amount);
  const base: FinanceEntryValues = {
    mode: kind === "customer" ? "in" : "out",
    account_id: paymentAccountId(sources),
    direction: kind === "customer" ? "in" : "out",
    category: kind === "customer" ? COLLECTION_CATEGORY : SUPPLIER_PAYMENT_CATEGORY,
    amount: amount > 0 ? String(amount) : "",
    description: paymentDescriptionLabel(
      cleanEntryDescription(payment?.note ?? sources.movement?.description ?? ""),
    ),
    customer_id: customerId || NO_PARTY,
    supplier_id: supplierId || NO_PARTY,
    out_party_kind: kind === "customer" ? "customer" : "supplier",
    source_kind: "account",
    source_id: "",
    target_kind: "account",
    target_id: "",
    party_kind: kind === "customer" ? "customer" : "supplier",
    party_id: kind === "customer" ? customerId : supplierId,
    due_date: "",
    document_no: "",
    date:
      expenseDate(payment?.created_at) ||
      expenseDate(sources.createdAt) ||
      expenseDate(new Date().toISOString()),
  };
  return { ...base, category: resolveCategory(base) };
}

/**
 * Kaydetme yolu:
 * - `amount`: muhasebe yetkisi yoksa yalnızca tutar / tarih düzeltilir.
 * - `revise`: bağlı kasa hareketi var, hesap ve cari değişmiyor.
 * - `repost`: hesap veya cari değişiyor ya da kayıt kasa hareketine bağlı değil;
 *   eski kayıt iptal edilip yenisi yazılır.
 */
export function paymentEditDecision(input: {
  canWrite: boolean;
  movementId: string | null;
  accountChanged: boolean;
  partyChanged: boolean;
}): PaymentEditDecision {
  if (!input.canWrite) return "amount";
  if (!input.movementId) return "repost";
  return input.accountChanged || input.partyChanged ? "repost" : "revise";
}

/** Bağlantısız eski kasa satırının iptal parametreleri (hesap bakiyesi geri alınır). */
export function legacyCashCancelArgs(row: PaymentCashRow) {
  const args = expenseCancelArgs(row);
  // İptalde açıklama aynen yazılır; boş gelirse arşiv satırı başlıksız kalmasın.
  return { ...args, _description: args._description || args._category };
}

/**
 * Düzeltmeyi engelleyen durum; sorun yoksa `null`.
 *
 * Eski akışla yazılmış (cari kaydına bağlanmamış) kasa satırı yalnızca
 * `revise_cash_movement` ile düzeltilebilir ve bu fonksiyon muhasebe yetkisi
 * ister. Yetkisiz kullanıcı tahsilatı düzeltirse kasa satırı eski tutarda kalır
 * ve kasa bakiyesi ile tahsilat birbirinden kopar; bu yüzden düzeltme ve silme
 * baştan engellenir.
 */
export function paymentEditBlocker(input: {
  canWrite: boolean;
  hasLegacyCash: boolean;
}): string | null {
  if (input.hasLegacyCash && !input.canWrite) {
    return "Bu tahsilat eski akışla kaydedilmiş; düzeltme için muhasebe yetkisi gerekir.";
  }
  return null;
}

/**
 * Yeniden yazılan tahsilatın ödeme yöntemi: kasa hesabında nakit, banka / çek /
 * senet hesabında havale. Hesap seçilmediyse kaydın kendi yöntemi korunur.
 */
export function paymentRepostMethod(
  accountKind: string | null | undefined,
  fallback: string,
): string {
  const kind = text(accountKind);
  if (kind === "cash") return "cash";
  if (kind === "bank" || kind === "check" || kind === "note") return "transfer";
  return fallback === "cash" || fallback === "card" ? fallback : "transfer";
}

/** Tahsilatta müşteri, tedarikçi ödemesinde tedarikçi zorunludur; sorun yoksa `null`. */
export function paymentPartyMissing(
  kind: PaymentEditKind,
  values: Pick<FinanceEntryValues, "customer_id" | "supplier_id">,
): string | null {
  if (kind === "customer" && !hasParty(values.customer_id)) return "Müşteri seçin.";
  if (kind === "supplier" && !hasParty(values.supplier_id)) return "Tedarikçi seçin.";
  return null;
}
