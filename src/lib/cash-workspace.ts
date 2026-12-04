export const CASH_ACCOUNT_LABELS: Record<string, string> = {
  cash: "Kasa",
  bank: "Banka",
  check: "Çek",
  note: "Senet",
};
export const DEFAULT_EXPENSE_CATEGORIES = [
  "Kira",
  "Elektrik/Su",
  "Personel maaşı",
  "Nakliye",
  "Yakıt",
  "Vergi",
  "Reklam",
  "Diğer",
];
export function movementMatches(section: string, kind: string, direction: string) {
  if (section === "in" || section === "out") return direction === section;
  if (section === "instruments") return kind === "check" || kind === "note";
  return kind === section;
}
export function validCashAmount(amount: number) {
  return (
    Number.isFinite(amount) &&
    amount > 0 &&
    Math.abs(amount * 100 - Math.round(amount * 100)) < 0.00001
  );
}
export function expenseCategoryNames(custom: string[]) {
  return [
    ...new Set([
      ...DEFAULT_EXPENSE_CATEGORIES,
      ...custom.map((name) => name.trim()).filter(Boolean),
    ]),
  ];
}

/**
 * Kasa & Finans defteri (Giren / Çıkan / Yürüyen Bakiye).
 * Yalnızca okuma tarafındaki hesaplamadır: stok, bakiye ve belge işlemleri
 * mevcut role-checked veritabanı fonksiyonlarından geçmeye devam eder.
 */
export type LedgerLine = {
  id: string;
  created_at?: string | null;
  direction: string;
  amount: number | string;
  cancelled_at?: string | null;
};

const money = (value: number) => Math.round(value * 100) / 100;

/** Hareketin günü (YYYY-MM-DD); tarih filtresi bu değerle karşılaştırılır. */
export function movementDay(value?: string | null) {
  return String(value ?? "").slice(0, 10);
}

/** Giriş pozitif, çıkış negatif net etki. */
export function signedAmount(line: Pick<LedgerLine, "direction" | "amount">) {
  return money((line.direction === "in" ? 1 : -1) * Number(line.amount ?? 0));
}

/** Eski → yeni sıralama; aynı zamanda kayıt kimliğiyle sabitlenir. */
function ascending(a: LedgerLine, b: LedgerLine) {
  return (
    new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime() ||
    a.id.localeCompare(b.id)
  );
}

/** Yeni → eski sıralama (tablo görünümü). */
export function ledgerDescending(a: LedgerLine, b: LedgerLine) {
  return ascending(b, a);
}

/**
 * Devreden bakiye: seçilen başlangıç tarihinden **önceki** hareketlerin net toplamı.
 * Tarih seçilmediyse 0 döner (tablo tüm hareketleri kendi içinde taşır).
 */
export function carryBalance(lines: readonly LedgerLine[], from: string) {
  if (!from) return 0;
  return money(
    lines
      .filter((line) => !line.cancelled_at && movementDay(line.created_at) < from)
      .reduce((sum, line) => sum + signedAmount(line), 0),
  );
}

/** Seçili dönemin giren / çıkan toplamı ve net farkı. */
export function periodTotals(lines: readonly LedgerLine[]) {
  let totalIn = 0;
  let totalOut = 0;
  for (const line of lines) {
    if (line.cancelled_at) continue;
    const amount = Number(line.amount ?? 0);
    if (line.direction === "in") totalIn = money(totalIn + amount);
    else totalOut = money(totalOut + amount);
  }
  return { totalIn, totalOut, net: money(totalIn - totalOut) };
}

/**
 * Her satırdan sonraki anlık yürüyen bakiye (`Map<satır id, bakiye>`).
 * Devreden bakiyenin üzerine eski → yeni sırada eklenir; iptal edilenler sayılmaz.
 */
export function runningBalances(lines: readonly LedgerLine[], opening = 0) {
  const result = new Map<string, number>();
  let running = money(opening);
  for (const line of [...lines].filter((line) => !line.cancelled_at).sort(ascending)) {
    running = money(running + signedAmount(line));
    result.set(line.id, running);
  }
  return result;
}

/** Dönem sonu bakiye: devreden + dönemin net farkı. */
export function closingBalance(opening: number, totals: { net: number }) {
  return money(opening + totals.net);
}
