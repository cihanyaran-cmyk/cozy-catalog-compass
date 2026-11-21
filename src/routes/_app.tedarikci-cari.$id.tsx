import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/app/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { PRODUCTION_LABELS } from "@/lib/production";
import { formatTL, formatDate } from "@/lib/format";
import { SupplierAdjustments } from "@/components/app/SupplierAdjustments";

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
  const info = useQuery({ queryKey: ["supplier", id], queryFn: async () => {
    const { data, error } = await supabase.from("suppliers").select("*").eq("id", id).single(); if (error) throw error; return data;
  } });
  const purchases = useQuery({ queryKey: ["supplier-purchases", id], queryFn: async () => {
    const { data, error } = await supabase.from("purchase_orders").select("*,production_orders(state,sale_id),purchase_items(quantity,unit_cost,products(name))").eq("supplier_id", id).order("created_at", { ascending: false }); if (error) throw error; return data ?? [];
  } });
  const payments = useQuery({ queryKey: ["supplier-payments", id], queryFn: async () => {
    const { data, error } = await supabase.from("supplier_payments").select("*").eq("supplier_id", id).order("created_at", { ascending: false }); if (error) throw error; return data ?? [];
  } });
  const pending = (purchases.data ?? []).filter((p) => ["accepted", "ready"].includes(p.production_orders?.state ?? ""));
  return <div className="space-y-6"><Link to="/tedarikciler" className="text-sm text-primary">← Tedarikçiler</Link><PageHeader title={info.data?.name ?? "Tedarikçi cari"} />
    {info.isError || purchases.isError || payments.isError ? <p role="alert" className="text-destructive">Cari bilgileri yüklenemedi.</p> : null}
    <div className="grid gap-4 border-y py-5 sm:grid-cols-2"><div><p className="text-sm text-muted-foreground">İşlenmiş cari borç</p><p className="font-display text-2xl font-semibold">{formatTL(info.data?.balance ?? 0)}</p></div><div><p className="text-sm text-muted-foreground">Onaylı, henüz teslim alınmamış siparişler</p><p className="font-display text-2xl font-semibold">{formatTL(pending.reduce((sum, p) => sum + Number(p.total), 0))}</p></div></div>
    <h2 className="font-display text-xl font-semibold">Sipariş & mal kabul</h2><Table><TableHeader><TableRow><TableHead>No</TableHead><TableHead>Ürün</TableHead><TableHead>Termin</TableHead><TableHead>Durum</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>{purchases.data?.map((p) => <TableRow key={p.id}><TableCell>#{p.doc_no}{p.production_orders && <Link to="/satislar/$id" params={{ id: p.production_orders.sale_id }} className="block text-xs text-primary underline">Müşteri siparişi</Link>}</TableCell><TableCell>{p.purchase_items.map((i) => `${i.products?.name} × ${i.quantity}`).join(", ")}</TableCell><TableCell>{p.expected_date ? formatDate(p.expected_date) : "—"}</TableCell><TableCell><Badge variant={p.status === "cancelled" ? "destructive" : "secondary"}>{p.production_orders ? PRODUCTION_LABELS[p.production_orders.state] : p.status === "received" ? "Teslim alındı" : "Sipariş"}</Badge></TableCell><TableCell className="text-right">{formatTL(p.total)}</TableCell></TableRow>)}{!purchases.data?.length && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Sipariş yok.</TableCell></TableRow>}</TableBody></Table>
    <SupplierAdjustments supplierId={id} />
    <h2 className="font-display text-xl font-semibold">Ödemeler</h2><Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>{payments.data?.map((p) => <TableRow key={p.id}><TableCell>{formatDate(p.created_at)}</TableCell><TableCell>{p.note ?? "Tedarikçi ödemesi"}</TableCell><TableCell className="text-right">{formatTL(p.amount)}</TableCell></TableRow>)}{!payments.data?.length && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">Ödeme yok.</TableCell></TableRow>}</TableBody></Table>
  </div>;
}