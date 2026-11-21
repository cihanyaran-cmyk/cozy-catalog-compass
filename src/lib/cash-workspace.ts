export const CASH_ACCOUNT_LABELS: Record<string, string> = { cash: "Kasa", bank: "Banka", check: "Çek", note: "Senet" };
export const DEFAULT_EXPENSE_CATEGORIES = ["Kira", "Elektrik/Su", "Personel maaşı", "Nakliye", "Yakıt", "Vergi", "Reklam", "Diğer"];
export function movementMatches(section: string, kind: string, direction: string) {
  if (section === "in" || section === "out") return direction === section;
  if (section === "instruments") return kind === "check" || kind === "note";
  return kind === section;
}
export function validCashAmount(amount: number) {
  return Number.isFinite(amount) && amount > 0 && Math.abs(amount * 100 - Math.round(amount * 100)) < 0.00001;
}
export function expenseCategoryNames(custom: string[]) {
  return [...new Set([...DEFAULT_EXPENSE_CATEGORIES, ...custom.map(name => name.trim()).filter(Boolean)])];
}