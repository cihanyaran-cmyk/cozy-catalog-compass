export type ReportLine = { product: string; quantity: number; line_total: number; vat_rate: number; purchase_price: number; staff: string };

/** Kâr = KDV hariç satış tutarı − (adet × alış fiyatı). */
export function summarize(lines: ReportLine[]) {
  let revenue = 0, netRevenue = 0, profit = 0;
  const prod = new Map<string, { qty: number; total: number }>();
  const staff = new Map<string, number>();
  for (const l of lines) {
    const net = l.line_total / (1 + l.vat_rate / 100);
    revenue += l.line_total; netRevenue += net;
    profit += net - l.quantity * l.purchase_price;
    const p = prod.get(l.product) ?? { qty: 0, total: 0 };
    p.qty += l.quantity; p.total += l.line_total; prod.set(l.product, p);
    staff.set(l.staff, (staff.get(l.staff) ?? 0) + l.line_total);
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    revenue: r2(revenue), netRevenue: r2(netRevenue), profit: r2(profit),
    topProducts: [...prod.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.qty - a.qty).slice(0, 10),
    topStaff: [...staff.entries()].map(([name, total]) => ({ name, total: r2(total) })).sort((a, b) => b.total - a.total),
  };
}

/** Son N günü (bugün dahil) boş günler 0 olacak şekilde gün gün toplar. */
export function dailySeries(rows: { date: string; total: number }[], days: number, today: string) {
  const map = new Map<string, number>();
  for (const r of rows) map.set(r.date, (map.get(r.date) ?? 0) + r.total);
  const end = new Date(today + "T00:00:00Z");
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(end); d.setUTCDate(end.getUTCDate() - (days - 1 - i));
    const key = d.toISOString().slice(0, 10);
    return { date: key, label: `${key.slice(8, 10)}.${key.slice(5, 7)}`, total: map.get(key) ?? 0 };
  });
}

export function csvCell(v: string | number | null | undefined) {
  let t = String(v ?? "");
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return `"${t.replace(/"/g, '""')}"`;
}

export function downloadCsv(name: string, head: string[], rows: (string | number | null | undefined)[][]) {
  const lines = rows.map((r) => r.map(csvCell).join(";"));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + [head.join(";"), ...lines].join("\n")], { type: "text/csv" }));
  a.download = name; a.click();
}

/**
 * Sayfa sayfa okuyarak tüm satırları getirir (PostgREST varsayılan satır sınırı).
 * Yalnızca toplam gereken yerlerde ve kullanıcı raporu istediğinde çağrılmalıdır.
 */
export async function readPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await page(offset, offset + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) return rows;
  }
}

/** Tahsilatları yönteme göre toplar; iptal edilenler ve müşteriye yapılan ödemeler (out) hariç. */
export function collectionsByMethod(rows: { method: string; amount: number; direction: string; cancelled_at: string | null }[]) {
  const t = { cash: 0, card: 0, transfer: 0, other: 0 };
  for (const r of rows) {
    if (r.cancelled_at || r.direction !== "in") continue;
    const k = r.method === "cash" || r.method === "card" || r.method === "transfer" ? r.method : "other";
    t[k] += Number(r.amount);
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { cash: r2(t.cash), card: r2(t.card), transfer: r2(t.transfer), other: r2(t.other) };
}
