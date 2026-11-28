export type EditableTransfer = { id: string; amount: number; description: string; cancelled_at: string | null; created_at?: string };

const transferIdInNote = /^Virman ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) — /i;
const removedTransferNote = /^Virman silindi — (.*)$/;

// Only original posting notes contain the transfer ID. Corrections remain audit history.
export function transferForEntry(transfers: EditableTransfer[], description: string | null) {
  const id = transferIdInNote.exec(description ?? "")?.[1];
  return id ? transfers.find(t => t.id === id && t.cancelled_at === null) : undefined;
}

/** Silinen virman ve tahsilatın kendisi ile ters kaydı ekstrede gösterilmez. */
export function isRemovedLedgerEntry(description: string | null, paymentCancelled: boolean, transfers: EditableTransfer[]) {
  if (paymentCancelled || description === "Tahsilat silindi") return true;
  const cancelled = transfers.filter(t => t.cancelled_at);
  const id = transferIdInNote.exec(description ?? "")?.[1];
  if (id && cancelled.some(t => t.id === id)) return true;
  const removed = removedTransferNote.exec(description ?? "");
  return Boolean(removed && cancelled.some(t => t.description === removed[1]));
}