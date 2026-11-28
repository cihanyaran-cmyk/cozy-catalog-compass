import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STATUS_LABELS, TRACK_STATUSES, isLate, todayIstanbul } from "@/lib/orders";
import { formatDate, formatDateTime } from "@/lib/format";

type Sale = { id: string; status: string; delivery_date: string | null; actual_delivery_date: string | null; assigned_to: string | null; assembly_required: boolean; assembly_done: boolean; delivery_address: string | null };
type Item = { id: string; quantity: number; delivered_qty: number; shipped_qty: number; products: { name: string } | null };

export function OrderTracking({ sale, items }: { sale: Sale; items: Item[] }) {
  const qc = useQueryClient();
  const [qty, setQty] = useState<Record<string, string>>({});
  const staff = useQuery({ queryKey: ["staff"], queryFn: async () => (await supabase.from("profiles").select("*").order("full_name")).data ?? [] });
  const hist = useQuery({ queryKey: ["status-hist", sale.id], queryFn: async () => (await supabase.from("order_status_history").select("*").eq("sale_id", sale.id).order("created_at")).data ?? [] });
  const dels = useQuery({ queryKey: ["deliveries", sale.id], queryFn: async () => (await supabase.from("deliveries").select("*").eq("sale_id", sale.id).order("created_at")).data ?? [] });
  const supply = useQuery({ queryKey: ["supply-state", sale.id, items.map(i=>i.id).join(",")], queryFn: async () => (await supabase.from("production_lines").select("sale_item_id,production_id,production_orders(state)").in("sale_item_id", items.map((i) => i.id))).data ?? [], enabled: items.length > 0 });
  const [shipQty, setShipQty] = useState<Record<string, string>>({});
  const supplyOf = (id: string) => supply.data?.find((l) => l.sale_item_id === id);
  const hasSupply = Boolean(supply.data?.length);
  const readyToShip = (id: string) => { const l = supplyOf(id); return !l || !l.production_orders || ["ready", "received", "delivered"].includes(l.production_orders.state ?? ""); };
  const refresh = () => qc.invalidateQueries();
  const closed = sale.status === "cancelled" || sale.status === "delivered";
  const late = isLate(sale, todayIstanbul());
  const name = (id: string | null) => staff.data?.find((p) => p.id === id)?.full_name ?? "—";

  async function run(p: PromiseLike<{ error: { message: string } | null }>, ok: string) {
    const { error } = await p;
    if (error) { toast.error(error.message); return; }
    toast.success(ok); refresh();
  }
  const update = (patch: Partial<Sale>) => run(supabase.from("sales").update(patch).eq("id", sale.id), "Güncellendi");

  return (
    <div className="mt-6 space-y-5 rounded-lg border bg-card p-5 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">Sipariş & teslimat takibi</h2>
        <div className="flex gap-2"><Badge variant={sale.status === "cancelled" ? "destructive" : "secondary"}>{STATUS_LABELS[sale.status]}</Badge>{late && <Badge variant="destructive">Gecikti</Badge>}</div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2"><Label>Durum</Label>
          <Select value={TRACK_STATUSES.includes(sale.status as never) ? sale.status : ""} disabled={sale.status === "cancelled"}
            onValueChange={(v) => run(supabase.rpc("set_order_status", { _id: sale.id, _status: v }), "Durum güncellendi")}>
            <SelectTrigger><SelectValue placeholder={STATUS_LABELS[sale.status]} /></SelectTrigger>
            <SelectContent>{TRACK_STATUSES.map((s) => <SelectItem key={s} value={s}>{STATUS_LABELS[s]}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2"><Label>Teslimat personeli</Label>
          <Select value={sale.assigned_to ?? "none"} onValueChange={(v) => update({ assigned_to: v === "none" ? null : v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">Atanmadı</SelectItem>{staff.data?.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2"><Label>Tahmini teslim</Label>
          <Input type="date" defaultValue={sale.delivery_date ?? ""} onBlur={(e) => e.target.value !== (sale.delivery_date ?? "") && update({ delivery_date: e.target.value || null })} /></div>
        <div className="space-y-2 sm:col-span-2"><Label>Teslimat adresi</Label>
          <Input defaultValue={sale.delivery_address ?? ""} placeholder="Boşsa müşteri adresi" onBlur={(e) => e.target.value !== (sale.delivery_address ?? "") && update({ delivery_address: e.target.value || null })} /></div>
        <div className="space-y-2"><Label>Montaj</Label>
          <div className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2"><Checkbox checked={sale.assembly_required} onCheckedChange={(v) => update({ assembly_required: v === true })} />Montaj gerekli</label>
            {sale.assembly_required && <label className="flex items-center gap-2"><Checkbox checked={sale.assembly_done} onCheckedChange={(v) => update({ assembly_done: v === true })} />Montaj yapıldı</label>}
          </div></div>
      </div>
      {sale.actual_delivery_date && <p className="text-sm">Gerçek teslim tarihi: <b>{formatDate(sale.actual_delivery_date)}</b></p>}

      <div>
        <Label>Parça bazında teslimat</Label>
        <div className="mt-2 divide-y rounded-md border">
          {items.map((i) => { const effShipped = Math.max(i.shipped_qty, i.delivered_qty); const shipped = hasSupply ? effShipped : i.quantity; const rem = shipped - i.delivered_qty; const toShip = i.quantity - effShipped; return (
            <div key={i.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <span className="flex-1 font-medium">{i.products?.name}</span>
              {hasSupply && <span className="text-muted-foreground">{Math.max(i.shipped_qty, i.delivered_qty)} / {i.quantity} sevk</span>}
              <span className={i.delivered_qty === i.quantity ? "text-success" : "text-muted-foreground"}>{i.delivered_qty} / {i.quantity} teslim</span>
              {hasSupply && toShip > 0 && !closed && (readyToShip(i.id) ? <>
                <Input type="number" min="1" max={toShip} className="h-8 w-20" aria-label="Sevk adedi" value={shipQty[i.id] ?? String(toShip)} onChange={(e) => setShipQty({ ...shipQty, [i.id]: e.target.value })} />
                <Button size="sm" onClick={() => run(supabase.rpc("ship_sale_items", { _sale: sale.id, _items: [{ sale_item_id: i.id, quantity: Number(shipQty[i.id] ?? toShip) }] }), "Hazır ürün sevk edildi")}>Sevk et</Button></>
                : <span className="text-xs text-muted-foreground">Tedarikçide hazır değil</span>)}
              {rem > 0 && !closed && <>
                <Input type="number" min="1" max={rem} className="h-8 w-20" value={qty[i.id] ?? String(rem)} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} />
                <Button size="sm" variant="outline" onClick={() => run(supabase.from("deliveries").insert({ sale_id: sale.id, sale_item_id: i.id, quantity: Number(qty[i.id] ?? rem) }), "Teslimat kaydedildi")}>Teslim et</Button></>}
            </div>); })}
        </div>
      </div>

      <div className="grid gap-4 text-sm sm:grid-cols-2">
        <div><div className="mb-1 font-medium">Durum geçmişi</div>
          {hist.data?.map((h) => <div key={h.id} className="text-muted-foreground">{formatDateTime(h.created_at)} · {STATUS_LABELS[h.status] ?? h.status}</div>)}</div>
        <div><div className="mb-1 font-medium">Teslimatlar</div>
          {(dels.data ?? []).length === 0 && <div className="text-muted-foreground">Henüz teslimat yok.</div>}
          {dels.data?.map((d) => <div key={d.id} className="text-muted-foreground">{formatDateTime(d.created_at)} · {items.find((i) => i.id === d.sale_item_id)?.products?.name} × {d.quantity} · {name(d.delivered_by)}</div>)}</div>
      </div>

      {!closed && !items.some((i) => i.delivered_qty > 0) && (
        <Button variant="destructive" size="sm" onClick={() => { const r = window.prompt("İptal nedeni?"); if (r !== null) run(supabase.rpc("cancel_order", { _id: sale.id, _reason: r }), "Sipariş iptal edildi; stok ve cari geri alındı"); }}>Siparişi iptal et</Button>
      )}
    </div>
  );
}
