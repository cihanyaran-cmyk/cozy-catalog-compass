/**
 * Personel & ortak takibi (maaş, hakediş, avans, kesinti, borç) hesaplamaları.
 *
 * Bakiye işareti: (+) işletme kişiye borçlu (kişinin alacağı), (−) kişi
 * işletmeye borçlu. Tahakkuk ve tahsilat bakiyeyi artırır; ödeme, avans,
 * kesinti ve borç bakiyeyi azaltır.
 *
 * Bu dosya yalnızca okuma tarafını hesaplar: kasa, cari ve stok hareketleri
 * mevcut role-checked veritabanı fonksiyonlarından geçmeye devam eder.
 */

export type PayrollScope = "staff" | "partner";

export type PayrollScopeInfo = {
  /** Ekran başlığı. */
  title: string;
  /** Tekil kayıt adı ("Personel" / "Ortak"). */
  person: string;
  /** Yeni kayıt düğmesi yazısı. */
  createLabel: string;
  /** Kasa çıkışının düşeceği gider başlığı. */
  expenseCategory: string;
  /** Kasa hareketindeki `ref_type` değeri. */
  cashRefType: string;
  /** Bakiye (+) iken gösterilen açıklama. */
  balancePositive: string;
  /** Bakiye (−) iken gösterilen açıklama. */
  balanceNegative: string;
};

export const PAYROLL_SCOPES: Record<PayrollScope, PayrollScopeInfo> = {
  staff: {
    title: "Personel Takibi",
    person: "Personel",
    createLabel: "Yeni Personel",
    expenseCategory: "Personel Giderleri",
    cashRefType: "personnel_payment",
    balancePositive: "Personelin Alacağı",
    balanceNegative: "Personelin Borcu",
  },
  partner: {
    title: "Ortaklar",
    person: "Ortak",
    createLabel: "Yeni Ortak",
    expenseCategory: "Ortak Ödemeleri",
    cashRefType: "partner_payment",
    balancePositive: "Ortağın Alacağı",
    balanceNegative: "Ortağın Borcu",
  },
};

/** Veritabanındaki `kind` değerini ekran kapsamına çevirir. */
export function scopeOf(kind: string | null | undefined): PayrollScope {
  return kind === "partner" ? "partner" : "staff";
}

export const ACCRUAL_LABELS = {
  salary: "Maaş",
  overtime: "Fazla mesai",
  bonus: "Prim",
  allowance: "Huzur hakkı",
  dividend: "Kâr payı",
  other: "Diğer tahakkuk",
} as const;
export type AccrualKind = keyof typeof ACCRUAL_LABELS;
export const ACCRUAL_KINDS = Object.keys(ACCRUAL_LABELS) as AccrualKind[];

export const MOVEMENT_LABELS = {
  payment: "Ödeme",
  advance: "Avans",
  deduction: "Kesinti",
  debt: "Borç",
  repayment: "Tahsilat (geri ödeme)",
} as const;
export type MovementType = keyof typeof MOVEMENT_LABELS;
export const MOVEMENT_TYPES = Object.keys(MOVEMENT_LABELS) as MovementType[];

/** Kasa hareketi üreten türler (kalan türler yalnızca cari/bakiye kaydıdır). */
export const CASH_MOVEMENT_TYPES: readonly MovementType[] = ["payment", "advance", "repayment"];

export const accrualLabel = (kind: string) =>
  (ACCRUAL_LABELS as Record<string, string>)[kind] ?? "Tahakkuk";
export const movementLabel = (type: string) =>
  (MOVEMENT_LABELS as Record<string, string>)[type] ?? "Hareket";

export const isCashMovement = (type: string) => CASH_MOVEMENT_TYPES.includes(type as MovementType);
/** Tahsilat kasa girişidir; ödeme/avans kasa çıkışıdır. */
export const cashDirection = (type: string) => (type === "repayment" ? "in" : "out");
export const expenseCategoryFor = (scope: PayrollScope) => PAYROLL_SCOPES[scope].expenseCategory;
export const cashRefTypeFor = (scope: PayrollScope) => PAYROLL_SCOPES[scope].cashRefType;
export const balanceCaption = (scope: PayrollScope, balance: number) =>
  balance < 0 ? PAYROLL_SCOPES[scope].balanceNegative : PAYROLL_SCOPES[scope].balancePositive;

/** Kasa tarafında personel/ortak modülünün ürettiği `ref_type` değerleri. */
export const PAYROLL_CASH_REF_TYPES: readonly string[] = [
  PAYROLL_SCOPES.staff.cashRefType,
  PAYROLL_SCOPES.partner.cashRefType,
];

/**
 * Bu kasa satırı personel/ortak hareketinden mi doğdu?
 *
 * Bu satırlar kasa ekranından düzenlenemez veya silinemez: kişi bakiyesi, avans
 * ve kasa hareketi TEK veritabanı işleminde birlikte iptal edilmelidir. Bu da
 * yalnızca `cancel_personnel_movement` fonksiyonundan geçer.
 */
export const isPayrollCashRef = (refType?: string | null) =>
  PAYROLL_CASH_REF_TYPES.includes(String(refType ?? ""));

/** Kasa ekranında kilitli satır için gösterilen gerekçe. */
export const PAYROLL_CASH_LOCK_NOTE =
  "Personel/ortak hareketi: bu kasa satırı kasa ekranından düzenlenemez veya silinemez. " +
  "Düzeltme için /personel-takip veya /ortaklar ekranından kaydı iptal edip yeniden girin.";

/**
 * Kasa hareketi açıklaması.
 * Gizlilik: ortak adı kasa açıklamasına YAZILMAZ (kasa ekranını gören herkes
 * okuyabilir); kişi bağlantısı yalnızca admin'in gördüğü harekette durur.
 */
export function cashDescription(scope: PayrollScope, type: string, fullName = "") {
  if (scope === "partner") return type === "repayment" ? "Ortak tahsilatı" : "Ortak ödemesi";
  const label =
    type === "repayment"
      ? "Personel tahsilatı"
      : type === "advance"
        ? "Personel avansı"
        : "Personel ödemesi";
  const name = fullName.trim();
  return name ? label + " — " + name : label;
}

const money = (value: number) => Math.round(value * 100) / 100;

/** Kuruş altı basamak kabul edilmez (kasa ve cari ile aynı kural). */
export function validPayrollAmount(amount: number) {
  return (
    Number.isFinite(amount) &&
    amount > 0 &&
    Math.abs(amount * 100 - Math.round(amount * 100)) < 0.00001
  );
}

/** Tahakkuk dönemi: her zaman ayın ilk günü (YYYY-MM-01). */
export function periodStart(month: string) {
  const value = String(month ?? "").slice(0, 7);
  return /^\d{4}-\d{2}$/.test(value) ? value + "-01" : "";
}

/** Bir günün YYYY-MM-DD gövdesi; tarih filtresinde bu değer kullanılır. */
export const payrollDay = (value?: string | null) => String(value ?? "").slice(0, 10);

/**
 * Arama metnini PostgREST filtresine güvenli hale getirir: virgül, parantez ve
 * LIKE joker karakterleri filtre sözdizimini bozabileceği için boşluğa çevrilir.
 */
export function payrollSearchTerm(raw: string) {
  return String(raw ?? "")
    .replace(/[,()*%_\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** PostgREST hatalarını anlaşılır Türkçe mesaja çevirir. */
export function payrollError(message: string) {
  const text = String(message ?? "");
  if (
    /does not exist|schema cache|Could not find the function|Could not find the table|relation .* does not exist/i.test(
      text,
    )
  ) {
    return "Personel/ortak tabloları bulunamadı. `sql/personel-ortak-takip.sql` betiğini Supabase SQL Editor'de çalıştırın.";
  }
  return text;
}

export type PayrollAccrual = {
  id: string;
  personnel_id?: string | null;
  period_start: string;
  entry_kind: string;
  amount: number | string;
  description?: string | null;
  created_at?: string | null;
  cancelled_at?: string | null;
};

export type PayrollMovement = {
  id: string;
  personnel_id?: string | null;
  entry_type: string;
  amount: number | string;
  occurred_at?: string | null;
  description?: string | null;
  created_at?: string | null;
  cancelled_at?: string | null;
};

/**
 * Ekstre satırı. `charge` bakiyeyi artıran (alacak) tutar, `paid` bakiyeyi
 * azaltan (ödeme / avans / kesinti / borç) tutardır; `run` yürüyen bakiyedir.
 */
export type PayrollLedgerRow = {
  id: string;
  source: "accrual" | "movement";
  date: string;
  type: string;
  title: string;
  note: string;
  charge: number;
  paid: number;
  run: number;
  cancelled: boolean;
  /** Kayıt zamanı: yalnızca aynı gün içindeki sıralama için kullanılır. */
  createdAt: string;
};

export type PayrollStatement = {
  rows: PayrollLedgerRow[];
  /** Tarih filtresinden önceki bakiye (devreden). */
  opening: number;
  closing: number;
  totalCharge: number;
  totalPaid: number;
};

const rowEffect = (row: Pick<PayrollLedgerRow, "charge" | "paid">) => row.charge - row.paid;

function sortRows(a: PayrollLedgerRow, b: PayrollLedgerRow) {
  if (a.date !== b.date) {
    if (!a.date) return -1;
    if (!b.date) return 1;
    return a.date < b.date ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id.localeCompare(b.id);
}

/** Tahakkuk ve hareketleri tek, tarih sıralı deftere çevirir (run = 0). */
export function payrollLedgerRows(
  accruals: readonly PayrollAccrual[] = [],
  movements: readonly PayrollMovement[] = [],
): PayrollLedgerRow[] {
  const rows: PayrollLedgerRow[] = [];
  for (const accrual of accruals) {
    const amount = money(Number(accrual.amount ?? 0));
    rows.push({
      id: accrual.id,
      source: "accrual",
      date: payrollDay(accrual.period_start),
      type: accrual.entry_kind,
      title: accrualLabel(accrual.entry_kind),
      note: String(accrual.description ?? "").trim(),
      charge: amount,
      paid: 0,
      run: 0,
      cancelled: Boolean(accrual.cancelled_at),
      createdAt: String(accrual.created_at ?? ""),
    });
  }
  for (const movement of movements) {
    const amount = money(Number(movement.amount ?? 0));
    // Tahsilat kişiden gelen paradır: bakiyeyi artırır (kasa girişi).
    const increases = movement.entry_type === "repayment";
    rows.push({
      id: movement.id,
      source: "movement",
      date: payrollDay(movement.occurred_at ?? movement.created_at),
      type: movement.entry_type,
      title: movementLabel(movement.entry_type),
      note: String(movement.description ?? "").trim(),
      charge: increases ? amount : 0,
      paid: increases ? 0 : amount,
      run: 0,
      cancelled: Boolean(movement.cancelled_at),
      createdAt: String(movement.created_at ?? ""),
    });
  }
  return rows.sort(sortRows);
}

/**
 * Kişi ekstresi: devreden bakiye + tarih aralığındaki satırlar + yürüyen bakiye.
 * İptal edilen kayıtlar varsayılan olarak gizlenir ve bakiyeye sayılmaz.
 */
export function buildPayrollStatement({
  accruals = [],
  movements = [],
  from = "",
  to = "",
  includeCancelled = false,
}: {
  accruals?: readonly PayrollAccrual[];
  movements?: readonly PayrollMovement[];
  from?: string;
  to?: string;
  includeCancelled?: boolean;
}): PayrollStatement {
  const rows: PayrollLedgerRow[] = [];
  let opening = 0;
  let running = 0;
  let started = false;
  let totalCharge = 0;
  let totalPaid = 0;

  for (const row of payrollLedgerRows(accruals, movements)) {
    if (row.cancelled) {
      // İptal edilen kayıt bakiyeye ve toplamlara SAYILMAZ; yalnızca istenirse
      // bilgi amacıyla listelenir (arayüzde üstü çizili gösterilir).
      if (!includeCancelled) continue;
      if (from && row.date && row.date < from) continue;
      if (to && row.date && row.date > to) continue;
      rows.push({ ...row, run: money(running) });
      continue;
    }
    if (from && row.date && row.date < from) {
      // Aralık öncesi kayıtlar yalnızca devreden bakiyeyi oluşturur.
      running = money(running + rowEffect(row));
      if (!started) opening = running;
      continue;
    }
    if (to && row.date && row.date > to) continue;
    running = money(running + rowEffect(row));
    totalCharge = money(totalCharge + row.charge);
    totalPaid = money(totalPaid + row.paid);
    rows.push({ ...row, run: running });
    started = true;
  }

  const last = rows[rows.length - 1];
  return {
    rows,
    opening: money(opening),
    closing: last ? last.run : money(opening),
    totalCharge,
    totalPaid,
  };
}

/** Kişinin güncel bakiyesi: (+) işletme borçlu, (−) kişi borçlu. */
export function payrollBalance(
  accruals: readonly PayrollAccrual[] = [],
  movements: readonly PayrollMovement[] = [],
) {
  return money(
    payrollLedgerRows(accruals, movements)
      .filter((row) => !row.cancelled)
      .reduce((sum, row) => sum + rowEffect(row), 0),
  );
}

/** Aynı dönem (ay) + tür için iptal edilmemiş tahakkuk var mı? */
export function accrualExists(accruals: readonly PayrollAccrual[], period: string, kind: string) {
  const month = payrollDay(period).slice(0, 7);
  if (!month) return false;
  return accruals.some(
    (accrual) =>
      !accrual.cancelled_at &&
      payrollDay(accrual.period_start).slice(0, 7) === month &&
      accrual.entry_kind === kind,
  );
}

/** Sunucudaki `delete_personnel` kuralının arayüz karşılığı olan ret mesajı. */
export const PAYROLL_DELETE_BLOCKED =
  "Aktif tahakkuk veya ödeme hareketi bulunan kayıt silinemez; önce hareketleri iptal edin veya kaydı Pasif yapın.";

/**
 * Kartta iptal edilmemiş (aktif) tahakkuk veya hareket var mı?
 *
 * Sunucu `delete_personnel` aynı kuralı uygular: aktif satır varken silme
 * reddedilir. Arayüz bu kontrolü yalnızca kullanıcıyı boşa bekletmemek için
 * yapar; tek yetkili katman veritabanıdır.
 */
export function hasActivePayrollEntries(
  accruals: readonly PayrollAccrual[] = [],
  movements: readonly PayrollMovement[] = [],
) {
  return accruals.some((row) => !row.cancelled_at) || movements.some((row) => !row.cancelled_at);
}

const MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

/** "2026-03-01" → "Mart 2026". */
export function periodLabel(period: string) {
  const value = payrollDay(period).slice(0, 7);
  const [year, month] = value.split("-");
  const index = Number(month) - 1;
  if (!year || !(index >= 0 && index < 12)) return value;
  return MONTHS[index] + " " + year;
}
