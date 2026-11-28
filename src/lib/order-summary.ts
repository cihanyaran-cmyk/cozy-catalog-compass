export type AmountRow = { total: number | string; status: string };
export function orderTotal(rows: readonly AmountRow[]) {
  return Math.round(rows.reduce((sum, row) => row.status === "cancelled" ? sum : sum + Number(row.total), 0) * 100) / 100;
}

/** Satır tutarının henüz sevk edilmemiş payı. Tamamı sevk edildiyse sıfırdır. */
export function unshippedValue(quantity: number | string, shippedQty: number | string, lineTotal: number | string) {
  const qty = Number(quantity);
  if (!(qty > 0)) return 0;
  const shipped = Math.min(qty, Math.max(0, Number(shippedQty) || 0));
  return Number(lineTotal) * (qty - shipped) / qty;
}

export function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export const SUPPLIER_FILTERS = [
  { value: "pending", label: "Bekleyen siparişler" },
  { value: "ready", label: "Hazır olanlar" },
  { value: "awaiting", label: "Onay bekleyenler" },
  { value: "approved", label: "Onaylanmış siparişler" },
  { value: "received", label: "Teslim alınanlar" },
  { value: "unapproved", label: "Onaylanmamış / reddedilenler" },
  { value: "all", label: "Tüm siparişler" },
] as const;

type Purchase = AmountRow & {
  archived_at: string | null;
  supplier_approval_required: boolean;
  supplier_approved_at: string | null;
  production_orders: { state: string } | null;
};
export function purchaseMatches(p: Purchase, filter: string): boolean {
  if (filter === "archived") return Boolean(p.archived_at);
  if (p.archived_at) return false;
  const state = p.production_orders?.state ?? (p.supplier_approved_at || !p.supplier_approval_required ? "accepted" : "requested");
  const rejected = p.status === "cancelled" || state === "rejected";
  const received = p.status === "received" || state === "received";
  switch (filter) {
    case "all": return true;
    case "pending": return !received && !rejected;
    case "ready": return !received && !rejected && state === "ready";
    case "awaiting": return !received && !rejected && state === "requested";
    case "approved": return !rejected && (received || ["accepted", "ready"].includes(state));
    case "received": return !rejected && received;
    case "unapproved": return rejected || state === "requested";
    default: return false;
  }
}

export function totalsByParty<T extends AmountRow>(rows: readonly T[], party: (row: T) => string | null) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const id = party(row);
    if (!id || row.status === "cancelled") continue;
    totals.set(id, (totals.get(id) ?? 0) + Number(row.total));
  }
  return totals;
}

export async function readAllRows<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await read(from, from + 499);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < 500) return rows;
  }
}