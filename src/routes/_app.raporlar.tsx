import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Download, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { SummaryCards, type SummaryTone } from "@/components/app/SummaryCards";
import { PinnedList } from "@/components/app/PinnedList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatTL } from "@/lib/format";
import { summarize, downloadCsv, collectionsByMethod } from "@/lib/reports";
import { cashFlowSummary } from "@/lib/business-controls";
import { expenseRowsOf } from "@/lib/expense-report";
import { salesOverview, toPnlDocuments, transferCounterpartOf } from "@/lib/sales-overview";
import { todayISO } from "@/lib/finance";

/** Bilanço kokpiti ağır sorgular içerir; yalnızca sekmesi açıldığında yüklenir. */
const FinanceDashboard = lazy(() => import("@/components/app/FinanceDashboard"));


export const Route = createFileRoute("/_app/raporlar")({
  head: () => ({ meta: [
    { title: "Raporlar — CA MAĞAZA TAKİP" },
    { name: "description", content: "Ciro, kâr, en çok satan ürünler, personel performansı ve stok değeri." },
    { property: "og:title", content: "Raporlar — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Satış ve kâr raporları." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Reports,
});

function monthStart() { return todayISO().slice(0, 8) + "01"; }

function Reports() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayISO());
  const [tab, setTab] = useState("ozet");
  const data = useQuery({
    queryKey: ["report", from, to],
    queryFn: async () => {
      const startTs = `${from}T00:00:00+03:00`;
      const next = new Date(`${to}T00:00:00Z`); next.setUTCDate(next.getUTCDate() + 1); const endTs = `${next.toISOString().slice(0, 10)}T00:00:00+03:00`;
      async function all<T>(page: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
        const out: T[] = [];
        for (let o = 0; ; o += 1000) { const { data, error } = await page(o, o + 999); if (error) throw error; out.push(...(data ?? [])); if (!data || data.length < 1000) break; }
        return out;
      }
      const [itemRows, payRows, cashRows, transfers, profiles, stock, cust, sup] = await Promise.all([
        all((a, b) => supabase.from("sale_items").select("id, quantity, line_total, vat_rate, products(name, purchase_price), sales!inner(id, total, subtotal, discount, confirmed_at, doc_type, status, created_by, archived_at)")
          .not("sales.confirmed_at", "is", null).neq("sales.status", "cancelled").neq("sales.doc_type", "quote").is("sales.archived_at", null)
          .gte("sales.confirmed_at", startTs).lt("sales.confirmed_at", endTs).order("id").range(a, b)),
        all((a, b) => supabase.from("payments").select("id, method, amount, direction, cancelled_at").is("cancelled_at", null).gte("created_at", startTs).lt("created_at", endTs).order("id").range(a, b)),
        all((a, b) => supabase.from("cash_movements").select("id, direction, amount, category, description, ref_type, ref_id, created_at, cancelled_at, cash_accounts(name)").is("cancelled_at", null).gte("created_at", startTs).lt("created_at", endTs).order("id").range(a, b)),
        all((a, b) => supabase.from("finance_transfers").select("id, source_kind, target_kind").is("cancelled_at", null).gte("created_at", startTs).lt("created_at", endTs).order("id").range(a, b)),
        supabase.from("profiles").select("id, full_name"),
        supabase.from("stock").select("quantity, products(purchase_price)"),
        supabase.from("customers").select("balance"),
        supabase.from("suppliers").select("balance"),
      ]);
      const names = new Map((profiles.data ?? []).map((p) => [p.id, p.full_name]));
      const lines = itemRows.map((i) => ({
        product: i.products?.name ?? "—", quantity: i.quantity, line_total: Number(i.line_total), vat_rate: Number(i.vat_rate),
        purchase_price: Number(i.products?.purchase_price ?? 0), staff: names.get(i.sales?.created_by ?? "") || "Bilinmiyor",
      }));
      const movements = cashRows.map((c) => ({ ...c, amount: Number(c.amount) }));
      const methods = collectionsByMethod(payRows.map((p) => ({ ...p, amount: Number(p.amount) })));
      return {
        ...summarize(lines),
        methods,
        cash: cashFlowSummary(movements),
        // Net kartlar: iskonto düşülmüş ciro, dönem tahsilatı ve gerçekleşen giderler.
        overview: salesOverview({
          documents: toPnlDocuments(itemRows.map((i) => ({
            quantity: i.quantity, line_total: i.line_total, vat_rate: i.vat_rate,
            purchase_price: i.products?.purchase_price ?? 0, sales: i.sales,
          }))),
          expenses: expenseRowsOf(movements, (m) => transferCounterpartOf(m, transfers), { from, to }),
          collections: methods,
        }),
        stockValue: (stock.data ?? []).reduce((t, s) => t + Math.max(0, s.quantity) * Number(s.products?.purchase_price ?? 0), 0),
        receivable: (cust.data ?? []).reduce((t, c) => t + Math.max(0, Number(c.balance)), 0),
        payable: (sup.data ?? []).reduce((t, c) => t + Math.max(0, Number(c.balance)), 0),
      };
    },
  });
  const d = data.data;
  const cards = [["Ciro (KDV dahil)", d?.revenue], ["Ciro (KDV hariç)", d?.netRevenue], ["Brüt kâr", d?.profit], ["Nakit tahsilat", d?.methods.cash], ["Kart tahsilat", d?.methods.card], ["Havale tahsilat", d?.methods.transfer], ["Net nakit akışı", d?.cash.net], ["Stok değeri (alış)", d?.stockValue], ["Müşteri alacağı", d?.receivable], ["Tedarikçi borcu", d?.payable]] as const;
  const money = (value: number | undefined) => value === undefined ? "—" : formatTL(value);
  const overview = d?.overview;
  const remaining = overview?.remainingReceivable;
  const netProfit = overview?.netProfit;
  const summaryCards: [string, string, SummaryTone][] = [
    ["Toplam Tahsilat", money(overview?.totalCollections), "default"],
    ["Dönem Kalan Alacağı", money(remaining), (remaining ?? 0) > 0 ? "warning" : "default"],
    ["Dönem Net Kârı", money(netProfit), netProfit === undefined ? "default" : netProfit < 0 ? "negative" : "positive"],
  ];
  return (
    <Tabs value={tab} onValueChange={setTab}>
    <PinnedList header={<>
      <PageHeader title="Raporlar" description="Seçilen tarih aralığındaki onaylı satışlar" actions={<>
        <Button asChild variant="outline"><Link to="/gelir-gider">İşletme giderleri</Link></Button>
        {tab === "ozet" && <>
          <Button variant="outline" onClick={() => d && downloadCsv(`rapor_${from}_${to}.csv`, ["Ürün", "Adet", "Tutar"], d.topProducts.map((p) => [p.name, p.qty, p.total]))}><Download />Excel</Button>
          <Button variant="outline" onClick={() => window.print()}><Printer />PDF / Yazdır</Button>
        </>}
      </>} />
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Input type="date" className="w-44" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Başlangıç" />
        <span className="text-muted-foreground">—</span>
        <Input type="date" className="w-44" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Bitiş" />
      </div>
      <TabsList className="mb-4 print:hidden">
        <TabsTrigger value="ozet">Satış özeti</TabsTrigger>
        <TabsTrigger value="bilanco">Bilanço & kâr / zarar</TabsTrigger>
      </TabsList>
    </>}>
      <TabsContent value="ozet">
        <MoneyTotals values={cards.map(([label, value]): [string, string] => [label, money(value)])} />
        <SummaryCards values={summaryCards} />
        {overview && (
          <p className="mb-4 text-xs text-muted-foreground">
            Toplam tahsilat = nakit + kart + havale
            {overview.otherCollections > 0
              ? ` (diğer yöntemlerdeki ${formatTL(overview.otherCollections)} bu karta girmez)`
              : ""}
            . Dönem kalan alacağı, iskonto düşülmüş KDV dahil ciro {formatTL(overview.revenue)} − toplam
            tahsilat {formatTL(overview.totalCollections)}
            {overview.receivableDifference < 0
              ? `; fazla tahsilat ${formatTL(-overview.receivableDifference)} olduğu için kart 0 gösterir`
              : ""}
            . Dönem net kârı = brüt kâr {formatTL(overview.grossProfit)} − işletme giderleri (personel hariç){" "}
            {formatTL(overview.otherOperatingExpenses)} − personel giderleri{" "}
            {formatTL(overview.personnelExpenses)}. Cari hareketleri, virmanlar ve ortak ödemeleri gider
            sayılmaz.
          </p>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-lg border bg-card"><h2 className="border-b p-4 font-semibold">En çok satan ürünler</h2>
            <Table fit><TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card"><TableRow><TableHead>Ürün</TableHead><TableHead className="text-right">Adet</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader>
              <TableBody>{d?.topProducts.length === 0 && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">Bu aralıkta satış yok.</TableCell></TableRow>}
                {d?.topProducts.map((p) => <TableRow key={p.name}><TableCell>{p.name}</TableCell><TableCell className="text-right">{p.qty}</TableCell><TableCell className="text-right">{formatTL(p.total)}</TableCell></TableRow>)}</TableBody></Table></div>
          <div className="rounded-lg border bg-card"><h2 className="border-b p-4 font-semibold">Personel satış performansı</h2>
            <Table fit><TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card"><TableRow><TableHead>Personel</TableHead><TableHead className="text-right">Satış</TableHead></TableRow></TableHeader>
              <TableBody>{d?.topStaff.map((s) => <TableRow key={s.name}><TableCell>{s.name}</TableCell><TableCell className="text-right">{formatTL(s.total)}</TableCell></TableRow>)}</TableBody></Table></div>
        </div>
      </TabsContent>
      <TabsContent value="bilanco">
        <Suspense fallback={<div className="py-10 text-center text-sm text-muted-foreground">Bilanço hazırlanıyor…</div>}>
          <FinanceDashboard from={from} to={to} />
        </Suspense>
      </TabsContent>
    </PinnedList>
    </Tabs>
  );
}
