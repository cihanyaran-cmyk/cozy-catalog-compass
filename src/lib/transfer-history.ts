export type EditableTransfer = { id: string; amount: number; description: string; cancelled_at: string | null; created_at?: string; source_kind?: string; source_id?: string; target_kind?: string; target_id?: string };
const uuidRe = /Virman ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
export function transferForEntry(transfers: EditableTransfer[], description: string | null) {
  const text = description ?? "";
  const id = uuidRe.exec(text)?.[1];
  if (id) {
    const byId = transfers.find(t => t.id === id && t.cancelled_at === null);
    if (byId) return byId;
  }
  const m = text.match(/^Virman düzeltmesi\s*[---]\s*(.+)$/i);
  if (!m) return undefined;
  const tail = (m[1] ?? "").replace(uuidRe, "").replace(/^[\s---]+/, "").trim();
  return tail ? transfers.find(t => t.cancelled_at === null && (t.description === tail || tail.endsWith(t.description))) : undefined;
}
export function isRemovedLedgerEntry(description: string | null, paymentCancelled: boolean, transfers: EditableTransfer[]) {
  const text = description ?? "";
  if (paymentCancelled || text === "Tahsilat silindi" || text.startsWith("Virman silindi")) return true;
  const cancelled = transfers.filter(t => t.cancelled_at !== null);
  const id = uuidRe.exec(text)?.[1];
  if (id && cancelled.some(t => t.id === id)) return true;
  if (text.startsWith("Virman düzeltmesi")) {
    const m = text.match(/^Virman düzeltmesi\s*[---]\s*(.+)$/i);
    const tail = m ? (m[1] ?? "").replace(uuidRe, "").replace(/^[\s---]+/, "").trim() : "";
    if (tail && cancelled.some(t => t.description === tail || tail.endsWith(t.description))) return true;
  }
  return false;
}
