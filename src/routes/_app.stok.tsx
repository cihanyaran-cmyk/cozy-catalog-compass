import { WarehousePurchaseCard } from "@/components/app/WarehousePurchaseCard";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDateTime } from "@/lib/format";
import { MOVEMENT_LABELS } from "@/lib/stock";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/stok")({
  head: () => ({ meta: [
    { title: "Depo & Stok — CA MAĞAZA TAKİP" },
    { name: "description", content: "Depo bazında stok, giriş-çıkış ve transfer." },
    { property: "og:title", content: "Depo & Stok — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Depo bazında stok takibi." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Stock,
});

function Sel({ value, onChange, items, placeholder }: { value: string; onChange: (v: string) => void; items: { id: string; label: string }[]; placeholder: string }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger><SelectValue placeholder={placeholder} /></SelectTrigger>
    <SelectContent>{items.map((i) => <SelectItem key={i.id} value={i.id}>{i.label}</SelectItem>)}</SelectContent></Select>;
}

function Stock() {
  const { hasRole, roles } = useAuth();
  const canMove = hasRole("warehouse");
  const isAdmin = roles.includes("admin");
  const qc = useQueryClient();
  const [wh, setWh] = useState("all");
  const [mv, setMv] = useState({ product_id: "", warehouse_id: "", movement_type: "in", quantity: "1", note: "" });
  const [tr, setTr] = useState({ product_id: "", from: "", to: "", quantity: "1", note: "" });
  const [newWh, setNewWh] = useState("");const [po, setPo] = useState({ supplier_id: "", warehouse_id: "", product_id: "", quantity: "1", unit_cost: "", note: "" });const supps = useQuery({ queryKey: ["suppliers-po"], queryFn: async function() { return (await supabase.from("suppliers").select("id,name").eq("active", true).order("name")).data ?? []; } });async function addDepoPo(now: boolean) { if (!po.supplier_id || !po.warehouse_id || !po.product_id || !(Number(po.quantity) > 0)) { toast.error("Tedarikçi, depo, ürün ve adet seçin."); return; } const tot = Number(po.quantity) * (Number(po.unit_cost) || 0); const { data: ord, error } = await supabase.from("purchase_orders").insert({ supplier_id: po.supplier_id, warehouse_id: po.warehouse_id, total: tot, notes: "Depo Stoku" + (po.note ? ": " + po.note : ""), status: "ordered" }).select("id,doc_no").single(); if (error || !ord) { toast.error(error?.message || "Hata"); return; } await supabase.from("purchase_items").insert({ purchase_id: ord.id, product_id: po.product_id, quantity: Number(po.quantity), unit_cost: Number(po.unit_cost) || 0 }); if (now) { const r = await supabase.rpc("receive_purchase", { _id: ord.id, _invoice: "" }); if (r.error) { toast.error(r.error.message); return; } toast.success("Satınalma #" + ord.doc_no + " depoya alındı!"); } else toast.success("Sipariş #" + ord.doc_no + " oluşturuldu!"); setPo({ ...po, product_id: "", quantity: "1", unit_cost: "", note: "" }); await qc.invalidateQueries(); }

  const whs = useQuery({ queryKey: ["warehouses"], queryFn: async () => (await supabase.from("warehouses").select("*").order("created_at")).data ?? [] });
  const products = useQuery({ queryKey: ["products"], queryFn: async () => (await supabase.from("products").select("*").order("name")).data ?? [] });
  const stock = useQuery({ queryKey: ["stock"], queryFn: async () => (await supabase.from("stock").select("*")).data ?? [] });
  const moves = useQuery({ queryKey: ["movements"], queryFn: async () => (await supabase.from("stock_movements").select("*").order("created_at", { ascending: false }).limit(50)).data ?? [] });

  const refresh = () => ["stock", "movements"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const addMove = useMutation({
    mutationFn: async () => {
      const qty = Number(mv.quantity);
      if (!mv.product_id || !mv.warehouse_id || !qty) throw new Error("Ürün, depo ve miktar seçin.");
      const { error } = await supabase.from("stock_movements").insert({ ...mv, quantity: qty }); if (error) throw error;
    },
    onSuccess: () => { toast.success("Stok hareketi kaydedildi"); setMv({ ...mv, quantity: "1", note: "" }); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const transfer = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("transfer_stock", { _product: tr.product_id, _from: tr.from, _to: tr.to, _qty: Number(tr.quantity), _note: tr.note });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Transfer tamamlandı"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const addWh = useMutation({
    mutationFn: async () => { const { error } = await supabase.from("warehouses").insert({ name: newWh }); if (error) throw error; },
    onSuccess: () => { setNewWh(""); qc.invalidateQueries({ queryKey: ["warehouses"] }); toast.success("Depo eklendi"); },
    onError: (e: Error) => toast.error(e.message),
  });

  const physical = (products.data ?? []).filter((p) => !p.is_set);
  const qty = (pid: string) => (stock.data ?? []).filter((s) => s.product_id === pid && (wh === "all" || s.warehouse_id === wh)).reduce((a, s) => a + s.quantity, 0);
  const totalValue = physical.reduce((a, p) => a + qty(p.id) * Number(p.purchase_price), 0);
  const low = physical.filter((p) => qty(p.id) <= p.min_stock);
  const pItems = physical.map((p) => ({ id: p.id, label: `${p.code} — ${p.name}` }));
  const wItems = (whs.data ?? []).map((w) => ({ id: w.id, label: w.name }));
  const pName = (id: string) => products.data?.find((p) => p.id === id)?.name ?? "";
  const wName = (id: string) => whs.data?.find((w) => w.id === id)?.name ?? "";

  return (
    <div>
      <PageHeader title="Depo & Stok" description={`Stok değeri (alış): ${formatTL(totalValue)}`} />
      <div className="mb-4 rounded-lg border bg-card p-4 space-y-3"><div className="font-semibold">Depo İçin Sipariş & Satınalma (Müşteri Siparişi Olmadan)</div><div className="grid grid-cols-1 sm:grid-cols-6 gap-2"><Sel value={po.supplier_id} onChange={function(v){ setPo({ ...po, supplier_id: v }); }} items={(supps.data ?? []).map(function(s){ return { id: s.id, label: s.name }; })} placeholder="Tedarikçi" /><Sel value={po.warehouse_id} onChange={function(v){ setPo({ ...po, warehouse_id: v }); }} items={(whs.data ?? []).map(function(w){ return { id: w.id, label: w.name }; })} placeholder="Depo" /><Sel value={po.product_id} onChange={function(v){ const pr = (products.data ?? []).find(function(x){ return x.id === v; }); setPo({ ...po, product_id: v, unit_cost: pr?.cost_price ? String(pr.cost_price) : po.unit_cost }); }} items={(products.data ?? []).map(function(p){ return { id: p.id, label: p.name }; })} placeholder="Ürün" /><Input type="number" min="1" placeholder="Adet" value={po.quantity} onChange={function(e){ setPo({ ...po, quantity: e.target.value }); }} /><Input type="number" min="0" step="0.01" placeholder="Birim ₺" value={po.unit_cost} onChange={function(e){ setPo({ ...po, unit_cost: e.target.value }); }} /><Input placeholder="Not" value={po.note} onChange={function(e){ setPo({ ...po, note: e.target.value }); }} /></div><div className="flex gap-2 justify-end"><Button type="button" variant="outline" size="sm" onClick={function(){ addDepoPo(false); }}>Sipariş Oluştur</Button><Button type="button" size="sm" onClick={function(){ addDepoPo(true); }}>Satınal & Depoya Al</Button></div></div>
      {low.length > 0 && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-warning/50 bg-warning/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 text-warning" />
          <div><b>{low.length} ürün minimum stok seviyesinde veya altında:</b> {low.slice(0, 8).map((p) => p.name).join(", ")}{low.length > 8 ? "…" : ""}</div>
        </div>
      )}
      <Tabs defaultValue="stock">
        <TabsList><TabsTrigger value="stock">Stok durumu</TabsTrigger>{canMove && <TabsTrigger value="move">Giriş / Çıkış</TabsTrigger>}
          {canMove && <TabsTrigger value="transfer">Depolar arası transfer</TabsTrigger>}<TabsTrigger value="history">Hareketler</TabsTrigger></TabsList>

        <TabsContent value="stock" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-56"><Sel value={wh} onChange={setWh} placeholder="Depo" items={[{ id: "all", label: "Tüm depolar" }, ...wItems]} /></div>
            {isAdmin && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newWh.trim()) addWh.mutate(); }}>
              <Input placeholder="Yeni depo adı" value={newWh} onChange={(e) => setNewWh(e.target.value)} /><Button variant="outline" type="submit">Depo ekle</Button></form>}
          </div>
          <div className="rounded-lg border bg-card"><Table>
            <TableHeader><TableRow><TableHead>Kod</TableHead><TableHead>Ürün</TableHead><TableHead className="text-right">Min.</TableHead><TableHead className="text-right">Stok</TableHead><TableHead className="text-right">Değer</TableHead></TableRow></TableHeader>
            <TableBody>
              {physical.length === 0 && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">Önce Ürünler ekranından ürün ekleyin.</TableCell></TableRow>}
              {physical.map((p) => { const q = qty(p.id); return (
                <TableRow key={p.id}><TableCell className="font-mono text-xs">{p.code}</TableCell><TableCell>{p.name}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{p.min_stock}</TableCell>
                  <TableCell className={`text-right font-medium ${q <= p.min_stock ? "text-destructive" : ""}`}>{q}</TableCell>
                  <TableCell className="text-right">{formatTL(q * Number(p.purchase_price))}</TableCell></TableRow>); })}
            </TableBody></Table></div>
        </TabsContent>

        <TabsContent value="move">
          <form className="grid max-w-2xl gap-4 rounded-lg border bg-card p-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); addMove.mutate(); }}>
            <div className="space-y-2 sm:col-span-2"><Label>Ürün</Label><Sel value={mv.product_id} onChange={(v) => setMv({ ...mv, product_id: v })} items={pItems} placeholder="Ürün seçin" /></div>
            <div className="space-y-2"><Label>Depo</Label><Sel value={mv.warehouse_id} onChange={(v) => setMv({ ...mv, warehouse_id: v })} items={wItems} placeholder="Depo seçin" /></div>
            <div className="space-y-2"><Label>İşlem</Label><Sel value={mv.movement_type} onChange={(v) => setMv({ ...mv, movement_type: v })} placeholder="İşlem"
              items={[{ id: "in", label: "Stok girişi" }, { id: "out", label: "Stok çıkışı" }, { id: "adjust", label: "Sayım düzeltme (+/−)" }]} /></div>
            <div className="space-y-2"><Label>Miktar</Label><Input type="number" value={mv.quantity} onChange={(e) => setMv({ ...mv, quantity: e.target.value })} /></div>
            <div className="space-y-2"><Label>Açıklama</Label><Input value={mv.note} onChange={(e) => setMv({ ...mv, note: e.target.value })} /></div>
            <Button type="submit" className="sm:col-span-2" disabled={addMove.isPending}>Kaydet</Button>
          </form>
        </TabsContent>

        <TabsContent value="transfer">
          <form className="grid max-w-2xl gap-4 rounded-lg border bg-card p-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); transfer.mutate(); }}>
            <div className="space-y-2 sm:col-span-2"><Label>Ürün</Label><Sel value={tr.product_id} onChange={(v) => setTr({ ...tr, product_id: v })} items={pItems} placeholder="Ürün seçin" /></div>
            <div className="space-y-2"><Label>Kaynak depo</Label><Sel value={tr.from} onChange={(v) => setTr({ ...tr, from: v })} items={wItems} placeholder="Seçin" /></div>
            <div className="space-y-2"><Label>Hedef depo</Label><Sel value={tr.to} onChange={(v) => setTr({ ...tr, to: v })} items={wItems} placeholder="Seçin" /></div>
            <div className="space-y-2"><Label>Miktar</Label><Input type="number" min="1" value={tr.quantity} onChange={(e) => setTr({ ...tr, quantity: e.target.value })} /></div>
            <div className="space-y-2"><Label>Açıklama</Label><Input value={tr.note} onChange={(e) => setTr({ ...tr, note: e.target.value })} /></div>
            <Button type="submit" className="sm:col-span-2" disabled={transfer.isPending || !tr.product_id || !tr.from || !tr.to}>Transfer et</Button>
          </form>
        </TabsContent>

        <TabsContent value="history">
          <div className="rounded-lg border bg-card"><Table>
            <TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Ürün</TableHead><TableHead>Depo</TableHead><TableHead>İşlem</TableHead><TableHead className="text-right">Miktar</TableHead><TableHead>Açıklama</TableHead></TableRow></TableHeader>
            <TableBody>{moves.data?.map((m) => (
              <TableRow key={m.id}><TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(m.created_at)}</TableCell><TableCell>{pName(m.product_id)}</TableCell>
                <TableCell>{wName(m.warehouse_id)}</TableCell><TableCell>{MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}</TableCell>
                <TableCell className="text-right">{m.quantity}</TableCell><TableCell className="text-muted-foreground">{m.note}</TableCell></TableRow>))}
            </TableBody></Table></div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
