export type EditableTransfer = { id: string; amount: number; description: string; cancelled_at: string | null; created_at?: string };

// Only original posting notes contain the transfer ID. Corrections remain audit history.
export function transferForEntry(transfers: EditableTransfer[], description: string | null) {
  const id = /^Virman ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}) — /i.exec(description ?? "")?.[1];
  return id ? transfers.find(t => t.id === id && t.cancelled_at === null) : undefined;
}