export const STATUS_LABELS: Record<string, string> = {
  open: "Taslak", received: "Sipariş alındı", approved: "Onaylandı", production: "Üretimde", ready: "Hazır",
  in_warehouse: "Depoda", shipped: "Sevkiyata çıktı", delivered: "Teslim edildi", cancelled: "İptal edildi", completed: "Tamamlandı",
};
export const TRACK_STATUSES = ["received", "approved", "production", "ready", "in_warehouse", "shipped", "delivered"] as const;
const CLOSED = new Set(["delivered", "cancelled", "completed"]);

export const isOpenOrder = (status: string) => !CLOSED.has(status) && status !== "open";

/** Teslim tarihi bugünden önceyse ve sipariş kapanmadıysa gecikmiştir. today: YYYY-MM-DD (İstanbul). */
export function isLate(o: { status: string; delivery_date: string | null }, today: string) {
  return !!o.delivery_date && isOpenOrder(o.status) && o.delivery_date < today;
}

export const todayIstanbul = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
