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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
  const [newWh, setNewWh] = useState("");const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [adjWh, setAdjWh] = useState("");
  const [adjMode, setAdjMode] = useState("count");
  const [adjQty, setAdjQty] = useState("");
  const [adjNote, setAdjNote] = useState("");
  const [adjBusy, setAdjBusy] = useState(false);
  async function saveQuickAdj(e: React.FormEvent) { e.preventDefault(); if (!selectedProduct) return; var targetWh = adjWh || (wh !== "all" ? wh : ((whs.data ?? [])[0]?.id ?? "")); if (!targetWh) { toast.error("Depo seçin."); return; } var num = Number(String(adjQty).replace(",", ".")); if (Number.isNaN(num) || num < 0) { toast.error("Geçerli miktar girin."); return; } setAdjBusy(true); try { var mType = "in"; var mQty = num; if (adjMode === "count") { var curRow = (stock.data ?? []).find(function(x){ return x.product_id === selectedProduct.id && x.warehouse_id === targetWh; }); var curQty = Number(curRow?.quantity ?? 0); var diff = num - curQty; if (diff === 0) { toast.info("Mevcut stok zaten " + num); setAdjBusy(false); return; } mType = diff > 0 ? "in" : "out"; mQty = Math.abs(diff); } else { if (num <= 0) { toast.error("0 dan büyük miktar girin."); setAdjBusy(false); return; } mType = adjMode; } const { error } = await supabase.from("stock_movements").insert({ product_id: selectedProduct.id, warehouse_id: targetWh, movement_type: mType, quantity: mQty, note: adjNote.trim() || (adjMode === "count" ? "Sayım düzeltmesi (" + num + ")" : "Hızlı stok düzeltme") }); if (error) throw error; toast.success("Stok güncellendi"); setAdjQty(""); setAdjNote(""); await qc.invalidateQueries(); } catch (err: any) { toast.error(err?.message || "Kaydedilemedi"); } finally { setAdjBusy(false); } }
  
  const prodMoves = useQuery({ queryKey: ["product-stock-movements", selectedProduct?.id], enabled: Boolean(selectedProduct), queryFn: async function() { const { data, error } = await supabase.from("stock_movements").select("*").eq("product_id", selectedProduct.id).order("created_at", { ascending: false }).limit(500); if (error) throw error; return data ?? []; } });
  const [po,setPo]=useState({s:"",w:"",n:""});const [poItems,setPoItems]=useState([{p:"",q:"1",c:""}]);const supps=useQuery({queryKey:["supps"],queryFn:async function(){return(await supabase.from("suppliers").select("id,name").eq("active",true).order("name")).data||[];}});async function savePo(now: boolean){if(!po.s||!po.w){toast.error("Tedarikci ve depo secin.");return;}var valid=poItems.filter(function(x){return Boolean(x.p)&&Number(x.q)!==0;});if(!valid.length){toast.error("En az 1 urun secin.");return;}var tot=0;for(var k=0;k<valid.length;k++){var vk=valid[k]!;var q=Math.abs(Number(vk.q)||1),uc=Number(vk.c)||0;tot+=q*uc;if(uc!==0)await supabase.from("products").update({purchase_price:uc}).eq("id",vk.p);}const{data:o,error}=await supabase.from("purchase_orders").insert({supplier_id:po.s,warehouse_id:po.w,total:tot,notes:"Depo Stoku"+(po.n?": "+po.n:""),status:"ordered"}).select("id,doc_no").single();if(error||!o){toast.error(error?.message||"Hata");return;}const{error:ie}=await supabase.from("purchase_items").insert(valid.map(function(x){return{purchase_id:o.id,product_id:x.p,quantity:Math.abs(Number(x.q)||1),unit_cost:Number(String(x.c).replace(",","."))||0};}));if(ie){toast.error("Kalem hatasi: "+ie.message);return;}if(now){const r=await supabase.rpc("receive_purchase",{_id:o.id,_invoice:""});if(r.error){toast.error(r.error.message);return;}await supabase.from("purchase_orders").update({total:tot}).eq("id",o.id);const chk=await supabase.from("purchase_orders").select("total").eq("id",o.id).single();if(tot!==0&&Number(chk.data?.total||0)===0){await supabase.from("supplier_balance_adjustments").insert({supplier_id:po.s,direction:"increase",amount:tot,description:"Depo Satinalma #"+o.doc_no});}toast.success("Depoya alindi #"+o.doc_no+" ("+formatTL(tot)+")");}else{toast.success("Siparis acildi #"+o.doc_no+" ("+formatTL(tot)+")");}setPo({...po,n:""});setPoItems([{p:"",q:"1",c:""}]);await qc.invalidateQueries();}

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
      <div className="mb-4 rounded-lg border bg-card p-4 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div className="font-semibold">Depo Icin Siparis ve Satinalma (Coklu Urun)</div><div className="text-sm">Toplam: <b>{formatTL(poItems.reduce(function(a,x){return a+(Number(x.q)||0)*(Number(String(x.c).replace(",","."))||0);},0))}</b></div></div><div className="grid grid-cols-1 sm:grid-cols-3 gap-2"><Sel value={po.s} onChange={function(v){setPo({...po,s:v});}} items={(supps.data||[]).map(function(x){return{id:x.id,label:x.name};})} placeholder="Tedarikci" /><Sel value={po.w} onChange={function(v){setPo({...po,w:v});}} items={(whs.data||[]).map(function(x){return{id:x.id,label:x.name};})} placeholder="Depo" /><Input placeholder="Fis Notu (istege bagli)" value={po.n} onChange={function(e){setPo({...po,n:e.target.value});}} /></div><div className="space-y-2">{poItems.map(function(it,idx){return(<div key={idx} className="grid grid-cols-1 sm:grid-cols-[1fr_90px_120px_auto] gap-2 items-center"><Sel value={it.p} onChange={function(v){var pr=(products.data||[]).find(function(x){return x.id===v;});var next=poItems.slice();next[idx]={p:v,q:it.q,c:pr&&pr.purchase_price?String(pr.purchase_price):it.c};setPoItems(next);}} items={(products.data||[]).map(function(x){return{id:x.id,label:x.name};})} placeholder="Urun secin" /><Input type="number" min="1" placeholder="Adet" value={it.q} onChange={function(e){var next=poItems.slice();next[idx]={p:it.p,q:e.target.value,c:it.c};setPoItems(next);}} /><Input type="number" min="0" step="0.01" placeholder="Birim TL" value={it.c} onChange={function(e){var next=poItems.slice();next[idx]={p:it.p,q:it.q,c:e.target.value};setPoItems(next);}} /><Button type="button" variant="outline" size="sm" disabled={poItems.length===1} onClick={function(){setPoItems(poItems.filter(function(_,j){return j!==idx;}));}}>Sil</Button></div>);})}</div><div className="flex flex-wrap gap-2 justify-between"><Button type="button" variant="outline" size="sm" onClick={function(){setPoItems(poItems.concat([{p:"",q:"1",c:""}]));}}>+ Urun Satiri Ekle</Button><div className="flex gap-2"><Button type="button" variant="outline" size="sm" onClick={function(){savePo(false);}}>Siparis Olustur</Button><Button type="button" size="sm" onClick={function(){savePo(true);}}>Satinal ve Depoya Al</Button></div></div></div>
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
                <TableRow key={p.id} className="cursor-pointer hover:bg-muted/50" onDoubleClick={function(){ setSelectedProduct(p); setAdjWh(wh !== "all" ? wh : ((whs.data ?? [])[0]?.id ?? "")); setAdjMode("count"); setAdjQty(""); setAdjNote(""); }}><TableCell className="font-mono text-xs">{p.code}</TableCell><TableCell className="font-medium text-primary hover:underline">{p.name}</TableCell>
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
    
      <Dialog open={Boolean(selectedProduct)} onOpenChange={function(v){ if (!v) setSelectedProduct(null); }}><DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>{selectedProduct?.code ? selectedProduct.code + " · " : ""}{selectedProduct?.name} - Stok Hareketleri</DialogTitle></DialogHeader>{selectedProduct && (<div className="space-y-4"><div className="grid grid-cols-3 gap-3 rounded-lg border bg-muted/30 p-3 text-sm"><div><div className="text-xs text-muted-foreground">Toplam Giriş</div><div className="font-semibold text-primary">+{(prodMoves.data ?? []).filter(function(m){ return m.movement_type === "in"; }).reduce(function(a, m){ return a + Number(m.quantity || 0); }, 0)}</div></div><div><div className="text-xs text-muted-foreground">Toplam Çıkış</div><div className="font-semibold text-destructive">-{(prodMoves.data ?? []).filter(function(m){ return m.movement_type === "out"; }).reduce(function(a, m){ return a + Number(m.quantity || 0); }, 0)}</div></div><div><div className="text-xs text-muted-foreground">Mevcut Stok</div><div className="font-semibold">{qty(selectedProduct.id)}</div></div></div>{canMove && (<form onSubmit={saveQuickAdj} className="rounded-lg border bg-card p-3 space-y-2"><div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Hızlı Stok Düzeltme</div><div className="grid grid-cols-1 sm:grid-cols-4 gap-2"><select aria-label="Depo" className="h-9 rounded-md border bg-background px-2 text-sm" value={adjWh || (wh !== "all" ? wh : ((whs.data ?? [])[0]?.id ?? ""))} onChange={function(e){ setAdjWh(e.target.value); }}>{(whs.data ?? []).map(function(w){ return <option key={w.id} value={w.id}>{w.name}</option>; })}</select><select aria-label="İşlem" className="h-9 rounded-md border bg-background px-2 text-sm" value={adjMode} onChange={function(e){ setAdjMode(e.target.value); }}><option value="count">Sayım (Net Stok)</option><option value="in">Stok Girişi (+)</option><option value="out">Stok Çıkışı (-)</option></select><Input type="number" min="0" step="1" placeholder={adjMode === "count" ? "Yeni net stok" : "Miktar"} value={adjQty} onChange={function(e){ setAdjQty(e.target.value); }} /><Input placeholder="Açıklama (isteğe bağlı)" value={adjNote} onChange={function(e){ setAdjNote(e.target.value); }} /></div><div className="flex justify-end"><Button type="submit" size="sm" disabled={adjBusy}>{adjBusy ? "Kaydediliyor…" : "Stoğu Güncelle"}</Button></div></form>)}<div className="rounded-lg border"><Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Depo</TableHead><TableHead>İşlem</TableHead><TableHead className="text-right">Miktar</TableHead><TableHead>Açıklama / Belge</TableHead></TableRow></TableHeader><TableBody>{prodMoves.isPending && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Yükleniyor…</TableCell></TableRow>}{!prodMoves.isPending && !(prodMoves.data ?? []).length && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Bu ürün için hareket kaydı yok.</TableCell></TableRow>}{(prodMoves.data ?? []).map(function(m){ return (<TableRow key={m.id}><TableCell className="whitespace-nowrap text-xs">{formatDateTime(m.created_at)}</TableCell><TableCell>{(whs.data ?? []).find(function(w){ return w.id === m.warehouse_id; })?.name ?? "-"}</TableCell><TableCell>{MOVEMENT_LABELS[m.movement_type as keyof typeof MOVEMENT_LABELS] ?? m.movement_type}</TableCell><TableCell className={"text-right font-medium " + (m.movement_type === "out" ? "text-destructive" : "text-primary")}>{m.movement_type === "out" ? "-" : m.movement_type === "in" ? "+" : ""}{m.quantity}</TableCell><TableCell className="text-xs text-muted-foreground">{m.note || "-"}</TableCell></TableRow>); })}</TableBody></Table></div></div>)}</DialogContent></Dialog></div>
  );
}
