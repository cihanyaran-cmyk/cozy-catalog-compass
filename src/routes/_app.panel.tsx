import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Users, Wallet, ClipboardList, AlertTriangle } from "lucide-react";
import { isLate, isOpenOrder, todayIstanbul } from "@/lib/orders";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { formatTL, formatDateTime } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { RevenueChart } from "@/components/app/RevenueChart";

export const Route = createFileRoute("/_app/panel")({
  head: () => ({ meta: [
    { title: "Ana Panel — CA MAĞAZA TAKİP" },
    { name: "description", content: "Mağazanızın günlük durumu." },
    { property: "og:title", content: "Ana Panel — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Mağazanızın günlük durumu." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Panel,
});

function Panel() {
  const { roles } = useAuth();
  const isAdmin = roles.includes("admin");
  const stats = useQuery({
    queryKey: ["panel-stats"],
    queryFn: async () => {
      const [c, b, o] = await Promise.all([
        supabase.from("customers").select("id", { count: "exact", head: true }),
        supabase.from("customers").select("balance"),
        supabase.from("sales").select("status,delivery_date").not("confirmed_at", "is", null).neq("status", "completed"),
      ]);
      const orders = o.data ?? []; const today = todayIstanbul();
      const receivable = (b.data ?? []).reduce((s, r) => s + Math.max(0, Number(r.balance)), 0);
      return { customers: c.count ?? 0, receivable, pending: orders.filter((x) => isOpenOrder(x.status)).length, late: orders.filter((x) => isLate(x, today)).length };
    },
  });
  const recent = useQuery({
    queryKey: ["recent-customers"],
    queryFn: async () => (await supabase.from("customers").select("id,full_name,phone,created_at").order("created_at", { ascending: false }).limit(5)).data ?? [],
  });
  const s = stats.data;
  const cards = [
    { label: "Toplam Müşteri", value: s?.customers ?? "—", icon: Users },
    { label: "Tahsil Edilecek Alacak", value: s ? formatTL(s.receivable) : "—", icon: Wallet },
    { label: "Bekleyen Sipariş", value: s?.pending ?? "—", icon: ClipboardList },
    { label: "Geciken Teslimat", value: s?.late ?? "—", icon: AlertTriangle },
  ];
  return (
    <div>
      <PageHeader title="Ana Panel" description="Mağazanızın güncel durumu. Ayrıntılı kâr ve personel raporları için Raporlar sayfasına bakın." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-lg border bg-card p-5">
            <div className="flex items-center justify-between text-sm text-muted-foreground">{c.label}<c.icon className="h-4 w-4 text-primary" /></div>
            <div className="mt-3 font-display text-3xl font-semibold">{c.value}</div>
          </div>
        ))}
      </div>
      <RevenueChart />
      <div className="mt-8 rounded-lg border bg-card">
        <div className="flex items-center justify-between border-b p-4">
          <h2 className="font-display text-lg font-semibold">Son eklenen müşteriler</h2>
          <Link to="/musteriler" className="text-sm text-primary hover:underline">Tümü</Link>
        </div>
        {(recent.data ?? []).length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">Henüz müşteri yok.</p>
        ) : (
          <ul className="divide-y">{recent.data!.map((r) => (
            <li key={r.id} className="flex justify-between p-4 text-sm">
              <span className="font-medium">{r.full_name}</span>
              <span className="text-muted-foreground">{r.phone} · {formatDateTime(r.created_at)}</span>
            </li>))}
          </ul>
        )}
      </div>
      {isAdmin && <p className="mt-4 text-xs text-muted-foreground">Yönetici olarak Personel & Yetki ekranından çalışanlarınıza rol atayabilirsiniz.</p>}
    </div>
  );
}
