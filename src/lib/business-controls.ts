export type AccountKind = "cash" | "customer" | "supplier";
export function validateTransfer(source: string, target: string, amount: number, description: string) {
 if (!source || !target) return "Kaynak ve hedef seçin.";
 if (source === target) return "Kaynak ve hedef aynı olamaz.";
 if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.00001) return "Sıfırdan büyük, en fazla iki ondalıklı tutar girin.";
 if (description.trim().length < 3 || description.trim().length > 500) return "Açıklama 3-500 karakter olmalı.";
 return null;
}
export function supplierOrderGroup(status: string, productionState?: string) {
 if (status === "cancelled" || productionState === "rejected") return "unapproved";
 if (["accepted", "ready", "received"].includes(productionState ?? "") || status === "received") return "approved";
 return "pending";
}
export function cashFlowSummary(rows: { direction: string; amount: number; ref_type: string | null; cancelled_at?: string | null }[]) {
 let income = 0, expense = 0;
 for (const row of rows) {
  if (row.ref_type === "virman_internal" || row.cancelled_at) continue;
  if (row.direction === "in") income += Number(row.amount);
  else expense += Number(row.amount);
 }
 const round = (n: number) => Math.round(n * 100) / 100;
 return { income: round(income), expense: round(expense), net: round(income - expense) };
}

export function supplierOrderMatches(filter: string, status: string, productionState?: string) {
 if (filter === "all") return true;
 if (filter === "pending") return !["received", "cancelled"].includes(status) && !["received", "rejected"].includes(productionState ?? "");
 if (filter === "unapproved") return supplierOrderGroup(status, productionState) !== "approved";
 return supplierOrderGroup(status, productionState) === "approved";
}
export function customerApprovalAllows(required: boolean, approved: boolean) { return !required || approved; }
