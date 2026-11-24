import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDate } from "@/lib/format";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/servis")({
  head: () => ({ meta: [
    { title: "İade & Servis — CA MAĞAZA TAKİP" },
    { name: "description", content: "İade, değişim, garanti ve servis kayıtları." },
    { property: "og:title", content: "İade & Servis — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "İade, değişim, garanti ve servis takibi." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Service,
});

const KIND: Record<string, string> = { service: "Servis", warranty: "Garanti", return: "İade", exchange: "Değişim" };
const STATUS: Record<string, string> = { open: "Açık", in_progress: "İşlemde", done: "Tamamlandı", cancelled: "İptal" };
const empty = { kind: "service", customer_id: "", product_id: "", warehouse_id: "", quantity: "1", refund_amount: "", warranty_until: "", description: "" };

function Service() {
  const { hasRole } = useAuth();
  const canWrite = hasRole("sales") || hasRole("warehouse");
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(empty);
  const list = useQuery({ queryKey: ["service"], queryFn: async () => (await supabase.from("service_records").select("*, customers(full_name, phone), products(name), sales(doc_no)").order("created_at", { ascending: false })).data ?? [] });
  const customers = useQuery({ queryKey: ["customers-lite"], queryFn: async () => (await supabase.from("customers").select("id, full_name").order("full_name")).data ?? [] });
  const products = useQuery({ queryKey: ["products-lite"], queryFn: async () => (await supabase.from("products").select("id,name,code,purchase_price").eq("active", true).order("name")).data ?? [] });
  const warehouses = useQuery({ queryKey: ["warehouses"], queryFn: async () => (await supabase.from("warehouses").select("id,name").order("name")).data ?? [] });
  const isReturn = f.kind === "return" || f.kind === "exchange";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.customer_id || !f.description) { toast.error("Müşteri ve açıklama gerekli."); return; }
    const { error } = await supabase.from("service_records").insert({
      kind: f.kind, customer_id: f.customer_id, product_id: f.product_id || null, warehouse_id: isReturn && f.warehouse_id ? f.warehouse_id : null,
      quantity: Number(f.quantity) || 1, refund_amount: isReturn ? Number(f.refund_amount) || 0 : 0, warranty_until: f.warranty_until || null, description: f.description,
    });
    if (error) { toast.error(error.message); return; }
    toast.success("Kayıt açıldı"); setOpen(false); setF(empty); qc.invalidateQueries({ queryKey: ["service"] });
  }
  async function setStatus(id: string, status: string) {
    const resolution = status === "done" ? window.prompt("Çözüm / yapılan işlem:", "") : null;
    const { error } = await supabase.from("service_records").update(resolution ? { status, resolution } : { status }).eq("id", id);
    if (error) toast.error(error.message); else qc.invalidateQueries({ queryKey: ["service"] });
  }
  async function processReturn(id: string) {
    if (!confirm("İade işlensin mi? Ürün depoya geri girer, iade tutarı müşteri carisinden düşülür.")) return;
    const { error } = await supabase.rpc("process_return", { _id: id });
    if (error) { toast.error(error.message); return; }
    toast.success("İade işlendi"); qc.invalidateQueries();
  }
  const set = (k: keyof typeof empty) => (v: string) => setF({ ...f, [k]: v });

  return (
    <div>
      <PageHeader title="İade & Servis" description="İade, değişim, garanti ve servis kayıtları" actions={canWrite && <Button onClick={() => setOpen(true)}><Plus />Yeni Kayıt</Button>} />
      <div className="rounded-lg border bg-card"><Table>
        <TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Tür</TableHead><TableHead>Müşteri</TableHead><TableHead>Ürün</TableHead><TableHead>Açıklama</TableHead><TableHead>Durum</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {list.data?.length === 0 && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">Henüz kayıt yok.</TableCell></TableRow>}
          {list.data?.map((r) => (
            <TableRow key={r.id}>
              <TableCell>{formatDate(r.created_at)}</TableCell>
              <TableCell><Badge variant="outline">{KIND[r.kind]}</Badge></TableCell>
              <TableCell><Link to="/cari/$id" params={{ id: r.customer_id }} className="hover:underline">{r.customers?.full_name}</Link></TableCell>
              <TableCell>{r.products?.name}{r.quantity > 1 && ` ×${r.quantity}`}{r.warranty_until && <div className="text-xs text-muted-foreground">Garanti: {formatDate(r.warranty_until)}</div>}</TableCell>
              <TableCell className="max-w-xs text-sm">{r.description}{r.resolution && <div className="text-xs text-muted-foreground">→ {r.resolution}</div>}{Number(r.refund_amount) > 0 && <div className="text-xs">İade tutarı: {formatTL(r.refund_amount)}</div>}</TableCell>
              <TableCell><Badge variant={r.status === "done" ? "secondary" : "outline"}>{STATUS[r.status]}</Badge></TableCell>
              <TableCell className="whitespace-nowrap text-right">{canWrite && r.status !== "done" && r.status !== "cancelled" && <>
                {(r.kind === "return" || r.kind === "exchange") && !r.processed_at && <Button size="sm" onClick={() => processReturn(r.id)}><Undo2 />İadeyi işle</Button>}
                {r.status === "open" && <Button size="sm" variant="outline" onClick={() => setStatus(r.id, "in_progress")}>İşleme al</Button>}
                {r.kind !== "return" && <Button size="sm" variant="outline" onClick={() => setStatus(r.id, "done")}>Tamamla</Button>}
              </>}</TableCell>
            </TableRow>))}
        </TableBody></Table></div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>Yeni iade / servis kaydı</DialogTitle></DialogHeader>
          <form id="svf" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2"><Label>Tür</Label><Select value={f.kind} onValueChange={set("kind")}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(KIND).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Müşteri *</Label><Select value={f.customer_id} onValueChange={set("customer_id")}><SelectTrigger><SelectValue placeholder="Seçin" /></SelectTrigger>
              <SelectContent>{customers.data?.map((c) => <SelectItem key={c.id} value={c.id}>{c.full_name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Ürün</Label><Select value={f.product_id} onValueChange={set("product_id")}><SelectTrigger><SelectValue placeholder="Seçin" /></SelectTrigger>
              <SelectContent>{products.data?.map((p) => <SelectItem key={p.id} value={p.id}>{p.code} — {p.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Adet</Label><Input type="number" min="1" value={f.quantity} onChange={(e) => set("quantity")(e.target.value)} /></div>
            {isReturn ? <>
              <div className="space-y-2"><Label>İade girecek depo</Label><Select value={f.warehouse_id} onValueChange={set("warehouse_id")}><SelectTrigger><SelectValue placeholder="Seçin" /></SelectTrigger>
                <SelectContent>{warehouses.data?.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><Label>İade tutarı ₺ (cariden düşülür)</Label><Input type="number" min="0" step="0.01" value={f.refund_amount} onChange={(e) => set("refund_amount")(e.target.value)} /></div>
            </> : <div className="space-y-2"><Label>Garanti bitiş tarihi</Label><Input type="date" value={f.warranty_until} onChange={(e) => set("warranty_until")(e.target.value)} /></div>}
            <div className="space-y-2 sm:col-span-2"><Label>Açıklama / şikayet *</Label><Textarea rows={3} value={f.description} onChange={(e) => set("description")(e.target.value)} /></div>
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button><Button type="submit" form="svf">Kaydet</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
