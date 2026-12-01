import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { z } from "zod";
import { useAuth } from "@/lib/auth";
import { useSaleDraft, type SaleDraft } from "@/hooks/use-sale-draft";
import { toast } from "sonner";
import { X, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatTL } from "@/lib/format";
import { ProductPicker } from "@/components/app/ProductPicker";
import { lineTotal, saleTotals, METHOD_LABELS, type DraftItem } from "@/lib/sales";

export const Route = createFileRoute("/_app/satislar/yeni")({
  head: () => ({ meta: [
    { title: "Yeni Satış — CA MAĞAZA TAKİP" },
    { name: "description", content: "Hızlı satış, teklif ve sipariş oluşturma." },
    { property: "og:title", content: "Yeni Satış — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Hızlı satış ekranı." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: z.object({ edit: z.string().optional() }),
  component: NewSalePage,
});

type Pay = { method: "cash" | "card" | "transfer"; amount: string };

function NewSalePage() {
  const { edit } = Route.useSearch();
  return <SaleEditor {...(edit ? { editId: edit } : {})} />;
}

export function SaleEditor({ editId, onSaved, onCancel }: { editId?: string; onSaved?: (id: string) => void; onCancel?: () => void }) {
  const nav = useNavigate();
  const { session } = useAuth();
  const edit = editId;
  const saved = useSaleDraft(session?.user.id);
  const [editDraft, setEditDraft] = useState<SaleDraft | null>(null);
  const [locked, setLocked] = useState<Record<string, number>>({});
  const [docNo, setDocNo] = useState("");
  const [docDate, setDocDate] = useState("");
  const [paidBefore, setPaidBefore] = useState(0);
  const [editNames, setEditNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!edit) { setEditDraft(null); return; }
    (async () => {
      const [{ data: s }, { data: its }] = await Promise.all([
        supabase.from("sales").select("*").eq("id", edit).single(),
        supabase.from("sale_items").select("*, products(name)").eq("sale_id", edit),
      ]);
      if (!s) { toast.error("Belge bulunamadı"); return; }
      setPaidBefore(Number(s.paid ?? 0)); setDocNo(String((s as Record<string, unknown>)["doc_no"] ?? "")); const tm = String(s.notes ?? "").match(/\[TARİH:(\d{4}-\d{2}-\d{2})\]/); setDocDate(tm ? tm.at(1) || "" : (s.created_at ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(s.created_at)) : ""));
      const lk: Record<string, number> = {};
      (its ?? []).forEach((i) => { lk[i.id] = Math.max(Number(i.delivered_qty ?? 0), Number((i as Record<string, unknown>)["shipped_qty"] ?? 0)); });
      setLocked(lk);
      setEditNames(Object.fromEntries((its ?? []).map((i) => [i.product_id, (i.products as { name?: string } | null)?.name ?? ""])));
      setEditDraft({ ...saved.draft, customer: s.customer_id ?? "", warehouse: s.warehouse_id ?? "", kind: s.sale_kind ?? "retail",
        items: (its ?? []).map((i) => ({ id: i.id, product_id: i.product_id, quantity: i.quantity, unit_price: Number(i.unit_price), discount_pct: Number(i.discount_pct), vat_rate: Number(i.vat_rate), description: i.description ?? "" })) as SaleDraft["items"],
        discount: String(s.discount ?? 0), shipping: String(s.shipping_fee ?? 0), assembly: String(s.assembly_fee ?? 0),
        delivery: s.delivery_date ?? "", due: s.due_date ?? "", notes: s.notes ?? "", assembly_required: Boolean(s.assembly_required), pays: [],
        customerApproval: Boolean(s.customer_approval_required), supplierApproval: Boolean(s.supplier_approval_required), manualProcurement: Boolean(s.manual_procurement) } as SaleDraft);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit]);
  const draft = edit ? (editDraft ?? saved.draft) : saved.draft;
  const ready = edit ? Boolean(editDraft) : saved.ready;
  const clearDraft = saved.clearDraft;
  const setField = <K extends keyof SaleDraft>(k: K, v: SaleDraft[K]) => edit ? setEditDraft((d) => (d ? { ...d, [k]: v } : d)) : saved.setField(k, v);
  const customers = useQuery({ queryKey: ["customers"], queryFn: async () => (await supabase.from("customers").select("*").order("full_name")).data ?? [] });
  const products = useQuery({ queryKey: ["products"], queryFn: async () => (await supabase.from("products").select("*").eq("active", true).order("name")).data ?? [] });
  const whs = useQuery({ queryKey: ["warehouses"], queryFn: async () => (await supabase.from("warehouses").select("*").order("created_at")).data ?? [] });

  const { customer, warehouse, kind, items, discount, shipping, assembly, delivery, due,
    notes, assembly_required, pays, customerApproval, supplierApproval, manualProcurement } = draft;
  const setter = <K extends keyof SaleDraft>(field: K) => (value: SaleDraft[K]) => setField(field, value);
  const setCustomer = setter("customer"), setWarehouse = setter("warehouse"), setKind = setter("kind");
  const setItems = setter("items"), setDiscount = setter("discount"), setShipping = setter("shipping");
  const setAssembly = setter("assembly"), setDelivery = setter("delivery"), setDue = setter("due");
  const setNotes = setter("notes"), setAsmReq = setter("assembly_required"), setPays = setter("pays");
  const setCustomerApproval = setter("customerApproval"), setSupplierApproval = setter("supplierApproval"), setManualProcurement = setter("manualProcurement");
  const [scan, setScan] = useState("");
  const [busy, setBusy] = useState(false);

  const wh = warehouse || whs.data?.[0]?.id || "";
  const t = saleTotals(items, Number(discount), Number(shipping), Number(assembly));
  const paid = pays.reduce((a, p) => a + Number(p.amount || 0), 0);
  const pName = (id: string) => products.data?.find((p) => p.id === id)?.name ?? editNames[id] ?? "";

  function addProduct(id: string) {
    const p = products.data?.find((x) => x.id === id);
    if (!p) return;
    const ex = items.findIndex((i) => i.product_id === id);
    if (ex >= 0) setItems(items.map((i, j) => (j === ex ? { ...i, quantity: i.quantity + 1 } : i)));
    else setItems([...items, { product_id: id, quantity: 1, unit_price: Number(p.sale_price), discount_pct: 0, vat_rate: Number(p.vat_rate), description: [p.color, p.fabric, p.dimensions].filter(Boolean).join(" · ") }]);
  }
  const upd = (i: number, patch: Partial<DraftItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function saveEdit() {
    if (!items.length) { toast.error("En az bir ürün ekleyin."); return; }
    setBusy(true);
    if (paidBefore + paid > t.total + 0.001) { setBusy(false); toast.error("Ödeme toplamı belge tutarını aşamaz."); return; }
    const { error } = await supabase.rpc("revise_order_full", { _id: edit!, _header: { customer_id: customer, sale_kind: kind, assembly_required, supplier_approval_required: supplierApproval, manual_procurement: manualProcurement,
        delivery_date: delivery || "", due_date: due || "", notes: edit && docDate ? (notes.replace(/\s*\[TARİH:\d{4}-\d{2}-\d{2}\]/g, "").trim() + " [TARİH:" + docDate + "]").trim() : notes, discount: String(discount), shipping_fee: String(shipping), assembly_fee: String(assembly) },
      _items: items.map((i) => ({ ...i, description: i.description ?? "" })),
      _payments: pays.filter(p => Number(p.amount) > 0).map(p => ({ method: p.method, amount: Number(p.amount) })) });
    setBusy(false);
    if (error) { if (edit && docDate && String(error.message || "").indexOf("teslim edilmemiş") !== -1) { const cleanN = notes.replace(/\s*\[TARİH:\d{4}-\d{2}-\d{2}\]/g, "").trim(); const nextN = (cleanN + " [TARİH:" + docDate + "]").trim(); const { error: upErr } = await supabase.from("sales").update({ notes: nextN, delivery_date: delivery || null, due_date: due || null }).eq("id", edit); if (upErr) { toast.error(upErr.message); return; } toast.success("Belge tarihi ve bilgileri güncellendi"); if (onSaved) onSaved(edit); return; } toast.error(error.message); return; } if (edit && docDate) { const isoDoc = new Date(docDate + "T12:00:00+03:00").toISOString(); await supabase.from("sales").update({ created_at: isoDoc }).eq("id", edit); await supabase.from("customer_ledger").update({ created_at: isoDoc }).eq("sale_id", edit); if (customer) { await (supabase.from as any)("customer_balance_adjustments").insert({ customer_id: customer, direction: "increase", amount: 0.01, description: "[SALE_DATE:" + edit + ":" + docDate + "]", created_at: isoDoc } as any); await (supabase.from as any)("customer_balance_adjustments").insert({ customer_id: customer, direction: "decrease", amount: 0.01, description: "[SALE_DATE_BAL:" + edit + "]", created_at: isoDoc } as any); } const { data: prodList } = await supabase.from("production_orders").select("id,purchase_id").eq("sale_id", edit); for (const pr of prodList ?? []) { const { data: poList } = await supabase.from("purchase_orders").select("id,supplier_id,received_at,created_at").eq("id", pr.purchase_id); for (const po of poList ?? []) { const poPatch: any = { created_at: isoDoc }; if (po.received_at) poPatch.received_at = isoDoc; await supabase.from("purchase_orders").update(poPatch).eq("id", po.id); await supabase.from("supplier_balance_adjustments").insert({ supplier_id: po.supplier_id, direction: "increase", amount: 0.01, description: "[PO_DATE:" + po.id + ":" + docDate + "]", created_at: isoDoc } as any); await supabase.from("supplier_balance_adjustments").insert({ supplier_id: po.supplier_id, direction: "decrease", amount: 0.01, description: "[PO_DATE_BAL:" + po.id + "]" } as any); } } }
    toast.success("Belge güncellendi; stok, tedarik ve cari düzeltildi");
    if (onSaved && edit) onSaved(edit); else nav({ to: "/satislar/$id", params: { id: edit! } });
  }

  async function save(as: "quote" | "order" | "sale") {
    if (!customer) { toast.error("Müşteri seçin."); return; }
    if (!items.length) { toast.error("En az bir ürün ekleyin."); return; }
    if (as !== "quote" && customerApproval) { toast.error("Müşteri onayı için önce teklif olarak kaydedin veya müşteri onayı seçeneğini kapatın."); return; }
    if (as !== "quote" && paid > t.total + 0.001) { toast.error("Ödeme toplamı belge tutarını aşamaz."); return; }
    setBusy(true);
    try {
      const result = await supabase.rpc("save_sale_document", { _as: as, _header: { customer_id: customer, warehouse_id: wh || null, sale_kind: kind,
        discount: Number(discount), shipping_fee: Number(shipping), assembly_fee: Number(assembly),
        customer_approval_required: customerApproval, supplier_approval_required: supplierApproval, manual_procurement: manualProcurement, delivery_date: delivery || null, due_date: due || null, notes, assembly_required },
        _items: items.map(i => ({ ...i })), _payments: pays.filter(p => Number(p.amount) > 0).map(p => ({ method: p.method, amount: Number(p.amount) })) });
      if (result.error) throw result.error;
      const id = result.data;
      if (!id) throw new Error("Belge kaydedilemedi");
      clearDraft();
      toast.success(as === "quote" ? "Teklif kaydedildi" : as === "order" ? "Sipariş oluşturuldu" : "Satış tamamlandı");
      nav({ to: "/satislar/$id", params: { id } });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  if (!ready) return <div className="py-10 text-center text-muted-foreground">Taslak yükleniyor…</div>;

  return (
    <div>
      <PageHeader title="Hızlı Satış" description={edit ? `Belge #${docNo} düzenleniyor — yeni sipariş girer gibi değiştirip kaydedin.` : "Teklif, sipariş veya peşin satış oluşturun."} />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <div className="grid gap-4 rounded-lg border bg-card p-5 sm:grid-cols-3">
            <div className="space-y-2 sm:col-span-2"><Label>Müşteri *</Label>
              <Select value={customer} onValueChange={setCustomer} disabled={Boolean(edit) && paidBefore > 0}><SelectTrigger><SelectValue placeholder="Müşteri seçin" /></SelectTrigger>
                <SelectContent>{customers.data?.filter(c => c.active).map((c) => <SelectItem key={c.id} value={c.id}>{c.full_name}{c.phone ? ` — ${c.phone}` : ""}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Satış türü</Label>
              <Select value={kind} onValueChange={setKind}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="retail">Perakende</SelectItem><SelectItem value="wholesale">Toptan</SelectItem></SelectContent></Select></div>
            <div className="space-y-2"><Label>Çıkış deposu</Label>
              <Select value={wh} onValueChange={setWarehouse} disabled={Boolean(edit)}><SelectTrigger><SelectValue placeholder="Depo" /></SelectTrigger>
                <SelectContent>{whs.data?.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent></Select></div>
            {Boolean(edit) && <div className="space-y-2"><Label>Belge / Sipariş Tarihi</Label><Input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} /></div>}<div className="space-y-2"><Label>Teslim tarihi</Label><Input type="date" value={delivery} onChange={(e) => setDelivery(e.target.value)} /></div>
            <div className="space-y-2"><Label>Vade tarihi</Label><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
            <div className="flex flex-wrap gap-4 sm:col-span-3"><label className="flex items-center gap-2 text-sm"><Switch checked={customerApproval} onCheckedChange={setCustomerApproval} disabled={Boolean(edit)} aria-label="Müşteri onayı alınsın" />Müşteri onayı {customerApproval ? "alınsın" : "alınmasın"}</label><label className="flex items-center gap-2 text-sm"><Switch checked={supplierApproval} onCheckedChange={setSupplierApproval} aria-label="Tedarikçi onayı alınsın" />Tedarikçi onayı {supplierApproval ? "alınsın" : "alınmasın"}</label><label className="flex items-center gap-2 text-sm"><Switch checked={manualProcurement} onCheckedChange={setManualProcurement} aria-label="Tedarikçi siparişlerini tek tek onayla" />Tedarikçi siparişleri {manualProcurement ? "tek tek onaylansın" : "otomatik açılsın"}</label></div>
             <label className="flex items-center gap-2 text-sm sm:col-span-3"><Checkbox checked={assembly_required} onCheckedChange={(v) => setAsmReq(v === true)} />Montaj / kurulum gerekli</label>
          </div>

          <div className="rounded-lg border bg-card p-5">
            <div className="mb-4 flex flex-wrap gap-2">
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const p = products.data?.find((x) => x.barcode === scan.trim() || x.code === scan.trim()); if (p) { addProduct(p.id); setScan(""); } else toast.error("Ürün bulunamadı"); }}>
                <Input className="w-48" placeholder="Barkod / kod okut" value={scan} onChange={(e) => setScan(e.target.value)} />
              </form>
              <ProductPicker
                className="min-w-64 flex-1"
                placeholder="Ürün ekle (ad veya kod yazın)"
                products={products.data ?? []}
                onPick={addProduct}
                priceLabel={(p) => formatTL(p.sale_price)}
              />
            </div>
            {items.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Henüz ürün eklenmedi.</p> : (
              <div className="space-y-3">
                {items.map((it, i) => { const lk = locked[(it as { id?: string }).id ?? ""] ?? 0; return (
                  <div key={it.product_id} className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-[2fr_70px_120px_80px_110px_auto]">
                    <div className="min-w-0"><div className="font-medium break-words">{pName(it.product_id)}</div></div>
                    <div><Label className="text-xs">Adet</Label><Input type="number" min={Math.max(1, lk)} value={it.quantity} onChange={(e) => upd(i, { quantity: Math.max(1, lk, Number(e.target.value)) })} /></div>
                    <div><Label className="text-xs">Birim ₺</Label><Input type="number" step="0.01" value={it.unit_price} onChange={(e) => upd(i, { unit_price: Number(e.target.value) })} /></div>
                    <div><Label className="text-xs">İnd. %</Label><Input type="number" min="0" max="100" value={it.discount_pct} onChange={(e) => upd(i, { discount_pct: Number(e.target.value) })} /></div>
                    <div className="text-right font-medium">{formatTL(lineTotal(it))}</div>
                    <Button size="icon" variant="ghost" aria-label="Kaldır" disabled={lk > 0} onClick={() => setItems(items.filter((_, j) => j !== i))}><X /></Button>
                    <div className="space-y-1 sm:col-span-6">
                      <Label htmlFor={`item-description-${i}`} className="text-xs">Ürün açıklaması</Label>
                      <Textarea id={`item-description-${i}`} aria-label={`${pName(it.product_id)} ürün açıklaması`} rows={2} placeholder="Açıklama / renk / kumaş / özel ölçü" value={it.description ?? ""} onChange={(e) => upd(i, { description: e.target.value })} />
                    </div>
                  </div>
                ); })}
              </div>
            )}
          </div>
          <div className="rounded-lg border bg-card p-5"><Label>Notlar / sözleşme maddeleri</Label><Textarea className="mt-2" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>

        <div className="space-y-4">
          <div className="space-y-3 rounded-lg border bg-card p-5">
            <div className="flex justify-between text-sm"><span>Ara toplam</span><span>{formatTL(t.subtotal)}</span></div>
            {[["Genel indirim ₺", discount, setDiscount], ["Nakliye ücreti ₺", shipping, setShipping], ["Montaj ücreti ₺", assembly, setAssembly]].map(([l, v, s]) => (
              <div key={l as string} className="flex items-center justify-between gap-3 text-sm"><span>{l as string}</span>
                <Input className="h-8 w-32 text-right" type="number" min="0" step="0.01" value={v as string} onChange={(e) => (s as (x: string) => void)(e.target.value)} /></div>
            ))}
            <div className="flex justify-between text-xs text-muted-foreground"><span>İçindeki KDV</span><span>{formatTL(t.vat)}</span></div>
            <div className="flex justify-between border-t pt-3 font-display text-2xl font-semibold"><span>Toplam</span><span>{formatTL(t.total)}</span></div>
          </div>
          <div className="space-y-3 rounded-lg border bg-card p-5">
            <div className="flex items-center justify-between"><Label>Ödeme / kapora{edit && paidBefore > 0 ? ` (önceden alınan: ${formatTL(paidBefore)})` : ""}</Label>
              <Button size="sm" variant="outline" onClick={() => setPays([...pays, { method: "cash", amount: String(Math.max(0, t.total - paidBefore - paid)) }])}><Plus />Ekle</Button></div>
            {pays.map((p, i) => (
              <div key={i} className="flex gap-2">
                <Select value={p.method} onValueChange={(v) => setPays(pays.map((x, j) => j === i ? { ...x, method: v as Pay["method"] } : x))}><SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(METHOD_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
                <Input type="number" min="0" step="0.01" value={p.amount} onChange={(e) => setPays(pays.map((x, j) => j === i ? { ...x, amount: e.target.value } : x))} />
                <Button size="icon" variant="ghost" aria-label="Kaldır" onClick={() => setPays(pays.filter((_, j) => j !== i))}><X /></Button>
              </div>
            ))}
            <div className="flex justify-between text-sm"><span>Kalan (cari hesaba)</span><span className="font-medium">{formatTL(Math.max(0, t.total - paidBefore - paid))}</span></div>
          </div>
          {edit ? <div className="grid gap-2"><Button size="lg" disabled={busy} onClick={saveEdit}>Değişiklikleri kaydet</Button><Button variant="outline" onClick={() => onCancel ? onCancel() : nav({ to: "/satislar/$id", params: { id: edit } })}>Vazgeç</Button></div> : <div className="grid gap-2">
            <Button size="lg" disabled={busy} onClick={() => save("sale")}>Satışı tamamla</Button>
            <Button variant="secondary" disabled={busy} onClick={() => save("order")}>Sipariş olarak kaydet</Button>
            <Button variant="outline" disabled={busy} onClick={() => save("quote")}>Teklif olarak kaydet</Button>
          </div>}
        </div>
      </div>
    </div>
  );
}
