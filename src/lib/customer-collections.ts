export type PaymentSlice = { customer_id: string | null; amount: number | string; method: string; created_at: string; cancelled_at?: string | null };
export type MethodTotals = { cash: number; card: number; transfer: number; total: number };

export function istanbulDay(iso: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));
}

export function inDayRange(iso: string, from: string, to: string) {
  if (!from && !to) return true;
  const day = istanbulDay(iso);
  return (!from || day >= from) && (!to || day <= to);
}

const emptyTotals = (): MethodTotals => ({ cash: 0, card: 0, transfer: 0, total: 0 });

function add(bucket: MethodTotals, method: string, amount: number) {
  if (method !== "cash" && method !== "card" && method !== "transfer") return;
  const next = Math.round((bucket[method] + amount) * 100) / 100;
  bucket[method] = next;
  bucket.total = Math.round((bucket.total + amount) * 100) / 100;
}

export type TransferSlice = {
  amount: number | string;
  description: string;
  created_at: string;
  cancelled_at?: string | null;
  source_kind: string;
  source_id: string;
  target_kind: string;
  target_id: string;
};

/** Virman açıklaması veya kasa türü: kart, nakit ya da havale. */
export function channelOf(description: string, accountKind?: string | null): "cash" | "card" | "transfer" {
  const text = description.toLocaleUpperCase("tr");
  if (text.includes("KART") || text.includes("KREDİ") || text.includes("KREDI")) return "card";
  if (text.includes("HAVALE") || text.includes("EFT")) return "transfer";
  if (text.includes("NAKİT") || text.includes("NAKIT")) return "cash";
  if (accountKind === "cash") return "cash";
  if (accountKind === "bank" || accountKind === "check") return "transfer";
  return "transfer";
}

function endOf(row: TransferSlice, kind: string, side: "source" | "target") {
  const same = side === "source" ? row.source_kind === kind : row.target_kind === kind;
  if (!same) return null;
  return side === "source"
    ? { id: row.source_id, otherKind: row.target_kind, otherId: row.target_id }
    : { id: row.target_id, otherKind: row.source_kind, otherId: row.source_id };
}

function remember(all: MethodTotals, byParty: Map<string, MethodTotals>, partyId: string, method: string, amount: number) {
  add(all, method, amount);
  const current = byParty.get(partyId) ?? emptyTotals();
  add(current, method, amount);
  byParty.set(partyId, current);
}

export function paymentTotals(rows: readonly PaymentSlice[], customerIds?: ReadonlySet<string>) {
  return collectedTotals({ payments: rows, transfers: [], party: "customer", ...(customerIds ? { ids: customerIds } : {}) });
}

export function collectedTotals({ payments, transfers, party, ids, accountKinds = new Map() }: {
  payments: readonly PaymentSlice[];
  transfers: readonly TransferSlice[];
  party: "customer" | "supplier";
  ids?: ReadonlySet<string>;
  accountKinds?: ReadonlyMap<string, string>;
}) {
  const all = emptyTotals();
  const byCustomer = new Map<string, MethodTotals>();
  for (const row of payments) {
    if (row.cancelled_at || !row.customer_id) continue;
    if (ids && !ids.has(row.customer_id)) continue;
    remember(all, byCustomer, row.customer_id, row.method, Number(row.amount));
  }
  for (const row of transfers) {
    if (row.cancelled_at) continue;
    const ends = party === "customer"
      ? [endOf(row, "customer", "source"), endOf(row, "customer", "target")]
      : [endOf(row, "supplier", "target"), endOf(row, "supplier", "source")];
    for (const end of ends) {
      if (!end || (ids && !ids.has(end.id))) continue;
      const accountKind = end.otherKind === "cash" ? accountKinds.get(end.otherId) : null;
      remember(all, byCustomer, end.id, channelOf(row.description, accountKind), Number(row.amount));
    }
  }
  return { all, byCustomer };
}
