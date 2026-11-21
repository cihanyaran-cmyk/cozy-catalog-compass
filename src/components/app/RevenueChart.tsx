import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { dailySeries } from "@/lib/reports";
import { todayISO } from "@/lib/finance";
import { formatTL } from "@/lib/format";

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" });

export function RevenueChart() {
  const q = useQuery({
    queryKey: ["revenue-30"],
    queryFn: async () => {
      const today = todayISO();
      const start = new Date(Date.now() - 30 * 86400000).toISOString();
      const { data } = await supabase.from("sales").select("total, confirmed_at").not("confirmed_at", "is", null).neq("status", "cancelled").neq("doc_type", "quote").gte("confirmed_at", start);
      const series = dailySeries((data ?? []).map((s) => ({ date: dayFmt.format(new Date(s.confirmed_at!)), total: Number(s.total) })), 30, today);
      return { series, sum: series.reduce((t, d) => t + d.total, 0) };
    },
  });
  return (
    <div className="mt-8 rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between"><h2 className="font-display text-lg font-semibold">Son 30 gün ciro</h2><span className="text-sm text-muted-foreground">{formatTL(q.data?.sum ?? 0)}</span></div>
      <ChartContainer config={{ total: { label: "Ciro", color: "var(--primary)" } }} className="h-64 w-full">
        <BarChart data={q.data?.series ?? []}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} interval={4} />
          <YAxis tickLine={false} axisLine={false} width={70} tickFormatter={(v: number) => `${Math.round(v / 1000)}B ₺`} />
          <ChartTooltip content={<ChartTooltipContent formatter={(v) => formatTL(Number(v))} />} />
          <Bar dataKey="total" fill="var(--color-total)" radius={4} />
        </BarChart>
      </ChartContainer>
    </div>
  );
}
