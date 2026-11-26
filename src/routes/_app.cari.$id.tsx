import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArchiveButton } from "@/components/app/ArchiveButton";
import { Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PaymentForm } from "@/components/app/PaymentForm";
import { PaymentEditButton } from "@/components/app/PaymentEditButton";
import { TransferEditButton, usePartyTransfers } from "@/components/app/TransferEditButton";
import { transferForEntry } from "@/lib/transfer-history";
import { formatTL, formatDateTime } from "@/lib/format";
import { OrderTotal } from "@/components/app/OrderTotal";
import { readAllRows } from "@/lib/order-summary";

export const Route = createFileRoute("/_app/cari/$id")({
  head: () => ({ meta: [
    { title: "Cari Ekstre — CA MAĞAZA TAKİP" },
    { name: "description", content: "Müşteri cari hesap ekstresi ve tahsilat." },
    { property: "og:title", content: "Cari Ekstre — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Müşteri cari hesap ekstresi." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Statement,
});

function Statement() {
  const { id } = Route.useParams();
  const [archived, setArchived] = useState(false);
  const transfers = usePartyTransfers("customer", id);
  const c = useQuery({ queryKey: ["customer", id], queryFn: async () => (await supabase.from("customers").select("*").eq("id", id).single()).data });
  const led = useQuery({ queryKey: ["ledger", id], queryFn: async () => (await supabase.from("customer_ledger").select("*").eq("customer_id", id).order("created_at")).data ?? [] });
  const sales = useQuery({ queryKey: ["cust-sales", id], queryFn: () => readAllRows((from, to) => supabase.from("sales").select("id,doc_no,doc_type,status,total,created_at,archived_at").eq("customer_id", id).order("created_at", { ascending: false }).order("id").range(from, to)) });
  const visibleSales = (sales.data ?? []).filter(s => Boolean(s.archived_at) === archived);
  const pays = useQuery({ queryKey: ["cust-pays", id], queryFn: async () => (await supabase.from("payments").select("id,amount,created_at").is("cancelled_at", null).eq("customer_id", id)).data ?? [] });
  const payMap = new Map(pays.data?.map((p) => [p.id, p]));
  const shown = new Set<string>();
  let run = 0;
  const rows = (led.data ?? []).map((l) => { run += l.entry_type === "debit" ? Number(l.amount) : -Number(l.amount); return { ...l, run }; });
  const cu = c.data;
  if (!cu) return <p className="text-muted-foreground">Yükleniyor…</p>;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <Link to="/musteriler" className="text-sm text-muted-foreground hover:text-foreground">← Müşteriler</Link>
        <Button variant="outline" onClick={() => window.print()}><Printer />Ekstre yazdır</Button>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h1 className="font-display text-3xl font-semibold">{cu.full_name}</h1>
          <p className="text-sm text-muted-foreground">{[cu.phone, cu.phone2, cu.email, [cu.district, cu.city, cu.country].filter(Boolean).join(" / ")].filter(Boolean).join(" · ")}</p>
          {cu.notes && <p className="mt-1 text-sm">{cu.notes}</p>}</div>
        <div className="text-right"><div className="text-sm text-muted-foreground">Bakiye</div>
          <div className={`font-display text-3xl font-semibold ${Number(cu.balance) > 0 ? "text-destructive" : "text-success"}`}>{formatTL(cu.balance)}</div>
          <div className="text-xs text-muted-foreground">{Number(cu.balance) > 0 ? "Müşteri borçlu" : Number(cu.balance) < 0 ? "Müşteri alacaklı" : "Hesap kapalı"}</div></div>
      </div>
      <div className="rounded-lg border bg-card p-4"><PaymentForm customerId={id} suggested={Math.max(0, Number(cu.balance))} /></div>
      <div className="rounded-lg border bg-card"><Table>
        <TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Borç</TableHead><TableHead className="text-right">Alacak</TableHead><TableHead className="text-right">Bakiye</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">Hareket yok.</TableCell></TableRow>}
          {rows.map((r) => (
            <TableRow key={r.id}><TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.created_at)}</TableCell>
              <TableCell>{r.sale_id ? <Link to="/satislar/$id" params={{ id: r.sale_id }} className="hover:underline">{r.description}</Link> : r.description}{(() => { const transfer = transferForEntry(transfers.data ?? [], r.description); return transfer ? <TransferEditButton transfer={transfer} /> : null; })()}</TableCell>
              <TableCell className="text-right">{r.entry_type === "debit" ? formatTL(r.amount) : ""}</TableCell>
              <TableCell className="text-right">{r.entry_type === "credit" ? formatTL(r.amount) : ""}{(() => { const p = r.payment_id ? payMap.get(r.payment_id) : undefined; if (!p || shown.has(p.id)) return null; shown.add(p.id); return <PaymentEditButton kind="customer" id={p.id} amount={Number(p.amount)} createdAt={p.created_at} />; })()}</TableCell>
              <TableCell className="text-right font-medium">{formatTL(r.run)}</TableCell></TableRow>))}
        </TableBody></Table></div>
      <div className="print:hidden">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-xl font-semibold">Teklif / sipariş / satış</h2><Button variant="outline" onClick={() => setArchived(!archived)}>{archived ? "Güncel belgeler" : "Arşiv"}</Button></div>
        <OrderTotal rows={visibleSales.filter(s => s.doc_type !== "quote")} label="Sipariş / satış toplamı" loading={sales.isPending} error={sales.isError} />
        <OrderTotal rows={visibleSales.filter(s => s.doc_type === "quote")} label="Teklif toplamı" loading={sales.isPending} error={sales.isError} />
        <div className="divide-y rounded-lg border bg-card text-sm">
          {visibleSales.length === 0 && <p className="p-4 text-muted-foreground">Belge yok.</p>}
          {visibleSales.map((s) => <div key={s.id} className="flex items-center gap-2 pr-2"><Link to="/satislar/$id" params={{ id: s.id }} className="flex flex-1 flex-wrap justify-between gap-2 p-3 hover:bg-muted">
            <span>#{s.doc_no} · {s.doc_type === "quote" ? "Teklif" : s.doc_type === "order" ? "Sipariş" : "Satış"}</span><span>{formatTL(s.total)} · {formatDateTime(s.created_at)}</span></Link><ArchiveButton kind="sale" id={s.id} archived={Boolean(s.archived_at)} /></div>)}
        </div>
      </div>
    </div>
  );
}
