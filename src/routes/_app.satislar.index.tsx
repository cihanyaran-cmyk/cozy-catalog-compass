import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArchiveButton } from "@/components/app/ArchiveButton";
import { Plus, Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDate } from "@/lib/format";
import { DOC_LABELS } from "@/lib/sales";
import { downloadCsv } from "@/lib/reports";
import { OrderTotal } from "@/components/app/OrderTotal";
import { readAllRows } from "@/lib/order-summary";

export const Route = createFileRoute("/_app/satislar/")({
  head: () => ({ meta: [
    { title: "Satışlar — CA MAĞAZA TAKİP" },
    { name: "description", content: "Teklif, sipariş ve satış belgeleri." },
    { property: "og:title", content: "Satışlar — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Teklif, sipariş ve satış belgeleri." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: SalesList,
});

function SalesList() {
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["sales"], queryFn: () => readAllRows((from, to) => supabase.from("sales").select("*, customers(full_name)").order("created_at", { ascending: false }).order("id").range(from, to)) });
  const term = q.trim().toLocaleLowerCase("tr");
  const unlinkedPays = useQuery({ queryKey: ["all-unlinked-pays"], queryFn: async () => { const [p, sa] = await Promise.all([supabase.from("payments").select("customer_id,amount,sale_id,cancelled_at"), supabase.from("sales").select("id,customer_id,total,paid,doc_type,status,archived_at,created_at").is("archived_at", null).neq("status", "cancelled").order("created_at")]); const poolByCust: Record<string, number> = {}; for (const x of (p.data ?? [])) { if (!x.cancelled_at && !x.sale_id && x.customer_id) poolByCust[x.customer_id] = (poolByCust[x.customer_id] || 0) + Number(x.amount || 0); } const map: Record<string, number> = {}; for (const r of (sa.data ?? [])) { if (r.doc_type === "quote" || !r.customer_id) continue; const need = Math.max(0, Number(r.total || 0) - Number(r.paid || 0)); const add = Math.min(need, poolByCust[r.customer_id] || 0); map[r.id] = add; poolByCust[r.customer_id] = (poolByCust[r.customer_id] || 0) - add; } return map; } }); const rows = (list.data ?? []).filter((s) => (type === "archived" ? Boolean(s.archived_at) : !s.archived_at && (type === "all" || s.doc_type === type)) &&
    (!term || String(s.doc_no).includes(term) || (s.customers?.full_name ?? "").toLocaleLowerCase("tr").includes(term)));
  return (
    <div>
      <PageHeader title="Satışlar" description={`${rows.length} belge`} actions={<>
        <Button variant="outline" disabled={rows.length === 0} onClick={() => downloadCsv(`satislar_${type}.csv`, ["No", "Tarih", "Tür", "Müşteri", "Tutar", "Tahsil Edilen", "Kalan", "Durum"], rows.map((s) => [s.doc_no, formatDate(s.created_at), DOC_LABELS[s.doc_type], s.customers?.full_name ?? "", Number(s.total), Number(s.paid), s.doc_type === "quote" ? "" : Number(s.total) - Number(s.paid), s.archived_at ? "Arşiv" : s.status]))}><Download />Excel</Button>
        <Button asChild><Link to="/satislar/yeni"><Plus />Yeni Satış</Link></Button></>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Tabs value={type} onValueChange={setType}><TabsList><TabsTrigger value="all">Tümü</TabsTrigger><TabsTrigger value="quote">Teklifler</TabsTrigger><TabsTrigger value="order">Siparişler</TabsTrigger><TabsTrigger value="sale">Satışlar</TabsTrigger><TabsTrigger value="archived">Arşiv</TabsTrigger></TabsList></Tabs>
        <Input className="max-w-xs" placeholder="Belge no veya müşteri" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <OrderTotal rows={rows} label={type === "quote" ? "Teklif toplamı" : type === "order" ? "Sipariş toplamı" : type === "sale" ? "Satış toplamı" : "Seçili belgeler toplamı"} loading={list.isPending} error={list.isError} />
      <div className="rounded-lg border bg-card"><Table>
        <TableHeader><TableRow><TableHead>No</TableHead><TableHead>Tarih</TableHead><TableHead>Tür</TableHead><TableHead>Müşteri</TableHead><TableHead className="text-right">Tutar</TableHead><TableHead className="text-right">Kalan</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">{list.isLoading ? "Yükleniyor…" : "Belge yok."}</TableCell></TableRow>}
          {rows.map((s) => { const rem = Math.max(0, Number(s.total) - Number(s.paid) - Number(unlinkedPays.data?.[s.id] ?? 0)); return (
            <TableRow key={s.id} className="cursor-pointer">
              <TableCell><Link to="/satislar/$id" params={{ id: s.id }} className="font-mono font-medium text-primary hover:underline">#{s.doc_no}</Link></TableCell>
              <TableCell className="text-muted-foreground">{formatDate(s.created_at)}</TableCell>
              <TableCell><Badge variant={s.doc_type === "sale" ? "default" : "secondary"}>{DOC_LABELS[s.doc_type]}</Badge></TableCell>
              <TableCell>{s.customers?.full_name}</TableCell>
              <TableCell className="text-right">{formatTL(s.total)}</TableCell>
              <TableCell className={`text-right ${s.doc_type !== "quote" && rem > 0 ? "text-destructive" : "text-muted-foreground"}`}>{s.doc_type === "quote" ? "—" : formatTL(rem)}</TableCell>
            <TableCell><ArchiveButton kind="sale" id={s.id} archived={Boolean(s.archived_at)} /></TableCell></TableRow>); })}
        </TableBody></Table></div>
    </div>
  );
}
