import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PackagePlus, Plus, Trash2, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { formatTL } from "@/lib/format";
import { AccountSearch } from "@/components/app/AccountSearch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

type LineItem = { product_id: string; quantity: string; unit_cost: string; };

export function WarehousePurchaseCard({ defaultSupplierId = "", defaultWarehouseId = "", asButton = false }: { defaultSupplierId?: string; defaultWarehouseId?: string; asButton?: boolean }) {
  const { session, hasRole } = useAuth();
  const canCreate = hasRole("warehouse") || hasRole("accounting");
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
  const [supplierId, setSupplierId] = useState(defaultSupplierId);
  const [warehouseId, setWarehouseId] = useState(defaultWarehouseId) ;
  const [orderDate, setOrderDate] = useState(today);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineItem[]>([{ product_id: "", quantity: "1", unit_cost: "" }]);

  const suppliers = useQuery({ queryKey: ["finance-suppliers"], enabled: open, queryFn: async () => (await supabase.from("suppliers").select("id,name,active").order("name")).data ?? [] });
  const warehouses = useQuery({ queryKey: ["warehouses"], enabled: open, queryFn: async () => (await supabase.from("warehouses").select("id,name").order("created_at")).data ?? [] });
  const products = useQuery({ queryKey: ["products"], enabled: open, queryFn: async () => (await supabase.from("products").select("id,name,code,purchase_price").order("name")).data ?? [] });

  useEffect(() => {
    if (open) {
      if (defaultSupplierId) setSupplierId(defaultSupplierId);
      if (defaultWarehouseId) setWarehouseId(defaultWarehouseId);
      else if (!warehouseId && (warehouses.data ?? []).length > 0) setWarehouseId(warehouses.data?.[0]?.id ?? "");
    }
  }, [open, warehouses.data]);

  if (!canCreate) return null;

  const total = lines.reduce((acc, l) => acc + (Number(l.quantity) || 0) * (Number(l.unit_cost) || 0), 0);
  function updateLine(idx: number, patch: Partial<LineItem>) {
    setLines(prev => prev.map((it, e) => {
      if (e !== idx) return it;
      const next = { ...it, ...patch };
      if (patch.product_id && !patch.unit_cost) {
        const p = (products.data ?? []).find(x => x.id === patch.product_id);
        if (p && Number(p.purchase_price) > 0) next.unit_cost = String(p.purchase_price);
      }
      return next;
    }));
  }

  async function submitOrder(receiveNow: boolean) {
    if (!supplierId) { toast.error("Tedarikçi seçin."); return; }
    if (!warehouseId) { toast.error("Depo seçin."); return; }
    const validLines = lines.filter(l => l.product_id && Number(l.quantity) > 0);
    if (!validLines.length) { toast.error("En az 1 ürün ve adet girin."); return; }
    setBusy(true);
    const isoDate = new Date((orderDate || today()) + "T12:00:00+03:00").toISOString();
    try {
      const noteText = "Depo Stoku" + (notes.trim() ? ": " + notes.trim() : "");
      const { data: po, error } = await supabase.from("purchase_orders").insert({
        supplier_id: supplierId,
        warehouse_id: warehouseId,
        total: total,
        notes: noteText,
        invoice_no: invoiceNo.trim() || null,
        status: "ordered",
        created_at: isoDate,
        created_by: session?.user?.id || null
      }).select("id,doc_no").single();
      if (error || !po) throw error || new Error("Sipariş oluşturulamadı.");

      const { error: itemsError } = await supabase.from("purchase_items").insert(
        validLines.map(l => ({
          purchase_id: po.id,
          product_id: l.product_id,
          quantity: Number(l.quantity),
          unit_cost: Number(l.unit_cost) || 0
        }))
      );
      if (itemsError) throw itemsError;

      if (receiveNow) {
        const { error: recErr } = await supabase.rpc("receive_purchase", { _id: po.id, _invoice: invoiceNo.trim() });
        if (recErr) throw recErr;
        toast.success("Satınalma #" + po.doc_no + " depoya alındı ve tedarikçi carisine işlendi.");
      } else {
        toast.success("Depo siparişi #" + po.doc_no + " oluŞduruldu (Mal Kabul bekliyor).");
      }

      setOpen(false);
      setLines([{ product_id: "", quantity: "1", unit_cost: "" }]);
      setNotes("");
      setInvoiceNo("");
      await qc.invalidateQueries();
    } catch (err) {
      toast.error((err as any)?.message || "İşlem kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    {asButton ? (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><PackagePlus />Depo Siparişi / Satınalma</Button>
    ) : (
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p4 shadow-sm">
        <div>
          <h3 className="font-display text-base font-semibold flex items-center gap-2"><PackagePlus className="h-5 w-5 text-primary" />Depo İçnin Sipariş & Satınalma</h3>
          <p className="text-sm text-muted-foreground">Müşteri siparişi olmadan doğrudan depo stoku için tedarikçiye sipariş açın veya depoya alın.</p>
        </div>
        <Button onClick={() => setOpen(true)}><PackagePlus />Depo Siparişi / Satınalma Oluştur</Button>
      </div>
    )}

    <Dialog open={open} onOpenChange={v => { if (!busy) setOpen(v); }}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Depo İçnin Sipariş / Satınalma Oluştur</DialogTitle>
          <DialogDescription>Müşteri siparişi olmadan depo stoku için tedarikçiye sipariş açın veya dopırudan depoya alın.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1"><AccountSearch title="Tedarikçi" disabled={Boolean(defaultSupplierId)} options={(suppliers.data ?? []).map(s => ({ key: s.id, label: s.active ? s.name : s.name + " (Pasif)" }))} value={supplierId} onChange={setSupplierId} placeholder="Tedarikçi ara..." /></div>
            <div className="space-y-1"><Label>Hedef Depo</Label><Select value={warehouseId} onValueChange={setWarehouseId}><SelectTrigger><SelectValue placeholder="Depo seçin..." /></SelectTrigger><SelectContent>{(warehouses.data ?? []).map(w => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1"><Label>Tarih</Label><Input type="date" value={orderDate} onChange={e => setOrderDate(e.target.value)} /></div>
            <div className="space-y-1"><Label>Fatura / Irsaliye No (Iste�'e bağlı)</Label><Input value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} placeholder="Ör. FTR2026..." /></div>
            <div className="space-y-1"><Label>Sipariş Notu</Label><Input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Ör. Seçon stok takviye..." /></div>
          </div>

          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Ürün Kalemleri</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setLines(p => [...p, { product_id: "", quantity: "1", unit_cost: "" }])}><Plus />Satır Ekle</Button>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-[1fr_90px_120px_auto] gap-2 items-end border-b pb-2 last:border-b-0 last:pb-0">
                <div className="space-y-1"><AccountSearch title="Ürün" options={(products.data ?? []).map(p => ({ key: p.id, label: p.code ? p.code + " — " + p.name : p.name }))} value={l.product_id} onChange={v => updateLine(idx, { product_id: v })} placeholder="Ürün ara..." /></div>
                <div className="space-y-1"><Label className="text-xs">Adet</Label><Input type="number" min="1" step="1" value={l.quantity} onChange={e => updateLine(idx, { quantity: e.target.value })} /></div>
                <div className="space-y-1"><Label className="text-xs">Birim Maliyet (₺)</Label><Input type="number" min="0" step="0.01" value={l.unit_cost} onChange={e => updateLine(idx, { unit_cost: e.target.value })} placeholder="0,00" /></div>
                <Button type="button" variant="ghost" size="icon" disabled={lines.length === 1} onClick={() => setLines(p => p.filter((_, j) => j !== idx))}><Trash2 className="h-4 w-4 text-destructive" /></Button>
              </div>
            ))} 
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <div className="text-sm text-muted-foreground">Toplam Tutar: <strong className="text-base text-foreground">{formatTL(total)}</strong></div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => submitOrder(false)}>Sipariş Oluştur (Mal Kabul Bekliyor)</Button>
              <Button type="button" disabled={busy} onClick={() => submitOrder(true)}><CheckCircle2 />Satınal & Hemen Depoya Al</Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
