import { AccountSearch } from "@/components/app/AccountSearch";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2, PackageCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDate } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { PurchaseApproval } from "@/components/app/PurchaseApproval";
import { Switch } from "@/components/ui/switch";
import { ArchiveButton } from "@/components/app/ArchiveButton";
import { PRODUCTION_LABELS } from "@/lib/production";
import { ProductPicker } from "@/components/app/ProductPicker";
import { SupplierOrderItems } from "@/components/app/SupplierOrderItems";
import { OrderTotal } from "@/components/app/OrderTotal";
import { SupplierOrderFilter } from "@/components/app/SupplierOrderFilter";
import { purchaseMatches, readAllRows } from "@/lib/order-summary";

export const Route = createFileRoute("/_app/alislar")({
  head: () => ({ meta: [
    { title: "Satın Alma — CA MAĞAZA TAKİP" },
    { name: "description", content: "Alış siparişi, mal kabul, alış faturası ve tedarikçi ödemeleri." },
    { property: "og:title", content: "Satın Alma — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Alış siparişleri ve mal kabul." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Purchases,
});

const STATUS: Record<string, string> = { draft: "Taslak", ordered: "Sipariş verildi", received: "Teslim alındı", cancelled: "İptal" };
type Line = { product_id: string; quantity: string; unit_cost: string };

function Purchases() {
  const { hasRole } = useAuth();
  const canWrite = hasRole("accounting") || hasRole("warehouse");
  const canPay = hasRole("accounting");
  const qc = useQueryClient();
  const [filter, setFilter] = useState("all");
  const list = useQuery({ queryKey: ["purchases"], queryFn: () => readAllRows((from, to) => supabase.from("purchase_orders").select("*, suppliers(name), warehouses(name), production_orders(state,sale_id,production_lines(id,procurement_quantity,specifications,sale_items(description,products(name)))), purchase_items(id, quantity, unit_cost, products(name, code))").is("archived_at", null).order("created_at", { ascending: false }).order("id").range(from, to)) });
  const visible = (list.data ?? []).filter(p => purchaseMatches(p, filter));
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: async () => (await supabase.from("suppliers").select("*").order("name")).data ?? [] });
  const warehouses = useQuery({ queryKey: ["warehouses"], queryFn: async () => (await supabase.from("warehouses").select("id,name").order("name")).data ?? [] });
  const products = useQuery({ queryKey: ["products-lite"], queryFn: async () => (await supabase.from("products").select("id,name,code,purchase_price").eq("active", true).order("name")).data ?? [] });
  const accounts = useQuery({ queryKey: ["cash_accounts"], queryFn: async () => (await supabase.from("cash_accounts").select("id,name").eq("active", true).order("name")).data ?? [] });

  const [open, setOpen] = useState(false);
  const [head, setHead] = useState({ supplier_id: "", warehouse_id: "", expected_date: "", notes: "", supplier_approval_required: true });
  const [lines, setLines] = useState<Line[]>([{ product_id: "", quantity: "1", unit_cost: "" }]);
  const [pay, setPay] = useState({ supplier_id: "", account_id: "", amount: "", note: "" });

  async function create(status: "draft" | "ordered") {
    const valid = lines.filter((l) => l.product_id && Number(l.quantity) > 0);
    if (!head.supplier_id || !head.warehouse_id || valid.length === 0) { toast.error("Tedarikçi, depo ve en az bir ürün seçin."); return; }
    const { data, error } = await supabase.from("purchase_orders").insert({ supplier_id: head.supplier_id, warehouse_id: head.warehouse_id, expected_date: head.expected_date || null, notes: head.notes || null, supplier_approval_required: head.supplier_approval_required, status }).select("id").single();
    if (error || !data) { toast.error(error?.message ?? "Hata"); return; }
    const r = await supabase.from("purchase_items").insert(valid.map((l) => ({ purchase_id: data.id, product_id: l.product_id, quantity: Number(l.quantity), unit_cost: Number(l.unit_cost) || 0 })));
    if (r.error) { toast.error(r.error.message); return; }
    toast.success("Alış kaydedildi"); setOpen(false); setLines([{ product_id: "", quantity: "1", unit_cost: "" }]);
    qc.invalidateQueries({ queryKey: ["purchases"] });
  }
  async function receive(id: string) {
    const inv = window.prompt("Alış fatura numarası (boş bırakılabilir):", "");
    if (inv === null) return;
    const { error } = await supabase.rpc("receive_purchase", { _id: id, _invoice: inv });
    if (error) { toast.error(error.message); return; }
    toast.success("Mal kabul yapıldı; stok ve tedarikçi borcu güncellendi"); qc.invalidateQueries();
  }
  async function cancel(id: string) {
    if (!confirm("Alış iptal edilsin mi?")) return;
    const { error } = await supabase.from("purchase_orders").update({ status: "cancelled" }).eq("id", id);
    if (error) toast.error(error.message); else qc.invalidateQueries({ queryKey: ["purchases"] });
  }
  const [payDate, setPayDate] = useState(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }));
  async function paySupplier(e: React.FormEvent) {
    e.preventDefault();
    const a = Number(pay.amount);
    if (!pay.supplier_id || !pay.account_id || !(a > 0)) { toast.error("Tedarikçi, hesap ve tutar seçin."); return; }
    const { data: ins, error } = await supabase.from("supplier_payments").insert({ supplier_id: pay.supplier_id, account_id: pay.account_id, amount: a, note: pay.note || null }).select("id").single();
    if (!error && ins && payDate !== new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })) { const d = await supabase.rpc("set_payment_entry_date", { _kind: "supplier_payment", _id: ins.id, _date: payDate }); if (d.error) toast.error("Ödeme kaydedildi ama tarih değiştirilemedi: " + d.error.message); }
    if (error) { toast.error(error.message); return; }
    toast.success("Tedarikçi ödemesi kaydedildi"); setPay({ ...pay, amount: "", note: "" }); qc.invalidateQueries();
  }
  const setLine = (i: number, k: keyof Line, v: string) => setLines(lines.map((l, j) => {
    if (j !== i) return l;
    const n = { ...l, [k]: v };
    if (k === "product_id" && !l.unit_cost) n.unit_cost = String(products.data?.find((p) => p.id === v)?.purchase_price ?? "");
    return n;
  }));
  const draftTotal = lines.reduce((t, l) => t + Number(l.quantity || 0) * Number(l.unit_cost || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Satın Alma" description="Alış siparişi → mal kabul → tedarikçi borcu" actions={canWrite && <Button onClick={() => setOpen(true)}><Plus />Yeni Alış</Button>} />

      {canPay && <form onSubmit={paySupplier} className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-4">
        <h2 className="w-full font-semibold">Tedarikçiye ödeme</h2>
        <AccountSearch hideLabel className="w-56" title="Tedarikçi" placeholder="Tedarikçi" value={pay.supplier_id} onChange={(v) => setPay({ ...pay, supplier_id: v })} options={(suppliers.data ?? []).filter(s => s.active).map((s) => ({ key: s.id, label: `${s.name} (${formatTL(s.balance)})` }))} />
        <AccountSearch hideLabel className="w-48" title="Kasa / banka" placeholder="Kasa / banka" value={pay.account_id} onChange={(v) => setPay({ ...pay, account_id: v })} options={(accounts.data ?? []).map((a) => ({ key: a.id, label: a.name }))} />
        <Input className="w-40" type="date" title="Tarih" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
        <Input className="w-36" type="number" min="0" step="0.01" placeholder="Tutar ₺" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
        <Input className="w-48 flex-1" placeholder="Açıklama" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} />
        <Button type="submit">Öde</Button><Button asChild variant="outline"><Link to="/virman">Virman</Link></Button>
        {accounts.data?.length === 0 && <p className="w-full text-xs text-muted-foreground">Önce <Link to="/kasa" className="underline">Kasa & Finans</Link> sayfasından hesap ekleyin.</p>}
      </form>}

      <SupplierOrderFilter value={filter} onChange={setFilter} />
      <OrderTotal rows={visible} label="Seçili alış siparişleri toplamı" loading={list.isPending} error={list.isError} />
      <div className="rounded-lg border bg-card"><Table>
        <TableHeader><TableRow><TableHead>No</TableHead><TableHead>Tarih</TableHead><TableHead>Tedarikçi</TableHead><TableHead>Depo</TableHead><TableHead>Ürünler</TableHead><TableHead>Durum</TableHead><TableHead className="text-right">Tutar</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {visible.length === 0 && <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">{list.isPending ? "Yükleniyor…" : "Bu durumda alış siparişi yok."}</TableCell></TableRow>}
          {visible.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="font-medium">#{p.doc_no}{p.invoice_no && <div className="text-xs text-muted-foreground">Fatura: {p.invoice_no}</div>}</TableCell>
              <TableCell>{formatDate(p.created_at)}</TableCell><TableCell>{p.suppliers?.name}</TableCell><TableCell>{p.warehouses?.name}</TableCell>
              <TableCell className="min-w-48 max-w-sm text-xs"><SupplierOrderItems items={p.purchase_items} productionLines={p.production_orders?.production_lines ?? []} /></TableCell>
              <TableCell><Badge variant={p.status === "received" ? "secondary" : p.status === "cancelled" ? "destructive" : "outline"}>{p.production_orders ? PRODUCTION_LABELS[p.production_orders.state] : STATUS[p.status]}</Badge>{!p.production_orders && <PurchaseApproval purchase={p} />}{p.production_orders && <Link to="/satislar/$id" params={{ id: p.production_orders.sale_id }} className="mt-1 block text-xs text-primary underline">Müşteri siparişi</Link>}</TableCell>
              <TableCell className="text-right">{formatTL(p.total)}</TableCell>
              <TableCell className="whitespace-nowrap text-right">{canWrite && (p.status === "draft" || p.status === "ordered") && <>
                <Button size="sm" disabled={Boolean(p.production_orders ? p.production_orders.state !== "ready" : p.supplier_approval_required && !p.supplier_approved_at)} onClick={() => receive(p.id)}><PackageCheck />Mal kabul</Button>
                {!p.production_orders && <Button size="icon" variant="ghost" aria-label="İptal" onClick={() => cancel(p.id)}><Trash2 /></Button>}</>}<ArchiveButton kind="purchase" id={p.id} /></TableCell>
            </TableRow>))}
        </TableBody></Table></div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>Yeni alış siparişi</DialogTitle></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select value={head.supplier_id} onValueChange={(v) => setHead({ ...head, supplier_id: v })}><SelectTrigger><SelectValue placeholder="Tedarikçi *" /></SelectTrigger>
              <SelectContent>{suppliers.data?.filter(s => s.active).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select>
            <Select value={head.warehouse_id} onValueChange={(v) => setHead({ ...head, warehouse_id: v })}><SelectTrigger><SelectValue placeholder="Giriş deposu *" /></SelectTrigger>
              <SelectContent>{warehouses.data?.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent></Select>
            <Input type="date" aria-label="Beklenen tarih" value={head.expected_date} onChange={(e) => setHead({ ...head, expected_date: e.target.value })} />
          </div>
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="flex gap-2">
                <ProductPicker
                  className="flex-1"
                  placeholder="Ürün (ad veya kod)"
                  products={products.data ?? []}
                  selectedLabel={products.data?.find((p) => p.id === l.product_id)?.name ?? null}
                  onPick={(id) => setLine(i, "product_id", id)}
                  priceLabel={(p) => formatTL(p.purchase_price)}
                />
                <Input className="w-20" type="number" min="1" value={l.quantity} onChange={(e) => setLine(i, "quantity", e.target.value)} aria-label="Adet" />
                <Input className="w-32" type="number" min="0" step="0.01" placeholder="Birim alış ₺" value={l.unit_cost} onChange={(e) => setLine(i, "unit_cost", e.target.value)} />
                <Button size="icon" variant="ghost" aria-label="Satırı sil" onClick={() => setLines(lines.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>))}
            <Button variant="outline" size="sm" onClick={() => setLines([...lines, { product_id: "", quantity: "1", unit_cost: "" }])}><Plus />Satır ekle</Button>
          </div>
          <label className="flex items-center gap-2 text-sm"><Switch aria-label="Tedarikçi onayı alınsın" checked={head.supplier_approval_required} onCheckedChange={v => setHead({ ...head, supplier_approval_required: v })} />Tedarikçi onayı {head.supplier_approval_required ? "alınsın" : "alınmasın"}</label>
          <Input placeholder="Not" value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} />
          <div className="text-right font-semibold">Toplam: {formatTL(draftTotal)}</div>
          <DialogFooter><Button variant="outline" onClick={() => create("draft")}>Taslak kaydet</Button><Button onClick={() => create("ordered")}>Sipariş ver</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
