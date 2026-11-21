export type DueStatus = "paid" | "overdue" | "soon" | "later";
export const DUE_LABELS: Record<DueStatus, string> = { paid: "Ödendi", overdue: "Gecikmiş", soon: "Yaklaşıyor", later: "İleri vade" };

/** Vade durumu: 7 gün içindeki vadeler "yaklaşıyor" sayılır. Tarihler YYYY-MM-DD. */
export function dueStatus(due: string, paid: boolean, today: string): DueStatus {
  if (paid) return "paid";
  if (due < today) return "overdue";
  const diff = (new Date(due).getTime() - new Date(today).getTime()) / 86400000;
  return diff <= 7 ? "soon" : "later";
}

/** Toplamı eşit taksitlere böler; kuruş farkı son taksite eklenir. */
export function splitInstallments(total: number, count: number, first: string): { due_date: string; amount: number }[] {
  const per = Math.floor((total / count) * 100) / 100;
  return Array.from({ length: count }, (_, i) => {
    const f = new Date(first + "T00:00:00Z");
    const y = f.getUTCFullYear(), m = f.getUTCMonth() + i;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const d = new Date(Date.UTC(y, m, Math.min(f.getUTCDate(), last)));
    const amount = i === count - 1 ? Math.round((total - per * (count - 1)) * 100) / 100 : per;
    return { due_date: d.toISOString().slice(0, 10), amount };
  });
}

export const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
