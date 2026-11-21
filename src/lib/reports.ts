export type ReportLine = { product: string; quantity: number; line_total: number; vat_rate: number; purchase_price: number; staff: string };

/** Kâr = KDV hariç satış tutarı − (adet × alış fiyatı). */
export function summarize(lines: ReportLine[]) {
  let revenue = 0, profit = 0;
  const prod = new Map<string, { qty: number; total: number }>();
  const staff = new Map<string, number>();
  for (const l of lines) {
    const net = l.line_total / (1 + l.vat_rate / 100);
    revenue += l.line_total;
    profit += net - l.quantity * l.purchase_price;
    const p = prod.get(l.product) ?? { qty: 0, total: 0 };
    p.qty += l.quantity; p.total += l.line_total; prod.set(l.product, p);
    staff.set(l.staff, (staff.get(l.staff) ?? 0) + l.line_total);
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    revenue: r2(revenue), profit: r2(profit),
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
