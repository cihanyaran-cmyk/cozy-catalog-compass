import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Plus, Download } from "lucide-react";import { Button } from "@/components/ui/button";import { Input } from "@/components/ui/input";import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";import { downloadCsv } from "@/lib/reports";import { OrderTotal } from "@/components/app/OrderTotal";import { Plus, Download } from "lucide-react";import { Button } from "@/components/ui/button";import { Input } from "@/components/ui/input";import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";import { downloadCsv } from "@/lib/reports";import { OrderTotal } from "@/components/app/OrderTotal";import { PageHeader } from "@/components/app/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatTL } from "@/lib/format";
import { STATUS_LABELS, TRACK_STATUSES, isLate, isOpenOrder, todayIstanbul } from "@/lib/orders";

export const Route = createFileRoute("/_app/siparisler")({
  head: () => ({ meta: [
    { title: "Sipariş & Teslimat — CA MAĞAZA TAKİP" },
    { name: "description", content: "Sipariş durumları, teslimat ve montaj takibi." },
    { property: "og:title", content: "Sipariş & Teslimat — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Sipariş ve teslimat takibi." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Orders,
});

function Orders() {
  const [filter, setFilter] = useState("open");const [q, setQ] = useState("");const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["orders"], queryFn: async () => (await supabase.from("sales")
    .select("id,doc_no,status,delivery_date,actual_delivery_date,assembly_required,assembly_done,total,assigned_to,customers(full_name,phone),profiles(full_name)")
    .is("archived_at", null).not("confirmed_at", "is", null).neq("status", "completed").order("delivery_date", { ascending: true, nullsFirst: false })).data ?? [] });
  const today = todayIstanbul();
  const rows = (list.data ?? []).filter((o) =>
    filter === "all" ? true : filter === "open" ? isOpenOrder(o.status) : filter === "late" ? isLate(o, today) : (o.status === filter) && (!q.trim() || String(o.doc_no).includes(q.trim().toLowerCase()) || (o.customers?.full_name ?? "").toLocaleLowerCase("tr").includes(q.trim().toLocaleLowerCase("tr"))));
  const lateCount = (list.data ?? []).filter((o) => isLate(o, today)).length;
  return (
    <div>
      <PageHeader title="Sipariş & Teslimat" description={`${rows.length} sipariş${lateCount ? ` · ${lateCount} geciken` : ""}`} actions={<><Button variant="outline" disabled={rows.length===0} onClick={()=>downloadCsv(`siparisler_${filter}.csv`,["No","Teslim Tarihi","Durum","Müşteri","Personel","Montaj","Tutar"],rows.map(o=>[o.doc_no,o.actual_delivery_date?formatDate(o.actual_delivery_date):o.delivery_date?formatDate(o.delivery_date):"",STATUS_LABELS[o.status]??o.status,o.customers?.full_name??"",o.profiles?.full_name??"",o.assembly_required?(o.assembly_done?"Yapıldı":"Bekliyor"):"",Number(o.total)]))}><Download />Excel</Button><Button asChild><Link to="/satislar/yeni"><Plus />Yeni Satış</Link></Button></>} />
      <div className="mb-4 flex flex-wrap items-center gap-3"><Tabs value={["open","late","in_production","ready","delivered","all"].includes(filter)?filter:"other"} onValueChange={v=>{if(v!=="other")setFilter(v)}}><TabsList><TabsTrigger value="open">Açık</TabsTrigger><TabsTrigger value="late">Gecikenler{lateCount?` (${lateCount})`:``}</TabsTrigger><TabsTrigger value="in_production">Üretimde</TabsTrigger><TabsTrigger value="ready">Hazır</TabsTrigger><TabsTrigger value="delivered">Teslim</TabsTrigger><TabsTrigger value="all">Tümü</TabsTrigger></TabsList></Tabs><div className="w-48">
        <Select value={filter} onValueChange={setFilter}><SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Açık siparişler</SelectItem><SelectItem value="late">Gecikenler</SelectItem>
            {TRACK_STATUSES.map((s) => <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>)}
            <SelectItem value="cancelled">İptal edilenler</SelectItem><SelectItem value="all">Tümü</SelectItem>
          </SelectContent></Select></div><Input className="max-w-xs" placeholder="Belge no veya müşteri" value={q} onChange={e=>setQ(e.target.value)} /></div><OrderTotal rows={rows} label="Seçili siparişler toplamı" loading={list.isLoading} /><Input className="max-w-xs" placeholder="Belge no veya müşteri" value={q} onChange={e=>setQ(e.target.value)} /></div><OrderTotal rows={rows} label="Seçili siparişler toplamı" loading={list.isLoading} />
      <div className="rounded-lg border bg-card"><Table>
        <TableHeader><TableRow><TableHead>No</TableHead><TableHead>Teslim Tarihi</TableHead><TableHead>Durum</TableHead><TableHead>Müşteri</TableHead>
          <TableHead className="hidden md:table-cell">Personel</TableHead><TableHead className="hidden md:table-cell">Montaj</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">{list.isLoading ? "Yükleniyor…" : "Sipariş yok."}</TableCell></TableRow>}
          {rows.map((o) => { const late = isLate(o, today); return (
            <TableRow key={o.id}>
              <TableCell><Link to="/satislar/$id" params={{ id: o.id }} className="font-mono font-medium text-primary hover:underline">#{o.doc_no}</Link></TableCell>
              <TableCell className={late ? "font-medium text-destructive" : ""}>{o.actual_delivery_date ? formatDate(o.actual_delivery_date) : o.delivery_date ? formatDate(o.delivery_date) : "—"}{late && " · Gecikti"}</TableCell><TableCell><Badge variant={o.status === "cancelled" ? "destructive" : o.status === "delivered" ? "default" : "secondary"}>{STATUS_LABELS[o.status] ?? o.status}</Badge></TableCell>undefinedundefined<TableCell><div>{o.customers?.full_name}</div><div className="text-xs text-muted-foreground">{o.customers?.phone}</div></TableCell><TableCell className="hidden md:table-cell">{o.profiles?.full_name ?? "—"}</TableCell>
              <TableCell className="hidden md:table-cell">{o.assembly_required ? (o.assembly_done ? "Yapıldı" : "Bekliyor") : "—"}</TableCell>
              <TableCell className="text-right">{formatTL(o.total)}</TableCell>
            </TableRow>); })}
        </TableBody></Table></div>
    </div>
  );
}
