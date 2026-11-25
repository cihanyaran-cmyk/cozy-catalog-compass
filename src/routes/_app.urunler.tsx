import { ProductImage } from "@/components/app/ProductImage";
import { csvCell } from "@/lib/reports";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Download, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL } from "@/lib/format";
import { productStats, emptyStats } from "@/lib/product-stats";
import { readAllRows } from "@/lib/order-summary";
import { profitOf } from "@/lib/stock";
import { useAuth } from "@/lib/auth";

type Product = Tables<"products">;

export const Route = createFileRoute("/_app/urunler")({
  head: () => ({ meta: [
    { title: "Ürünler — CA MAĞAZA TAKİP" },
    { name: "description", content: "Ürün kartları, takımlar, fiyat ve kâr." },
    { property: "og:title", content: "Ürünler — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Ürün kartları ve takımlar." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Products,
});

const empty = { code: "", barcode: "", name: "", brand: "", model: "", category_id: "", supplier_id: "", color: "", fabric: "", dimensions: "",
  purchase_price: "0", sale_price: "0", vat_rate: "0", min_stock: "0", image_url: "", is_set: false, notes: "" };

function Products() {
  const { hasRole } = useAuth();
  const canWrite = hasRole("warehouse");
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(empty);
  const [items, setItems] = useState<{ component_id: string; quantity: number }[]>([]);
  const [pick, setPick] = useState("");
  const [uploading, setUploading] = useState(false);
  const [markup, setMarkup] = useState(() => typeof window === "undefined" ? "65" : localStorage.getItem("ca-markup-pct") ?? "65");
  const [showBuy, setShowBuy] = useState(() => typeof window === "undefined" ? true : localStorage.getItem("ca-col-buy") !== "0");
  const [showProfit, setShowProfit] = useState(() => typeof window === "undefined" ? true : localStorage.getItem("ca-col-profit") !== "0");
  const [showStats, setShowStats] = useState(() => typeof window === "undefined" ? true : localStorage.getItem("ca-col-stats") !== "0");
  const toggleStats = () => setShowStats((v) => { localStorage.setItem("ca-col-stats", v ? "0" : "1"); return !v; });
  const toggleBuy = () => setShowBuy((v) => { localStorage.setItem("ca-col-buy", v ? "0" : "1"); return !v; });
  const toggleProfit = () => setShowProfit((v) => { localStorage.setItem("ca-col-profit", v ? "0" : "1"); return !v; });
  function nextCode() {
    let best = 0, prefix = "U";
    for (const p of list.data ?? []) { const m = /^(\D*)(\d+)$/.exec(p.code.trim()); if (m && Number(m[2]) > best) { best = Number(m[2]); prefix = m[1] ?? ""; } }
    return `${prefix}${String(best + 1).padStart(4, "0")}`;
  }
  const withMarkup = (buy: string, pct: string) => pct === "" || buy === "" ? null : String(Math.round(Number(buy) * (1 + Number(pct) / 100)));
  async function upload(file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) { toast.error("JPG, PNG veya WebP seçin (en fazla 5 MB)."); return; }
    setUploading(true);
    try {
      const { data: auth } = await supabase.auth.getUser(); if (!auth.user) throw new Error("Oturum açın");
      const ext = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
      const path = `${auth.user.id}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("product-images").upload(path, file, { contentType: file.type }); if (error) throw error;
      setForm(previous => ({ ...previous, image_url: `storage:${path}` }));
    } catch (e) { toast.error(e instanceof Error ? e.message : "Fotoğraf yüklenemedi"); } finally { setUploading(false); }
  }

  const cats = useQuery({ queryKey: ["categories"], queryFn: async () => (await supabase.from("categories").select("*").order("name")).data ?? [] });
  const sups = useQuery({ queryKey: ["suppliers"], queryFn: async () => (await supabase.from("suppliers").select("*").order("name")).data ?? [] });
  const list = useQuery({ queryKey: ["products"], queryFn: async () => (await supabase.from("products").select("*").order("name")).data ?? [] });
  const stats = useQuery({ queryKey: ["product-doc-stats"], queryFn: async () => {
    const [sl, bl] = await Promise.all([
      readAllRows((a, b) => supabase.from("sale_items").select("product_id,quantity,line_total,sales(doc_type,status,archived_at)").range(a, b)),
      readAllRows((a, b) => supabase.from("purchase_items").select("product_id,quantity,unit_cost,purchase_orders(status,archived_at)").range(a, b)),
    ]);
    return productStats(sl as never, bl as never);
  } });
  const stock = useQuery({ queryKey: ["stock"], queryFn: async () => (await supabase.from("stock").select("*")).data ?? [] });

  const total = (pid: string) => (stock.data ?? []).filter((s) => s.product_id === pid).reduce((a, s) => a + s.quantity, 0);

  const save = useMutation({
    mutationFn: async () => {
      const payload = { ...form, barcode: form.barcode || null, category_id: form.category_id || null, supplier_id: form.supplier_id || null,
        purchase_price: Number(form.purchase_price), sale_price: Number(form.sale_price), vat_rate: Number(form.vat_rate), min_stock: Number(form.min_stock) };
      let id = editing?.id;
      if (editing) { const r = await supabase.from("products").update(payload).eq("id", editing.id); if (r.error) throw r.error; }
      else { const r = await supabase.from("products").insert(payload).select("id").single(); if (r.error) throw r.error; id = r.data.id; }
      if (!id) throw new Error("Ürün kaydedilemedi");
      const d = await supabase.from("product_set_items").delete().eq("set_id", id); if (d.error) throw d.error;
      if (form.is_set && items.length) {
        const r = await supabase.from("product_set_items").insert(items.map((i) => ({ ...i, set_id: id }))); if (r.error) throw r.error;
      }
    },
    onSuccess: () => { toast.success("Ürün kaydedildi"); setOpen(false); qc.invalidateQueries({ queryKey: ["products"] }); },
    onError: (e: Error) => toast.error(e.message.includes("duplicate") ? "Bu ürün kodu veya barkod zaten kayıtlı." : e.message),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("products").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { toast.success("Ürün silindi"); qc.invalidateQueries({ queryKey: ["products"] }); },
    onError: () => toast.error("Ürün bir takımda kullanıldığı için silinemedi. Pasife alabilirsiniz."),
  });

  async function openEdit(p: Product | null) {
    setEditing(p);
    if (!p) { setForm({ ...empty, code: nextCode() }); setItems([]); }
    else {
      setForm({ code: p.code, barcode: p.barcode ?? "", name: p.name, brand: p.brand ?? "", model: p.model ?? "", category_id: p.category_id ?? "", supplier_id: p.supplier_id ?? "",
        color: p.color ?? "", fabric: p.fabric ?? "", dimensions: p.dimensions ?? "", purchase_price: String(p.purchase_price), sale_price: String(p.sale_price),
        vat_rate: String(p.vat_rate), min_stock: String(p.min_stock), image_url: p.image_url ?? "", is_set: p.is_set, notes: p.notes ?? "" });
      const { data } = await supabase.from("product_set_items").select("component_id,quantity").eq("set_id", p.id);
      setItems(data ?? []);
    }
    setOpen(true);
  }

  const term = q.trim().toLocaleLowerCase("tr");
  const rows = (list.data ?? []).filter((p) => (cat === "all" || p.category_id === cat) &&
    (!term || [p.name, p.code, p.barcode, p.brand].some((v) => (v ?? "").toLocaleLowerCase("tr").includes(term))));
  const name = (id: string) => list.data?.find((p) => p.id === id)?.name ?? "";
  const f = (k: keyof typeof empty) => ({ value: form[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });

  function exportCsv() {
    const head = ["Kod", "Barkod", "Ürün", "Marka", "Alış", "Satış", "KDV", "Stok"];
    const lines = rows.map((p) => [p.code, p.barcode, p.name, p.brand, p.purchase_price, p.sale_price, p.vat_rate, total(p.id)].map(csvCell).join(";"));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF" + [head.join(";"), ...lines].join("\n")], { type: "text/csv" })); a.download = "urunler.csv"; a.click();
  }

  return (
    <div>
      <PageHeader title="Ürünler" description={`${rows.length} ürün`} actions={<>
        <Button variant="outline" onClick={exportCsv}><Download />Excel</Button>
        {canWrite && <Button onClick={() => openEdit(null)}><Plus />Yeni Ürün</Button>}
      </>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Input className="max-w-xs" placeholder="Ad, kod, barkod, marka…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={cat} onValueChange={setCat}><SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Tüm kategoriler</SelectItem>{cats.data?.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={showBuy} onCheckedChange={toggleBuy} />Alış fiyatı</label>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={showProfit} onCheckedChange={toggleProfit} />Kârlılık</label>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={showStats} onCheckedChange={toggleStats} />Teklif / Sipariş / Satış / Alım</label>
      </div>
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader><TableRow><TableHead>Kod</TableHead><TableHead>Ürün</TableHead><TableHead className="hidden md:table-cell">Varyant</TableHead>
            {showBuy && <TableHead className="text-right">Alış</TableHead>}<TableHead className="text-right">Satış</TableHead>{showProfit && <TableHead className="hidden lg:table-cell text-right">Kâr</TableHead>}<TableHead className="text-right">Stok</TableHead>
            {showStats && <><TableHead className="text-right">Teklif</TableHead><TableHead className="text-right">Sipariş</TableHead><TableHead className="text-right">Satış adet</TableHead><TableHead className="text-right">Alım</TableHead></>}<TableHead /></TableRow></TableHeader>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">{list.isLoading ? "Yükleniyor…" : "Ürün bulunamadı."}</TableCell></TableRow>}
            {rows.map((p) => { const t = total(p.id); const pr = profitOf(p.purchase_price, p.sale_price, p.vat_rate); return (
              <TableRow key={p.id}>
                <TableCell className="font-mono text-xs">{p.code}</TableCell>
                <TableCell><div className="flex items-center gap-2 font-medium">{p.image_url && <ProductImage value={p.image_url} alt={p.name} className="h-8 w-8 rounded object-cover" />}{p.name}{p.is_set && <Badge variant="secondary">Takım</Badge>}</div>
                  <div className="text-xs text-muted-foreground">{[p.brand, p.model].filter(Boolean).join(" ")}</div></TableCell>
                <TableCell className="hidden md:table-cell text-sm text-muted-foreground">{[p.color, p.fabric, p.dimensions].filter(Boolean).join(" · ")}</TableCell>
                {showBuy && <TableCell className="text-right">{formatTL(p.purchase_price)}</TableCell>}
                <TableCell className="text-right">{formatTL(p.sale_price)}</TableCell>
                {showProfit && <TableCell className="hidden lg:table-cell text-right">{formatTL(pr.amount)} <span className="text-xs text-muted-foreground">%{pr.margin.toFixed(0)}</span></TableCell>}
                <TableCell className={`text-right font-medium ${!p.is_set && t <= p.min_stock ? "text-destructive" : ""}`}>{p.is_set ? "—" : t}</TableCell>
                {showStats && (() => { const st = stats.data?.get(p.id) ?? emptyStats(); return [st.quote, st.order, st.sale, st.purchase].map((x, i) =>
                  <TableCell key={i} className="whitespace-nowrap text-right"><div className="font-medium">{x.qty}</div><div className="text-xs text-muted-foreground">{formatTL(x.amount)}</div></TableCell>); })()}
                <TableCell className="whitespace-nowrap text-right">{canWrite && <>
                  <Button size="icon" variant="ghost" aria-label="Düzenle" onClick={() => openEdit(p)}><Pencil /></Button>
                  <Button size="icon" variant="ghost" aria-label="Sil" onClick={() => { if (confirm(`${p.name} silinsin mi?`)) remove.mutate(p.id); }}><Trash2 /></Button></>}
                </TableCell>
              </TableRow>); })}
            {showStats && rows.length > 0 && (() => { const sum = emptyStats(); for (const p of rows) { const st = stats.data?.get(p.id); if (!st) continue;
              for (const k of ["quote", "order", "sale", "purchase"] as const) { sum[k].qty += st[k].qty; sum[k].amount += st[k].amount; } }
              const sold = sum.order.amount + sum.sale.amount;
              return <TableRow className="bg-muted/50 font-semibold">
                <TableCell colSpan={3 + (showBuy ? 1 : 0) + 1 + (showProfit ? 1 : 0) + 1} className="text-right">Toplam (alım {formatTL(sum.purchase.amount)} · satış {formatTL(sold)})</TableCell>
                {[sum.quote, sum.order, sum.sale, sum.purchase].map((x, i) => <TableCell key={i} className="whitespace-nowrap text-right"><div>{x.qty}</div><div className="text-xs">{formatTL(x.amount)}</div></TableCell>)}
                <TableCell /></TableRow>; })()}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader><DialogTitle>{editing ? "Ürünü düzenle" : "Yeni ürün"}</DialogTitle></DialogHeader>
          <form id="pf" className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div className="space-y-2"><Label>Ürün kodu *</Label><Input required {...f("code")} /></div>
            <div className="space-y-2"><Label>Barkod</Label><Input {...f("barcode")} /></div>
            <div className="space-y-2"><Label>Ürün adı *</Label><Input required {...f("name")} /></div>
            <div className="space-y-2"><Label>Marka</Label><Input {...f("brand")} /></div>
            <div className="space-y-2"><Label>Model</Label><Input {...f("model")} /></div>
            <div className="space-y-2"><Label>Kategori</Label>
              <Select value={form.category_id || "none"} onValueChange={(v) => setForm({ ...form, category_id: v === "none" ? "" : v })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Seçilmedi</SelectItem>{cats.data?.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Renk</Label><Input {...f("color")} /></div>
            <div className="space-y-2"><Label>Kumaş</Label><Input {...f("fabric")} /></div>
            <div className="space-y-2"><Label>Ölçü</Label><Input placeholder="ör. 220x90x85 cm" {...f("dimensions")} /></div>
            <div className="space-y-2"><Label>Alış fiyatı (₺)</Label><Input type="number" step="0.01" min="0" value={form.purchase_price} onChange={(e) => { const v = e.target.value; const sp = withMarkup(v, markup); setForm({ ...form, purchase_price: v, ...(sp ? { sale_price: sp } : {}) }); }} /></div>
            <div className="space-y-2"><Label>Kâr yüzdesi %</Label><Input type="number" step="0.01" placeholder="ör. 40" value={markup} onChange={(e) => { const v = e.target.value; setMarkup(v); localStorage.setItem("ca-markup-pct", v); const sp = withMarkup(form.purchase_price, v); if (sp) setForm({ ...form, sale_price: sp }); }} /></div>
            <div className="space-y-2"><Label>Satış fiyatı (₺, KDV dahil)</Label><Input type="number" step="0.01" min="0" {...f("sale_price")} /></div>
            <div className="space-y-2"><Label>KDV %</Label>
              <Select value={form.vat_rate} onValueChange={(v) => setForm({ ...form, vat_rate: v })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{["0", "1", "10", "20"].map((v) => <SelectItem key={v} value={v}>%{v}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Minimum stok</Label><Input type="number" min="0" {...f("min_stock")} /></div>
            <div className="space-y-2"><Label>Tedarikçi</Label>
              <Select value={form.supplier_id || "none"} onValueChange={(v) => setForm({ ...form, supplier_id: v === "none" ? "" : v })}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Seçilmedi</SelectItem>{sups.data?.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2 sm:col-span-3"><Label htmlFor="product-photo">Ürün resmi</Label><Input id="product-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={e => upload(e.target.files?.[0])} />{uploading && <p className="text-sm text-muted-foreground">Yükleniyor…</p>}{form.image_url && <div className="flex items-center gap-3"><ProductImage value={form.image_url} alt="Ürün resmi" className="h-24 w-24 rounded object-contain" /><Button type="button" size="icon" variant="ghost" aria-label="Resmi kaldır" onClick={() => setForm({ ...form, image_url: "" })}><X /></Button></div>}<Label>Görsel bağlantısı</Label><Input placeholder="https://…" {...f("image_url")} /></div>
            <label className="flex items-center gap-2 text-sm sm:col-span-3"><Checkbox checked={form.is_set} onCheckedChange={(v) => setForm({ ...form, is_set: v === true })} />Bu ürün bir takım (ör. koltuk takımı, yatak odası)</label>
            {form.is_set && (
              <div className="space-y-2 rounded-md border p-3 sm:col-span-3">
                <Label>Takım parçaları</Label>
                {items.map((it, i) => (
                  <div key={it.component_id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1">{name(it.component_id)}</span>
                    <Input type="number" min="1" className="w-20" value={it.quantity} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, quantity: Number(e.target.value) || 1 } : x))} />
                    <Button type="button" size="icon" variant="ghost" aria-label="Kaldır" onClick={() => setItems(items.filter((_, j) => j !== i))}><X /></Button>
                  </div>
                ))}
                <div className="flex gap-2">
                  <Select value={pick} onValueChange={setPick}><SelectTrigger className="flex-1"><SelectValue placeholder="Parça seçin" /></SelectTrigger>
                    <SelectContent>{list.data?.filter((p) => !p.is_set && p.id !== editing?.id && !items.some((i) => i.component_id === p.id)).map((p) => <SelectItem key={p.id} value={p.id}>{p.code} — {p.name}</SelectItem>)}</SelectContent></Select>
                  <Button type="button" variant="outline" disabled={!pick} onClick={() => { setItems([...items, { component_id: pick, quantity: 1 }]); setPick(""); }}>Ekle</Button>
                </div>
                <p className="text-xs text-muted-foreground">Parçaların stoğu ayrı ayrı tutulur.</p>
              </div>
            )}
            <div className="space-y-2 sm:col-span-3"><Label>Notlar</Label><Textarea rows={2} {...f("notes")} /></div>
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button><Button type="submit" form="pf" disabled={save.isPending || uploading}>Kaydet</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
