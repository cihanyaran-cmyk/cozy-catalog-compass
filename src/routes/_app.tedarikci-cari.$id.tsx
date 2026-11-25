import { createFileRoute, Link } from "@tanstack/react-router";
import { PaymentEditButton } from "@/components/app/PaymentEditButton";
import { useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { PurchaseApproval } from "@/components/app/PurchaseApproval";
import { ArchiveButton } from "@/components/app/ArchiveButton";
import { SupplierOrderFilter } from "@/components/app/SupplierOrderFilter";
import { OrderTotal } from "@/components/app/OrderTotal";
import { purchaseMatches, readAllRows } from "@/lib/order-summary";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/app/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { PRODUCTION_LABELS } from "@/lib/production";
import { formatTL, formatDate } from "@/lib/format";
import { SupplierAdjustments } from "@/components/app/SupplierAdjustments";
import { SupplierOrderItems } from "@/components/app/SupplierOrderItems";

export const Route = createFileRoute("/_app/tedarikci-cari/$id")({
  head: () => ({ meta: [
    { title: "Tedarikçi Cari & Üretim — CA MAĞAZA TAKİP" },
    { name: "description", content: "Tedarikçi üretim siparişleri, mal kabul ve ödeme hareketleri." },
    { property: "og:title", content: "Tedarikçi Cari & Üretim — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Tedarikçi sipariş ve borç takibi." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: SupplierLedger,
});
function SupplierLedger() {
  const { id } = Route.useParams();
  const [filter, setFilter] = useState("pending");
  const qc = useQueryClient(); const { hasRole } = useAuth();
  const [busy, setBusy] = useState(false);
  async function changeApproval(production: string, required: boolean) { setBusy(true); const { error } = await supabase.rpc("set_supplier_order_approval", { _production: production, _required: required }); if (error) toast.error(error.message); else await qc.invalidateQueries(); setBusy(false); }
  const info = useQuery({ queryKey: ["supplier", id], queryFn: async () => {
    const { data, error } = await supabase.from("suppliers").select("*").eq("id", id).single(); if (error) throw error; return data;
  } });
  const purchases = useQuery({ queryKey: ["supplier-purchases", id], queryFn: async () => {
    return readAllRows((from, to) => supabase.from("purchase_orders").select("*,production_orders(id,state,sale_id,accepted_at,production_lines(id,procurement_quantity,specifications,sale_items(description,products(name)))),purchase_items(quantity,unit_cost,products(name))").eq("supplier_id", id).order("created_at", { ascending: false }).order("id").range(from, to));
  } });
  const payments = useQuery({ queryKey: ["supplier-payments", id], queryFn: async () => {
    const { data, error } = await supabase.from("supplier_payments").select("*").is("cancelled_at", null).eq("supplier_id", id).order("created_at", { ascending: false }); if (error) throw error; return data ?? [];
  } });
  const visible = (purchases.data ?? []).filter(p => purchaseMatches(p, filter));
  const pending = (purchases.data ?? []).filter(p => purchaseMatches(p, "pending") && purchaseMatches(p, "approved"));
  return <div className="space-y-6"><Link to="/tedarikciler" className="text-sm text-primary">← Tedarikçiler</Link><PageHeader title={info.data?.name ?? "Tedarikçi cari"} />
    {info.isError || purchases.isError || payments.isError ? <p role="alert" className="text-destructive">Cari bilgileri yüklenemedi.</p> : null}
    <div className="grid gap-4 border-y py-5 sm:grid-cols-2"><div><p className="text-sm text-muted-foreground">İşlenmiş cari borç</p><p className="font-display text-2xl font-semibold">{formatTL(info.data?.balance ?? 0)}</p></div><div><p className="text-sm text-muted-foreground">Onaylı, henüz teslim alınmamış siparişler</p><p className="font-display text-2xl font-semibold">{formatTL(pending.reduce((sum, p) => sum + Number(p.total), 0))}</p></div></div>
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-semibold">Sipariş & mal kabul</h2><SupplierOrderFilter value={filter} onChange={setFilter} archive /></div>
    <OrderTotal rows={visible} label="Seçili tedarikçi siparişleri toplamı" loading={purchases.isPending} error={purchases.isError} />
    <Table><TableHeader><TableRow><TableHead>No</TableHead><TableHead>Ürün</TableHead><TableHead>Termin</TableHead><TableHead>Durum</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>{visible.map((p) => <TableRow key={p.id}><TableCell>#{p.doc_no}{p.production_orders && <Link to="/satislar/$id" params={{ id: p.production_orders.sale_id }} className="block text-xs text-primary underline">Müşteri siparişi</Link>}</TableCell><TableCell className="min-w-48 max-w-sm"><SupplierOrderItems items={p.purchase_items} productionLines={p.production_orders?.production_lines ?? []} /></TableCell><TableCell>{p.expected_date ? formatDate(p.expected_date) : "—"}</TableCell><TableCell><Badge variant={p.status === "cancelled" ? "destructive" : "secondary"}>{p.production_orders ? (!p.production_orders.accepted_at && p.production_orders.state === "accepted" ? "Onay istenmeden üretimde" : PRODUCTION_LABELS[p.production_orders.state]) : p.status === "received" ? "Teslim alındı" : "Sipariş"}</Badge>{!p.production_orders && <PurchaseApproval purchase={p} />}{p.production_orders && !p.archived_at && (hasRole("accounting") || hasRole("warehouse") || hasRole("sales")) && (p.production_orders.state === "requested" || (p.production_orders.state === "accepted" && !p.production_orders.accepted_at)) && <label className="mt-2 flex items-center gap-2 text-xs"><Switch aria-label={`Onay alınsın ${p.doc_no}`} checked={p.production_orders.state === "requested"} disabled={busy} onCheckedChange={v => { if (p.production_orders) changeApproval(p.production_orders.id,v); }} />Onay {p.production_orders.state === "requested" ? "alınsın" : "alınmasın"}</label>}</TableCell><TableCell className="text-right">{formatTL(p.total)}<ArchiveButton kind="purchase" id={p.id} archived={Boolean(p.archived_at)} /></TableCell></TableRow>)}{!visible.length && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Sipariş yok.</TableCell></TableRow>}</TableBody></Table>
    <SupplierAdjustments supplierId={id} />
    <h2 className="font-display text-xl font-semibold">Ödemeler</h2><Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>{payments.data?.map((p) => <TableRow key={p.id}><TableCell>{formatDate(p.created_at)}</TableCell><TableCell>{p.note ?? "Tedarikçi ödemesi"}</TableCell><TableCell className="text-right">{formatTL(p.amount)}<PaymentEditButton kind="supplier" id={p.id} amount={Number(p.amount)} createdAt={p.created_at} /></TableCell></TableRow>)}{!payments.data?.length && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">Ödeme yok.</TableCell></TableRow>}</TableBody></Table>
  </div>;
}