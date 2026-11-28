import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Download, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { PinnedList } from "@/components/app/PinnedList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL } from "@/lib/format";
import { summarize, downloadCsv } from "@/lib/reports";
import { todayISO } from "@/lib/finance";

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
  const data = useQuery({
    queryKey: ["report", from, to],
    queryFn: async () => {
      const [items, profiles, stock, cust, sup] = await Promise.all([
        supabase.from("sale_items").select("quantity, line_total, vat_rate, products(name, purchase_price), sales!inner(confirmed_at, doc_type, status, created_by)")
          .not("sales.confirmed_at", "is", null).neq("sales.status", "cancelled").neq("sales.doc_type", "quote")
          .gte("sales.confirmed_at", `${from}T00:00:00+03:00`).lte("sales.confirmed_at", `${to}T23:59:59+03:00`),
        supabase.from("profiles").select("id, full_name"),
        supabase.from("stock").select("quantity, products(purchase_price)"),
        supabase.from("customers").select("balance"),
        supabase.from("suppliers").select("balance"),
      ]);
      const names = new Map((profiles.data ?? []).map((p) => [p.id, p.full_name]));
      const lines = (items.data ?? []).map((i) => ({
        product: i.products?.name ?? "—", quantity: i.quantity, line_total: Number(i.line_total), vat_rate: Number(i.vat_rate),
        purchase_price: Number(i.products?.purchase_price ?? 0), staff: names.get(i.sales?.created_by ?? "") || "Bilinmiyor",
      }));
      return {
        ...summarize(lines),
        stockValue: (stock.data ?? []).reduce((t, s) => t + Math.max(0, s.quantity) * Number(s.products?.purchase_price ?? 0), 0),
        receivable: (cust.data ?? []).reduce((t, c) => t + Math.max(0, Number(c.balance)), 0),
        payable: (sup.data ?? []).reduce((t, c) => t + Math.max(0, Number(c.balance)), 0),
      };
    },
  });
  const d = data.data;
  const cards = [["Ciro (KDV dahil)", d?.revenue], ["Brüt kâr", d?.profit], ["Stok değeri (alış)", d?.stockValue], ["Müşteri alacağı", d?.receivable], ["Tedarikçi borcu", d?.payable]] as const;
  const money = (value: number | undefined) => value === undefined ? "—" : formatTL(value);
  return (
    <PinnedList header={<>
      <PageHeader title="Raporlar" description="Seçilen tarih aralığındaki onaylı satışlar" actions={<>
        <Button asChild variant="outline"><Link to="/gelir-gider">Gelir gider</Link></Button>
        <Button variant="outline" onClick={() => d && downloadCsv(`rapor_${from}_${to}.csv`, ["Ürün", "Adet", "Tutar"], d.topProducts.map((p) => [p.name, p.qty, p.total]))}><Download />Excel</Button>
        <Button variant="outline" onClick={() => window.print()}><Printer />PDF / Yazdır</Button></>} />
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Input type="date" className="w-44" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Başlangıç" />
        <span className="text-muted-foreground">—</span>
        <Input type="date" className="w-44" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Bitiş" />
      </div>
      <MoneyTotals values={cards.map(([label, value]): [string, string] => [label, money(value)])} />
    </>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border bg-card"><h2 className="border-b p-4 font-semibold">En çok satan ürünler</h2>
          <Table fit><TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card"><TableRow><TableHead>Ürün</TableHead><TableHead className="text-right">Adet</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader>
            <TableBody>{d?.topProducts.length === 0 && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">Bu aralıkta satış yok.</TableCell></TableRow>}
              {d?.topProducts.map((p) => <TableRow key={p.name}><TableCell>{p.name}</TableCell><TableCell className="text-right">{p.qty}</TableCell><TableCell className="text-right">{formatTL(p.total)}</TableCell></TableRow>)}</TableBody></Table></div>
        <div className="rounded-lg border bg-card"><h2 className="border-b p-4 font-semibold">Personel satış performansı</h2>
          <Table fit><TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card"><TableRow><TableHead>Personel</TableHead><TableHead className="text-right">Satış</TableHead></TableRow></TableHeader>
            <TableBody>{d?.topStaff.map((s) => <TableRow key={s.name}><TableCell>{s.name}</TableCell><TableCell className="text-right">{formatTL(s.total)}</TableCell></TableRow>)}</TableBody></Table></div>
      </div>
    </PinnedList>
  );
}
