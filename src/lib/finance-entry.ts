/**
 * Finans girişlerinin (kasa / banka / cari) ortak kuralları.
 * Kasa ekranı ile müşteri ve tedarikçi cari ekranlarındaki ekleme / düzenleme
 * pencereleri aynı yardımcıları kullanır; böylece başlık (kategori) ataması,
 * hesap seçimi ve açıklama temizliği her yerde aynı sonucu verir.
 */

import {
  DEKONT_CATEGORIES,
  dekontCategoryOf,
  isDekontCategory,
  normalizeDekontKind,
} from "./dekont";

export type FinanceMode =
  "in" | "out" | "expense" | "virman" | "debit_note" | "credit_note" | "dekont";

/**
 * Gider (Masraf) kaydının ödeme biçimi:
 * - `account`: kasa / bankadan ödendi (tek `cash_movements` satırı, bakiye düşer).
 * - `deferred`: ödeme yapılmadı, tutar cariye işlendi (kasa bakiyesi değişmez).
 */
export type ExpenseSettlement = "account" | "deferred";

/** Veritabanında `cash` olarak saklanan kasa / banka uçları arayüzde `account` adını kullanır. */
export type FinanceEndpointKind = "account" | "customer" | "supplier";

/** Finans kaydının bağlı olduğu cari türü; cari seçilmediyse `none`. */
export type FinancePartyKind = "none" | "customer" | "supplier";

export type FinanceEntryValues = {
  mode: FinanceMode;
  account_id: string;
  direction: "in" | "out";
  category: string;
  customer_id: string;
  supplier_id: string;
  source_kind: string;
  source_id: string;
  target_kind: string;
  target_id: string;
  party_kind: "customer" | "supplier";
  party_id: string;
  /** Çıkış kaydında seçilen cari türü; seçim yapılmadıysa `none`. */
  out_party_kind?: FinancePartyKind;
  /** Gider (Masraf) kaydında ödeme biçimi; boşsa kasa / bankadan ödenmiş sayılır. */
  expense_settlement?: ExpenseSettlement;
  due_date: string;
  document_no: string;
  amount: string;
  description: string;
  date: string;
};

/** Müşteri tahsilatının başlığı — `payment_to_cash` trigger'ı da bu başlığı yazar. */
export const COLLECTION_CATEGORY = "Tahsilat";
/**
 * Tahsilatın ekranlarda gösterilen standart adı: tedarikçi ödemesiyle simetrik
 * (`Müşteri tahsilatı` ↔ `Tedarikçi ödemesi`). Veritabanı eski adı (`Tahsilat`)
 * yazmaya devam eder; gösterim, arama ve otomatik açıklama bu adı kullanır
 * (bkz. `paymentCategoryLabel`, `paymentAutoDescription`).
 */
export const COLLECTION_CATEGORY_LABEL = "Müşteri tahsilatı";
/** Tedarikçiye yapılan ödemenin başlığı — `apply_supplier_payment` trigger'ı da bu başlığı yazar. */
export const SUPPLIER_PAYMENT_CATEGORY = "Tedarikçi ödemesi";
/** Müşteriye yapılan iadenin başlığı — kasa çıkışı ve cari alacak kaydı birlikte oluşur. */
export const CUSTOMER_REFUND_CATEGORY = "Müşteri İadesi";
/** Yalnızca kasa ↔ banka transferlerinde kullanılan başlık. */
export const TRANSFER_CATEGORY = "Virman";
/** Başlık seçilmediğinde kullanılan nötr başlık. */
export const FALLBACK_CATEGORY = "Diğer";
/** "Cari yok" seçeneğinin değeri. */
export const NO_PARTY = "none";
/**
 * Cariye işlenen (ödemesiz) giderin saklama biçimi:
 * `Masraf (Kira): Ocak kirası` — kasa satırı oluşmadığı için gider raporu bu
 * metinden başlığı ve açıklamayı çözer (bkz. `parseExpenseNote`).
 */
export const EXPENSE_NOTE_PREFIX = "Masraf (";

export const FINANCE_MODE_LABELS: Record<FinanceMode, string> = {
  in: "Giriş / Tahsilat / Gelen Havale",
  out: "Çıkış / Gider / Ödeme / Giden Havale",
  expense: "Gider (Masraf)",
  dekont: "Kasa / Banka Dekontu (Cari Gerekmez)",
  virman: "Virman (Kasa / Banka Transferi)",
  debit_note: "Borç Dekontu (Cari Borçlandırma)",
  credit_note: "Alacak Dekontu (Cari Alacaklandırma)",
};

export function isNoteMode(mode: FinanceMode) {
  return mode === "debit_note" || mode === "credit_note";
}

/** Kasa / banka dekontu: cari gerekmez, hesap bakiyesini `cash_movements` değiştirir. */
export function isDekontMode(mode: FinanceMode) {
  return mode === "dekont";
}

/**
 * Gider (Masraf) modu: çıkış modundan farklı olarak gider başlığı korunur,
 * cari seçimi tek taraflıdır (müşteri **veya** tedarikçi) ve ödeme yapılmadı
 * seçildiğinde tutar kasa yerine cariye işlenir.
 */
export function isExpenseMode(mode: FinanceMode) {
  return mode === "expense";
}

export function isCashFlowMode(mode: FinanceMode) {
  return mode === "in" || mode === "out" || isDekontMode(mode);
}

export function modeDirection(mode: FinanceMode): "in" | "out" {
  return mode === "in" ? "in" : "out";
}

/** Yönü kullanıcının seçtiği mod: dekontta giriş ve çıkış birlikte kullanılır. */
export function hasDirectionChoice(mode: FinanceMode) {
  return isDekontMode(mode);
}

export function hasParty(id: string | null | undefined): boolean {
  return Boolean(id && id !== NO_PARTY);
}

export function noteCategory(mode: FinanceMode): string {
  return mode === "debit_note" ? "Borç Dekontu" : "Alacak Dekontu";
}

/**
 * Seçili cariye göre otomatik atanması gereken başlık.
 * Otomatik bir başlık yoksa `null` döner (kullanıcı seçimi korunur).
 */
export function derivedCategory(
  values: Pick<FinanceEntryValues, "mode" | "customer_id" | "supplier_id">,
): string | null {
  if (values.mode === "virman") return TRANSFER_CATEGORY;
  if (isNoteMode(values.mode)) return noteCategory(values.mode);
  if (values.mode === "in" && hasParty(values.customer_id)) return COLLECTION_CATEGORY;
  if (values.mode === "out" && hasParty(values.customer_id)) return CUSTOMER_REFUND_CATEGORY;
  if (values.mode === "out" && hasParty(values.supplier_id)) return SUPPLIER_PAYMENT_CATEGORY;
  return null;
}

/** Kayda yazılacak başlık: otomatik başlık varsa o, yoksa kullanıcı seçimi. */
export function resolveCategory(
  values: Pick<FinanceEntryValues, "mode" | "category" | "customer_id" | "supplier_id">,
): string {
  const derived = derivedCategory(values);
  if (derived) return derived;
  if (values.mode === "virman") return TRANSFER_CATEGORY;
  if (isNoteMode(values.mode)) return noteCategory(values.mode);
  const manual = (values.category ?? "").trim();
  // Dekont başlıkları kapalı liste; tanınmayan / boş başlık nötr dekonta düşer.
  if (isDekontMode(values.mode)) return dekontCategoryOf(normalizeDekontKind(manual));
  if (!manual || manual === TRANSFER_CATEGORY) return FALLBACK_CATEGORY;
  return manual;
}

/**
 * Seçili cari türü: müşteri / tedarikçi doluysa o, ikisi de boşsa kullanıcının
 * seçtiği tür (`out_party_kind`), o da yoksa `none`.
 */
export function partyKind(
  values: Pick<FinanceEntryValues, "customer_id" | "supplier_id" | "out_party_kind">,
): FinancePartyKind {
  if (hasParty(values.customer_id)) return "customer";
  if (hasParty(values.supplier_id)) return "supplier";
  return values.out_party_kind ?? "none";
}

/**
 * Cari türünü değiştirir; diğer cariyi temizler ve başlığı yeniden çözer.
 * Böylece tek bir kayıtta hem müşteri hem tedarikçi bağlı kalamaz.
 */
export function withPartyKind(
  values: FinanceEntryValues,
  kind: FinancePartyKind,
  id = "",
): FinanceEntryValues {
  const next: FinanceEntryValues = {
    ...values,
    out_party_kind: kind,
    customer_id: kind === "customer" ? id : NO_PARTY,
    supplier_id: kind === "supplier" ? id : NO_PARTY,
  };
  return { ...next, category: resolveCategory(next) };
}

/** Müşteri tahsilatı başlığı mı? Eski kayıtların `Tahsilat` başlığı da tahsilat sayılır. */
export function isCollectionCategory(category: string | null | undefined): boolean {
  const text = String(category ?? "").trim();
  return text === COLLECTION_CATEGORY || text === COLLECTION_CATEGORY_LABEL;
}

/**
 * Başlığın ekranda gösterilen adı. Eski kayıtların `Tahsilat` başlığı standart
 * `Müşteri tahsilatı` adına çevrilir; diğer başlıklar olduğu gibi kalır.
 */
export function paymentCategoryLabel(category: string | null | undefined): string {
  const text = String(category ?? "").trim();
  return isCollectionCategory(text) ? COLLECTION_CATEGORY_LABEL : text;
}

/** Cari tahsilatı / tedarikçi ödemesi başlığı mı? Otomatik açıklama yalnızca bunlarda yazılır. */
export function isPaymentCategory(category: string | null | undefined): boolean {
  const label = paymentCategoryLabel(category);
  return label === COLLECTION_CATEGORY_LABEL || label === SUPPLIER_PAYMENT_CATEGORY;
}

/**
 * Cari hareketinin otomatik açıklaması: `Müşteri tahsilatı — ABC Mobilya`,
 * `Tedarikçi ödemesi — Öz Ahşap`. Cari adı yoksa yalnızca başlık yazılır; cari
 * hareketi olmayan başlıklarda boş metin döner (açıklama kullanıcıya bırakılır).
 */
export function paymentAutoDescription(
  category: string | null | undefined,
  name?: string | null,
): string {
  if (!isPaymentCategory(category)) return "";
  const title = paymentCategoryLabel(category);
  const label = String(name ?? "").trim();
  return label ? title + " — " + label : title;
}

/** Otomatik üretilmiş açıklamanın ön eki: standart adlar ve eski trigger metinleri. */
const PAYMENT_DESCRIPTION_PREFIX_RE =
  /^(müşteri\s+tahsilatı|tedarikçi\s+ödemesi|tahsilat|ödeme)\s*(?:[—–-]\s*|$)/iu;

/**
 * Açıklamayı standart ada çevirir: eski kayıtların `Tahsilat — Ali` metni
 * `Müşteri tahsilatı — Ali`, `Ödeme — Öz Ahşap` metni `Tedarikçi ödemesi — Öz
 * Ahşap` olur. Kullanıcının serbest açıklaması (`Elden tahsilat`, `Ocak kirası`,
 * `Tahsilat KART 6 TAKSİT`) olduğu gibi kalır.
 */
export function paymentDescriptionLabel(raw: string | null | undefined): string {
  const text = String(raw ?? "").trim();
  if (!text) return "";
  const match = text.match(PAYMENT_DESCRIPTION_PREFIX_RE);
  if (!match) return text;
  const title = String(match[1] ?? "")
    .toLocaleLowerCase("tr-TR")
    .includes("ödeme")
    ? SUPPLIER_PAYMENT_CATEGORY
    : COLLECTION_CATEGORY_LABEL;
  const detail = text.slice(match[0].length).trim();
  return detail ? title + " — " + detail : title;
}

/** Cari adı çözümleyici: `("customer" | "supplier", id) => ad`. */
export type PaymentPartyNames = (kind: "customer" | "supplier", id: string) => string;

/** Form değerlerinin standart otomatik açıklaması (cari bağlantısına göre). */
function autoPaymentDescription(values: FinanceEntryValues, names: PaymentPartyNames): string {
  const category = resolveCategory(values);
  if (isCollectionCategory(category)) {
    return paymentAutoDescription(category, names("customer", values.customer_id));
  }
  if (category === SUPPLIER_PAYMENT_CATEGORY) {
    return paymentAutoDescription(category, names("supplier", values.supplier_id));
  }
  return "";
}

/** Başlığın kendisiyle aynı, detay taşımayan açıklama (trigger'ın eski yazımı). */
function isBarePaymentLabel(text: string): boolean {
  return (
    text === COLLECTION_CATEGORY ||
    text === COLLECTION_CATEGORY_LABEL ||
    text === SUPPLIER_PAYMENT_CATEGORY
  );
}

/**
 * Cari / mod değişiminde açıklama alanının yeni hâli.
 *
 * Alan boşsa ya da hâlâ **önceki otomatik metni** taşıyorsa standart metin
 * yeniden yazılır (`Müşteri tahsilatı — Yeni Cari`); eski kayıtların
 * `Tahsilat — Eski Cari` metni de otomatik metin sayıldığı için yenilenir.
 * Kullanıcının elle yazdığı açıklama korunur. Cari hareketi olmayan başlıkta
 * (gider, virman, dekont) otomatik metin temizlenir.
 */
export function withPaymentDescription(
  next: FinanceEntryValues,
  previous: FinanceEntryValues,
  names: PaymentPartyNames = () => "",
): FinanceEntryValues {
  const current = next.description.trim();
  const previousAuto = autoPaymentDescription(previous, names).trim();
  // Eski trigger metinleri (`Tahsilat — Ali`, yalnız `Tahsilat`) da otomatik sayılır.
  const stillAuto =
    !current ||
    isBarePaymentLabel(current) ||
    current === previousAuto ||
    paymentDescriptionLabel(current) === paymentDescriptionLabel(previousAuto);
  if (!stillAuto) return next;
  return { ...next, description: autoPaymentDescription(next, names) };
}

/**
 * Başlık listesi: havale / tahsilat / ödeme kayıtlarında `Virman` başlığı sunulmaz,
 * virman kayıtlarında ise yalnızca `Virman` sunulur. Dekont kaydında cari
 * başlıkları yerine yalnızca dekont türleri listelenir; tersine, dekont
 * başlıkları giriş / çıkış kayıtlarında sunulmaz (dekont türü seçilmeden
 * gider sayılmamaları ve cari hareketine karışmamaları için).
 */
export function allowedCategories(mode: FinanceMode, categories: string[]): string[] {
  if (isDekontMode(mode)) return [...DEKONT_CATEGORIES];
  const unique = Array.from(new Set(categories.map((c) => c.trim()).filter(Boolean)));
  if (mode === "virman") return [TRANSFER_CATEGORY];
  return unique.filter((c) => c !== TRANSFER_CATEGORY && !isDekontCategory(c));
}

/**
 * Mod değişiminde form değerlerinin yeni hâli.
 *
 * Cari bağlantısı **korunur** (müşteri cari ekranından gider yazılabilir), yalnızca
 * dekont seçildiğinde cari temizlenir. Başlık yeniden çözülür:
 * - giriş/çıkış: cari varsa Tahsilat / Müşteri İadesi / Tedarikçi ödemesi yazılır,
 * - gider (masraf): cari başlıkları gider başlığı değildir, nötr başlığa dönülür
 *   (kullanıcı istediği gider başlığını seçer),
 * - dekont: tür başlığı, dekonttan çıkışta ise yön varsayılanı.
 */
export function modeSwitchValues(
  values: FinanceEntryValues,
  nextMode: FinanceMode,
): FinanceEntryValues {
  const next: FinanceEntryValues = {
    ...values,
    mode: nextMode,
    // Dekontta giriş ve çıkış birlikte kullanılır: seçili yön korunur.
    direction: hasDirectionChoice(nextMode) ? values.direction : modeDirection(nextMode),
  };
  if (isDekontMode(nextMode)) {
    // Dekont cari gerektirmez: cari bağlantısı ve otomatik başlık temizlenir.
    next.customer_id = NO_PARTY;
    next.supplier_id = NO_PARTY;
    next.out_party_kind = "none";
    if (!isDekontCategory(next.category)) {
      next.category = dekontCategoryOf(next.direction === "in" ? "incoming" : "outgoing");
    }
  } else if (isDekontCategory(next.category)) {
    // Dekont başlığı cari işlem listesinde görünmez; yön varsayılanına dönülür.
    next.category = next.direction === "in" ? COLLECTION_CATEGORY : FALLBACK_CATEGORY;
  } else if (isExpenseMode(nextMode) && derivedCategory(values)) {
    // Tahsilat / iade / tedarikçi ödemesi başlıkları cari bağlantısından türetilir;
    // gider kaydında bunlar gider başlığı değildir. Cari bağlantısı korunur.
    next.category = FALLBACK_CATEGORY;
  }
  return { ...next, category: resolveCategory(next) };
}

/**
 * Gider (Masraf) kaydının kasa / banka ve cari seçimine etki eden alanları.
 * Bu alanlar dışında hiçbir şey seçimi değiştirmez; böylece aynı form değerleri
 * hem pencerede hem kaydetme doğrulamasında aynı sonucu verir.
 */
export type ExpenseEntryShape = Pick<
  FinanceEntryValues,
  "customer_id" | "supplier_id" | "out_party_kind" | "expense_settlement"
>;

/** Gider kaydının ödeme biçimi; seçim yapılmadıysa kasa / bankadan ödenmiş sayılır. */
export function expenseSettlement(
  values: Pick<FinanceEntryValues, "expense_settlement">,
): ExpenseSettlement {
  return values.expense_settlement === "deferred" ? "deferred" : "account";
}

/**
 * Carisiz gider yalnızca kasadan ödenir: banka / çek / senet hesabı seçilemez,
 * çünkü carisi olmayan bir gider için havale kanıtı (karşı taraf) yoktur.
 */
export function expenseCashOnly(
  values: Pick<FinanceEntryValues, "customer_id" | "supplier_id" | "out_party_kind">,
): boolean {
  return partyKind(values) === "none";
}

/** Gider kaydı kasa / banka hesabı gerektiriyor mu? Ödemesiz cari giderinde hayır. */
export function expenseNeedsAccount(values: ExpenseEntryShape): boolean {
  if (expenseCashOnly(values)) return true;
  return expenseSettlement(values) === "account";
}

/** Hesap bu gider kaydında seçilebilir mi? Carisiz giderde yalnızca kasa hesabı. */
export function expenseAccountAllowed(
  kind: string | null | undefined,
  values: Pick<FinanceEntryValues, "customer_id" | "supplier_id" | "out_party_kind">,
): boolean {
  return expenseCashOnly(values) ? (kind ?? "") === "cash" : true;
}

/**
 * Cariye işlenen (ödemesiz) giderin saklama metni: `Masraf (Kira): Ocak kirası`.
 * Müşteri hareketinde (`payments.note`) ve tedarikçi düzeltmesinde
 * (`supplier_balance_adjustments.description`) aynı biçim kullanılır.
 */
export function expenseNote(category: string, description?: string | null): string {
  const title = String(category ?? "").trim() || FALLBACK_CATEGORY;
  const detail = String(description ?? "").trim();
  return EXPENSE_NOTE_PREFIX + title + ")" + (detail ? ": " + detail : "");
}

/** `Masraf (Kira): Ocak kirası` metnini başlık ve açıklamaya ayırır; gider değilse `null`. */
export function parseExpenseNote(
  note: string | null | undefined,
): { title: string; description: string } | null {
  const text = String(note ?? "").trim();
  if (!text.startsWith(EXPENSE_NOTE_PREFIX)) return null;
  const close = text.indexOf(")", EXPENSE_NOTE_PREFIX.length);
  if (close < 0) return null;
  const title = text.slice(EXPENSE_NOTE_PREFIX.length, close).trim() || FALLBACK_CATEGORY;
  const description = text
    .slice(close + 1)
    .replace(/^\s*[:\-–—]\s*/, "")
    .trim();
  return { title, description };
}

/** Açıklama boş bırakıldığında yazılan metin: `Kira — ABC Ltd.`. */
export function expenseAutoDescription(category: string, name?: string | null): string {
  const title = String(category ?? "").trim() || FALLBACK_CATEGORY;
  const label = String(name ?? "").trim();
  return label ? title + " — " + label : title;
}

/**
 * Gider (Masraf) kaydının doğrulaması; sorun yoksa `null`.
 * Hesap listesi verilirse carisiz giderde kasa dışı hesap da reddedilir.
 */
export function expenseEntryError(
  values: FinanceEntryValues,
  amount: number,
  accounts: readonly { id: string; kind: string }[] = [],
): string | null {
  if (!(Number.isFinite(amount) && amount > 0)) return "Tutar sıfırdan büyük olmalı.";
  const kind = partyKind(values);
  if (kind === "customer" && !hasParty(values.customer_id)) {
    return "Müşteri seçin ya da cari türünü “Yok” yapın.";
  }
  if (kind === "supplier" && !hasParty(values.supplier_id)) {
    return "Tedarikçi seçin ya da cari türünü “Yok” yapın.";
  }
  if (!expenseNeedsAccount(values)) return null;
  if (!hasParty(values.account_id)) {
    return expenseCashOnly(values)
      ? "Carisiz giderde kasa seçin; banka havalesi yapılamaz."
      : "Kasa ya da banka hesabı seçin.";
  }
  const chosen = accounts.find((account) => account.id === values.account_id);
  if (chosen && !expenseAccountAllowed(chosen.kind, values)) {
    return "Carisiz gider yalnızca kasa hesabından ödenebilir. Cari seçin ya da kasa hesabına geçin.";
  }
  return null;
}

/** Veritabanındaki `cash` ucu arayüzde `account` olarak gösterilir. */
export function normalizeEndpointKind(kind: string | null | undefined): FinanceEndpointKind {
  if (kind === "customer" || kind === "supplier") return kind;
  return "account";
}

/** Arayüzdeki `account` ucu tekrar veritabanındaki `cash` değerine çevrilir. */
export function denormalizeEndpointKind(
  kind: string | null | undefined,
): "cash" | "customer" | "supplier" {
  if (kind === "customer" || kind === "supplier") return kind;
  return "cash";
}

/** Virmanın iki ucu; `cash` ucu kasa / banka hesabıdır. */
export type TransferLike = {
  id?: string | null;
  source_kind: string;
  source_id: string;
  target_kind: string;
  target_id: string;
};

export type TransferCounterpart = { kind: string; id: string };

/**
 * Hareketin hesabı virmanın kaynağı ise hedef ucu, hedefi ise kaynak ucu döner.
 * Böylece satırda paranın geldiği / gittiği karşı hesap adı yazılabilir.
 */
export function transferCounterpart(
  transfer: TransferLike,
  accountId: string | null | undefined,
): TransferCounterpart | null {
  if (!accountId) return null;
  if (transfer.source_kind === "cash" && transfer.source_id === accountId) {
    return { kind: transfer.target_kind, id: transfer.target_id };
  }
  if (transfer.target_kind === "cash" && transfer.target_id === accountId) {
    return { kind: transfer.source_kind, id: transfer.source_id };
  }
  return null;
}

export type TransferLabelInput = {
  ownKind: string | null | undefined;
  direction: string;
  otherKind: string | null | undefined;
  otherName?: string | null | undefined;
};

/**
 * Virman satırının başlığı — paranın yönü ve karşı hesabı açıkça yazar:
 * `Bankaya Para Yatırma (Ziraat)`, `Kasadan Gelen (Merkez Kasa)` gibi.
 */
export function transferRowTitle({
  ownKind,
  direction,
  otherKind,
  otherName,
}: TransferLabelInput): string {
  const own = String(ownKind ?? "");
  const other = String(otherKind ?? "");
  const incoming = direction === "in";
  const withName = (label: string) => (otherName ? label + " (" + otherName + ")" : label);
  if (other === "customer") return withName(incoming ? "Müşteriden Virman" : "Müşteriye Virman");
  if (other === "supplier")
    return withName(incoming ? "Tedarikçiden Virman" : "Tedarikçiye Virman");
  const ownBank = own === "bank" || own === "check" || own === "note";
  const otherBank = other === "bank" || other === "check" || other === "note";
  if (!ownBank && otherBank)
    return withName(incoming ? "Bankadan Para Çekme" : "Bankaya Para Yatırma");
  if (ownBank && !otherBank) return withName(incoming ? "Kasadan Gelen" : "Kasaya Çekilen");
  if (ownBank && otherBank) return withName(incoming ? "Bankadan Gelen" : "Bankaya Havale");
  return withName(incoming ? "Kasadan Gelen" : "Kasaya Aktarım");
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** Açıklamanın içine gömülü virman kimliğini bulur. */
export function uuidFromText(raw: string | null | undefined): string | null {
  const found = String(raw ?? "").match(UUID_RE);
  return found ? found[0] : null;
}

/** Veritabanı fonksiyonlarının açıklamaya eklediği `Virman <id> — ` ön ekini kaldırır. */
const ENTRY_PREFIX_RE =
  /^Virman(\s+düzeltmesi)?\s*(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?\s*[—–-]\s*/i;

export function cleanEntryDescription(raw: string | null | undefined): string {
  const text = String(raw ?? "");
  const match = text.match(ENTRY_PREFIX_RE);
  if (!match) return text.trim();
  return text.slice(match[0].length).trim();
}

/** Cari ekranlarında eski kayıtların `Müşteri belgesi` ifadesini düzeltir. */
export function cleanPartyDescription(raw: string | null | undefined): string {
  return cleanEntryDescription(raw)
    .replace(/Müşteri belgesi/gi, "Müşteri siparişi")
    .replace(/müşteri belgesi/g, "Müşteri siparişi");
}

/** Kasadan / bankadan müşteriye yapılan iadenin hesap türüne göre kanalı. */
export const CUSTOMER_REFUND_BANK_CHANNEL = "Giden Havale / EFT";
export const CUSTOMER_REFUND_CASH_CHANNEL = "Nakit Kasa Ödemesi";

/** Ekstre etiketinde hesap adı ve türü için gereken asgari hesap bilgisi. */
export type RefundAccountLike = { kind?: string | null; name?: string | null } | null | undefined;

/** Cari iade etiketini kurmak için gereken virman alanları. */
export type RefundTransferLike = {
  source_kind?: string | null;
  source_id?: string | null;
  target_kind?: string | null;
  target_id?: string | null;
  description?: string | null;
};

/**
 * Kasadan müşteriye yapılan iadenin cari ekstre etiketi:
 * `Müşteri İadesi - Giden Havale / EFT (Banka) - açıklama`.
 * Hesap türü banka / çek / senet ise havale, diğerlerinde nakit kasa yazar.
 * İade olmayan hareketlerde (tahsilat, tedarikçi ödemesi, iç virman) `null` döner.
 */
export function customerRefundLabel(
  transfer: RefundTransferLike,
  account?: RefundAccountLike,
): string | null {
  if (transfer.source_kind !== "cash" || transfer.target_kind !== "customer") return null;
  const kind = String(account?.kind ?? "");
  const channel =
    kind === "bank" || kind === "check" || kind === "note"
      ? CUSTOMER_REFUND_BANK_CHANNEL
      : CUSTOMER_REFUND_CASH_CHANNEL;
  const name = String(account?.name ?? "").trim();
  const note = cleanEntryDescription(transfer.description);
  const detail =
    note && note !== CUSTOMER_REFUND_CATEGORY && note !== TRANSFER_CATEGORY ? note : "";
  return [CUSTOMER_REFUND_CATEGORY, channel + (name ? " (" + name + ")" : ""), detail]
    .filter(Boolean)
    .join(" - ");
}
