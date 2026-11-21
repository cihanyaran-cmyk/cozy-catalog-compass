const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const dt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul" });
const d = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" });

export const formatTL = (v: number | string | null | undefined) => tl.format(Number(v ?? 0));
export const formatDateTime = (v: string | Date) => dt.format(new Date(v));
export const formatDate = (v: string | Date) => d.format(new Date(v));

export const ROLE_LABELS = {
  admin: "Yönetici",
  sales: "Satış Personeli",
  warehouse: "Depo Personeli",
  accounting: "Muhasebe",
} as const;
export type AppRole = keyof typeof ROLE_LABELS;
