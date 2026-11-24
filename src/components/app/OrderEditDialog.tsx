import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ProductPicker } from "@/components/app/ProductPicker";
import { formatTL } from "@/lib/format";

type Line = { id?: string; product_id: string; name: string; quantity: number; unit_price: number; discount_pct: number; vat_rate: number; description: string; locked: number };
type SaleHead = { id: string; delivery_date: string | null; due_date: string | null; notes: string | null; discount: number | string; shipping_fee: number | string; assembly_fee: number | string };
type SaleItem = { id: string; product_id: string; quantity: number; unit_price: number | string; discount_pct: number | string; vat_rate: number | string; description: string | null; delivered_qty: number; products: { name: string } | null };

export function OrderEditDialog({ sale, items }: { sale: SaleHead; items: SaleItem[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [head, setHead] = useState({ delivery_date: "", due_date: "", notes: "", discount: "0", shipping_fee: "0", assembly_fee: "0" });
  const [busy, setBusy] = useState(false);
  const products = useQuery({ queryKey: ["products"], enabled: open, queryFn: async () => (await supabase.from("products").select("*").eq("active", true).order("name")).data ?? [] });

  function start() {
    setLines(items.map((i) => ({ id: i.id, product_id: i.product_id, name: i.products?.name ?? "", quantity: i.quantity, unit_price: Number(i.unit_price), discount_pct: Number(i.discount_pct), vat_rate: Number(i.vat_rate), description: i.description ?? "", locked: i.delivered_qty })));
    setHead({ delivery_date: sale.delivery_date ?? "", due_date: sale.due_date ?? "", notes: sale.notes ?? "", discount: String(sale.discount ?? 0), shipping_fee: String(sale.shipping_fee ?? 0), assembly_fee: String(sale.assembly_fee ?? 0) });
  }
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const sub = lines.reduce((t, l) => t + l.quantity * l.unit_price * (1 - l.discount_pct / 100), 0);
  const total = Math.max(0, sub - Number(head.discount || 0) + Number(head.shipping_fee || 0) + Number(head.assembly_fee || 0));

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("revise_order", {
      _id: sale.id, _header: head,
      _items: lines.map(({ name: _n, locked: _l, ...l }) => l),
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Belge güncellendi; stok, tedarik ve cari düzeltildi");
    setOpen(false); qc.invalidateQueries();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) start(); }}>
      <DialogTrigger asChild><Button variant="outline"><Pencil />Düzenle</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>Belgeyi düzenle</DialogTitle></DialogHeader>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={l.id ?? i} className="space-y-2 rounded-md border p-3">
              <div className="flex items-center gap-2">
                <span className="flex-1 font-medium">{l.name}</span>
                <Button size="icon" variant="ghost" aria-label="Ürünü çıkar" disabled={l.locked > 0} onClick={() => setLines(lines.filter((_, k) => k !== i))}><Trash2 /></Button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div><Label className="text-xs">Adet</Label><Input type="number" min={Math.max(1, l.locked)} value={l.quantity} onChange={(e) => set(i, { quantity: Number(e.target.value) })} /></div>
                <div><Label className="text-xs">Birim fiyat</Label><Input type="number" min="0" value={l.unit_price} onChange={(e) => set(i, { unit_price: Number(e.target.value) })} /></div>
                <div><Label className="text-xs">İndirim %</Label><Input type="number" min="0" max="100" value={l.discount_pct} onChange={(e) => set(i, { discount_pct: Number(e.target.value) })} /></div>
              </div>
              <Input placeholder="Açıklama" value={l.description} onChange={(e) => set(i, { description: e.target.value })} />
            </div>
          ))}
          <ProductPicker products={products.data ?? []} onPick={(id) => { const p = products.data?.find((x) => x.id === id); if (p) setLines([...lines, { product_id: p.id, name: p.name, quantity: 1, unit_price: Number(p.sale_price ?? 0), discount_pct: 0, vat_rate: Number(p.vat_rate ?? 0), description: "", locked: 0 }]); }} />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div><Label>Teslim tarihi</Label><Input type="date" value={head.delivery_date} onChange={(e) => setHead({ ...head, delivery_date: e.target.value })} /></div>
          <div><Label>Vade</Label><Input type="date" value={head.due_date} onChange={(e) => setHead({ ...head, due_date: e.target.value })} /></div>
          <div><Label>Genel indirim</Label><Input type="number" min="0" value={head.discount} onChange={(e) => setHead({ ...head, discount: e.target.value })} /></div>
          <div><Label>Nakliye</Label><Input type="number" min="0" value={head.shipping_fee} onChange={(e) => setHead({ ...head, shipping_fee: e.target.value })} /></div>
          <div><Label>Montaj</Label><Input type="number" min="0" value={head.assembly_fee} onChange={(e) => setHead({ ...head, assembly_fee: e.target.value })} /></div>
        </div>
        <div><Label>Not</Label><Textarea value={head.notes} onChange={(e) => setHead({ ...head, notes: e.target.value })} /></div>
        <p className="text-sm text-muted-foreground">Teslim edilen ürünler silinemez; tedarikçiye sipariş verilmiş ürünlerde yalnızca fiyat ve açıklama değişir.</p>
        <DialogFooter className="items-center gap-3"><span className="font-semibold">Yeni toplam: {formatTL(total)}</span>
          <Button onClick={save} disabled={busy || lines.length === 0}>Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
