/**
 * Net özet kartları: kâr yeşil, zarar kırmızı, tahsil edilmemiş alacak uyarı
 * renginde gösterilir. Görsel düzen `MoneyTotals` ile aynıdır; yalnızca değer
 * tonu (rengi) farklıdır.
 */
export type SummaryTone = "default" | "warning" | "positive" | "negative";

const tones: Record<SummaryTone, string> = {
  default: "",
  warning: "text-amber-700 dark:text-amber-300",
  positive: "text-emerald-700 dark:text-emerald-400",
  negative: "text-destructive",
};

export function SummaryCards({
  values,
}: {
  values: readonly (readonly [label: string, value: string, tone?: SummaryTone])[];
}) {
  return (
    <div className="mb-4 grid w-full gap-3 sm:grid-cols-3">
      {values.map(([label, value, tone = "default"]) => (
        <div key={label} className="min-w-0 rounded-lg border bg-card px-3 py-2.5">
          <div className="truncate text-xs text-muted-foreground">{label}</div>
          <div
            className={
              "mt-1 whitespace-nowrap text-lg font-semibold tabular-nums tracking-tight " +
              tones[tone]
            }
          >
            {value}
          </div>
        </div>
      ))}
    </div>
  );
}
