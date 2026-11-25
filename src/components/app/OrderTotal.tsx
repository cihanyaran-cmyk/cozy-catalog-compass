import { formatTL } from "@/lib/format";
import { orderTotal, type AmountRow } from "@/lib/order-summary";

export function OrderTotal({ rows, label = "Sipariş toplamı", loading = false, error = false }: { rows: readonly AmountRow[]; label?: string; loading?: boolean; error?: boolean }) {
  return <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-y py-4" aria-live="polite">
    <div><span className="font-medium">{label}</span><span className="ml-2 text-sm text-muted-foreground">{rows.length} belge · İptal hariç</span></div>
    <span className="font-display text-2xl font-semibold tabular-nums">{error ? "Toplam yüklenemedi" : loading ? "Yükleniyor…" : formatTL(orderTotal(rows))}</span>
  </div>;
}