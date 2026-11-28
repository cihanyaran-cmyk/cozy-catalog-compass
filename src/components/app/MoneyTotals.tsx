const eightAcross = "repeat(auto-fit, minmax(min(100%, max(12.25rem, calc((100% - 5.25rem) / 8))), 1fr))";

export function MoneyTotals({ values }: { values: readonly (readonly [string, string])[] }) {
  return <div className="mb-4 grid w-full gap-3" style={{ gridTemplateColumns: eightAcross }}>
    {values.map(([label, value]) => <div key={label} className="min-w-0 rounded-lg border bg-card px-3 py-2.5"><div className="truncate text-xs text-muted-foreground">{label}</div><div className="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums tracking-tight">{value}</div></div>)}
  </div>;
}
