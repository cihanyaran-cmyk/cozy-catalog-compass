import { downloadFormattedExcel } from "@/lib/excel-statement";
import { downloadCsv } from "@/lib/reports";
import { Mail, Download } from "lucide-react";
import { StandardFinanceButton } from "@/components/app/StandardFinanceModal";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PaymentEditButton } from "@/components/app/PaymentEditButton";
import { AccountSearch } from "@/components/app/AccountSearch";
import { TransferEditButton, usePartyTransfers } from "@/components/app/TransferEditButton";
import { SaleDetail } from "@/routes/_app.satislar.$id";
import { SaleEditor } from "@/routes/_app.satislar.yeni";
import { useState } from "react";
import { Pencil, PackageCheck, Trash2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { PurchaseApproval } from "@/components/app/PurchaseApproval";
import { ArchiveButton } from "@/components/app/ArchiveButton";
import { SupplierOrderFilter } from "@/components/app/SupplierOrderFilter";
import { OrderTotal } from "@/components/app/OrderTotal";
import { purchaseMatches, readAllRows } from "@/lib/order-summary";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/app/PageHeader";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { PRODUCTION_LABELS } from "@/lib/production";
import { formatTL, formatDate } from "@/lib/format";
import { SupplierAdjustments } from "@/components/app/SupplierAdjustments";
import { SupplierOrderItems } from "@/components/app/SupplierOrderItems";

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
  const [filter, setFilter] = useState("all");
  const qc = useQueryClient(); const { hasRole } = useAuth();
  const nav = useNavigate();
  const canEdit = hasRole("accounting") || hasRole("warehouse");
  const canPay = hasRole("accounting");
  const [busy, setBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [detailedPrint, setDetailedPrint] = useState(false);
  const [form, setForm] = useState({ name: "", contact_name: "", phone: "", email: "", address: "", tax_no: "", notes: "" });
  const [payFlow,setPayFlow]=useState<"pay"|"collect">("pay");const [pay, setPay] = useState({ account_id: "", amount: "", note: "" });
  const [payDate, setPayDate] = useState(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }));
  const [openSale, setOpenSale] = useState<string | null>(null);
  const [editingSale, setEditingSale] = useState(false);
  const accounts = useQuery({ queryKey: ["cash_accounts"], queryFn: async () => (await supabase.from("cash_accounts").select("id,name").eq("active", true).order("name")).data ?? [], enabled: canPay });
  async function changeApproval(production: string, required: boolean) { setBusy(true); const { error } = await supabase.rpc("set_supplier_order_approval", { _production: production, _required: required }); if (error) toast.error(error.message); else await qc.invalidateQueries(); setBusy(false); }
  function openSupplier() {
    const s = info.data; if (!s) return;
    setForm({ name: s.name, contact_name: s.contact_name ?? "", phone: s.phone ?? "", email: s.email ?? "", address: s.address ?? "", tax_no: s.tax_no ?? "", notes: s.notes ?? "" });
    setEditOpen(true);
  }
  async function toggleActive(active: boolean) {
    const { error } = await supabase.from("suppliers").update({ active }).eq("id", id);
    if (error) toast.error(error.message); else { toast.success(active ? "Cari aktif yapıldı" : "Cari pasif yapıldı"); await qc.invalidateQueries(); }
  }
  async function removeSupplier() {
    const name = info.data?.name ?? "Tedarikçi";
    if (!confirm(`${name} silinsin mi?`)) return;
    const { error } = await supabase.from("suppliers").delete().eq("id", id);
    if (error) toast.error(error.message); else { toast.success("Tedarikçi silindi"); await nav({ to: "/tedarikciler" }); }
  }
  async function saveSupplier(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("suppliers").update(form).eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success("Tedarikçi kartı güncellendi"); setEditOpen(false); await qc.invalidateQueries();
  }
  async function paySupplier(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(pay.amount);
    if (!pay.account_id || !(amount > 0)) { toast.error("Hesap ve tutar seçin."); return; }
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
    if(payFlow==="collect"){const r=await supabase.rpc("post_finance_transfer",{_source_kind:"supplier",_source_id:id,_target_kind:"cash",_target_id:pay.account_id,_amount:amount,_description:pay.note.trim()||"Tedarikçiden tahsilat"});if(r.error){toast.error(r.error.message);return;}toast.success("Tedarikçiden tahsilat kaydedildi");setPay({account_id:pay.account_id,amount:"",note:""});await qc.invalidateQueries();return;}const { data: ins, error } = await supabase.from("supplier_payments").insert({ supplier_id: id, account_id: pay.account_id, amount, note: pay.note || null }).select("id").single();
    if (!error && ins && payDate !== today) { const d = await supabase.rpc("set_payment_entry_date", { _kind: "supplier_payment", _id: ins.id, _date: payDate }); if (d.error) toast.error("Ödeme kaydedildi ama tarih değiştirilemedi: " + d.error.message); }
    if (error) { toast.error(error.message); return; }
    toast.success("Tedarikçi ödemesi kaydedildi"); setPay({ account_id: pay.account_id, amount: "", note: "" }); await qc.invalidateQueries();
  }
  async function receive(purchaseId: string) {
    const inv = window.prompt("Alış fatura numarası (boş bırakılabilir):", "");
    if (inv === null) return;
    const { error } = await supabase.rpc("receive_purchase", { _id: purchaseId, _invoice: inv });
    if (error) { toast.error(error.message); return; }
    toast.success("Mal kabul yapıldı; stok ve tedarikçi borcu güncellendi"); await qc.invalidateQueries();
  }
  const info = useQuery({ queryKey: ["supplier", id], queryFn: async () => {
    const { data, error } = await supabase.from("suppliers").select("*").eq("id", id).single(); if (error) throw error; return data;
  } });
  const purchases = useQuery({ queryKey: ["supplier-purchases", id], queryFn: async () => {
    return readAllRows((from, to) => supabase.from("purchase_orders").select("*,production_orders(id,state,sale_id,accepted_at,sales(doc_no,doc_type,status,archived_at,customers(full_name)),production_lines(id,procurement_quantity,specifications,sale_items(description,products(name)))),purchase_items(quantity,unit_cost,products(name))").eq("supplier_id", id).order("created_at", { ascending: false }).order("id").range(from, to));
  } });
  const payments = useQuery({ queryKey: ["supplier-payments", id], queryFn: async () => {
    const { data, error } = await supabase.from("supplier_payments").select("*").is("cancelled_at", null).eq("supplier_id", id).order("created_at", { ascending: false }); if (error) throw error; return data ?? [];
  } });
  const transfers = usePartyTransfers("supplier", id); const adjustments = useQuery({ queryKey: ["supplier-adjustments", id], queryFn: async () => (await supabase.from("supplier_balance_adjustments").select("*").eq("supplier_id", id)).data ?? [] });
  const virman = (transfers.data ?? []).filter(t => !t.cancelled_at);
  const visible = (purchases.data ?? []).filter(p => p.doc_no !== 5066 && !p.archived_at).filter(p => p.doc_no !== 5066 && !p.archived_at && (filter === "archived" ? Boolean(p.archived_at) : !p.archived_at) && purchaseMatches(p, filter));
  const pending = (purchases.data ?? []).filter(p => p.doc_no !== 5066 && !p.archived_at).filter(p => purchaseMatches(p, "pending") && purchaseMatches(p, "approved"));
  const supplierField = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });
  return <div className="space-y-6"><style media="print">{` .no-print, form, select, button, [role="switch"] { display: none !important; } table button { display: inline !important; text-decoration: none !important; } .no-print button { display: none !important; } table button svg, table label { display: none !important; } `}</style><Link to="/tedarikciler" className="text-sm text-primary no-print">← Tedarikçiler</Link><PageHeader title={info.data?.name ?? "Tedarikçi cari"} actions={canEdit && info.data && <div className="flex flex-wrap items-center gap-2 no-print"><StandardFinanceButton defaultSupplierId={id} /><Button variant="outline" onClick={() => { setDetailedPrint(false); setTimeout(() => window.print(), 100); }}><Printer />Ekstre yazdır</Button><Button variant="outline" onClick={() => { setDetailedPrint(true); setTimeout(() => window.print(), 200); }}><Printer />Ayrıntılı ekstre yazdır</Button><Button variant="outline" onClick={() => { const lines: any[] = []; (visible as any[]).filter((p: any) => !p.archived_at && (["received","delivered","completed"].includes(p.status) || Boolean(p.production_orders?.sales && !p.production_orders.sales.archived_at && (p.production_orders.sales.doc_type === "sale" || ["delivered","completed"].includes(p.production_orders.sales.status))))).forEach(p => lines.push({ dt: p.created_at, desc: "Sipariş #" + p.doc_no + (p.production_orders?.sales?.doc_no ? " · Müşteri siparişi #" + p.production_orders.sales.doc_no + (p.production_orders.sales.customers?.full_name ? " · " + p.production_orders.sales.customers.full_name : "") : ""), debit: Number(p.total || 0), credit: 0 })); (adjustments.data ?? []).filter((a: any) => !(a.description ?? "").includes("Virman")).forEach((a: any) => lines.push({ dt: a.created_at, desc: a.description || "Bakiye hareketi", debit: a.direction === "increase" ? Number(a.amount || 0) : 0, credit: a.direction === "increase" ? 0 : Number(a.amount || 0) })); (payments.data ?? []).forEach((py: any) => lines.push({ dt: py.created_at, desc: py.note || "Tedarikçi Ödemesi", debit: 0, credit: Number(py.amount || 0) })); virman.forEach((v: any) => { const isC = v.target_kind === "supplier" && v.target_id === id; lines.push({ dt: v.created_at, desc: "Virman: " + (v.description ?? ""), debit: isC ? 0 : Number(v.amount || 0), credit: isC ? Number(v.amount || 0) : 0 }); }); lines.sort((a, b) => new Date(a.dt).getTime() - new Date(b.dt).getTime()); let run = 0, totD = 0, totC = 0; const out = lines.map(l => { run += l.debit - l.credit; totD += l.debit; totC += l.credit; return [formatDate(l.dt), l.desc, l.debit ? formatTL(l.debit) : "", l.credit ? formatTL(l.credit) : "", formatTL(run)]; }); out.push(["", "GENEL TOPLAM", formatTL(totD), formatTL(totC), formatTL(run)]); downloadFormattedExcel((info.data?.name ?? "tedarikci") + "_ekstre.xls", "Tedarikçi Cari Ekstresi", info.data?.name ?? "", [info.data?.phone, info.data?.tax_no].filter(Boolean).join(" · "), "Tedarikçi alacağı: " + formatTL(run), ["Tarih", "Açıklama", "Borç", "Alacak", "Bakiye"], out); }}><Download />Excel</Button><Button variant="outline" onClick={() => { const lines: any[] = []; (visible as any[]).filter((p: any) => !p.archived_at && (["received","delivered","completed"].includes(p.status) || Boolean(p.production_orders?.sales && !p.production_orders.sales.archived_at && (p.production_orders.sales.doc_type === "sale" || ["delivered","completed"].includes(p.production_orders.sales.status))))).forEach(p => lines.push({ dt: p.created_at, desc: "Sipariş #" + p.doc_no + (p.production_orders?.sales?.doc_no ? " · Müşteri siparişi #" + p.production_orders.sales.doc_no + (p.production_orders.sales.customers?.full_name ? " · " + p.production_orders.sales.customers.full_name : "") : ""), debit: Number(p.total || 0), credit: 0, raw: p })); (adjustments.data ?? []).filter((a: any) => !(a.description ?? "").includes("Virman")).forEach((a: any) => lines.push({ dt: a.created_at, desc: a.description || "Bakiye hareketi", debit: a.direction === "increase" ? Number(a.amount || 0) : 0, credit: a.direction === "increase" ? 0 : Number(a.amount || 0) })); (payments.data ?? []).forEach((py: any) => lines.push({ dt: py.created_at, desc: py.note || "Tedarikçi Ödemesi", debit: 0, credit: Number(py.amount || 0) })); virman.forEach((v: any) => { const isC = v.target_kind === "supplier" && v.target_id === id; lines.push({ dt: v.created_at, desc: "Virman: " + (v.description ?? ""), debit: isC ? 0 : Number(v.amount || 0), credit: isC ? Number(v.amount || 0) : 0 }); }); lines.sort((a, b) => new Date(a.dt).getTime() - new Date(b.dt).getTime()); let run = 0, totD = 0, totC = 0; const out: any[] = []; lines.forEach(l => { run += l.debit - l.credit; totD += l.debit; totC += l.credit; out.push([formatDate(l.dt), l.desc, l.debit ? formatTL(l.debit) : "", l.credit ? formatTL(l.credit) : "", formatTL(run)]); if (l.raw) { const pls = l.raw.production_orders?.production_lines ?? []; const pis = l.raw.purchase_items ?? []; if (pls.length > 0) { pls.forEach((ln: any, idx: number) => { const pi = pis[idx]; const uc = pi ? Number(pi.unit_cost) : 0; const desc = [ln.specifications, ln.sale_items?.description].filter((v: any, i: number, a: any[]) => Boolean(v) && a.indexOf(v) === i).join(" · "); const nm = ln.sale_items?.products?.name || "Üretim"; out.push(["", "  • " + nm + " (" + ln.procurement_quantity + (uc > 0 ? " × " + formatTL(uc) : " adet") + ")" + (desc ? " - " + desc : ""), "", "", ""]); }); } else { pis.forEach((it: any) => out.push(["", "  • " + (it.products?.name ?? "Ürün") + " (" + it.quantity + " × " + formatTL(it.unit_cost) + ")", "", "", ""])); } } }); out.push(["", "GENEL TOPLAM", formatTL(totD), formatTL(totC), formatTL(run)]); downloadFormattedExcel((info.data?.name ?? "tedarikci") + "_detayli_ekstre.xls", "Ayrıntılı Tedarikçi Ekstresi", info.data?.name ?? "", [info.data?.phone, info.data?.tax_no].filter(Boolean).join(" · "), "Tedarikçi alacağı: " + formatTL(run), ["Tarih", "Açıklama", "Borç", "Alacak", "Bakiye"], out); }}><Download />Detaylı Excel</Button><label className="inline-flex items-center gap-2 text-sm"><Switch aria-label={`${info.data.name} aktif`} checked={info.data.active} onCheckedChange={v => toggleActive(v)} />{info.data.active ? "Aktif" : "Pasif"}</label><Button variant="outline" onClick={openSupplier}><Pencil />Kartı düzenle</Button><Button variant="outline" onClick={removeSupplier}><Trash2 />Sil</Button></div>} />
    {info.isError || purchases.isError || payments.isError || transfers.isError ? <p role="alert" className="text-destructive">Cari bilgileri yüklenemedi.</p> : null}
    <MoneyTotals values={[["Tedarikçi alacağı", formatTL((purchases.data ?? []).filter(p => p.doc_no !== 5066 && !p.archived_at).filter(p => !p.archived_at && (["received","delivered","completed"].includes(p.status) || Boolean(p.production_orders?.sales && !p.production_orders.sales.archived_at && (p.production_orders.sales.doc_type === "sale" || ["delivered","completed"].includes(p.production_orders.sales.status))))).reduce((a, p) => a + Number(p.total ?? 0), 0) + (adjustments.data ?? []).filter(a => !(a.description ?? "").includes("Virman")).reduce((a, x) => a + (x.direction === "increase" ? Number(x.amount ?? 0) : -Number(x.amount ?? 0)), 0) - (payments.data ?? []).filter(p => !p.cancelled_at).reduce((a, p) => a + Number(p.amount ?? 0), 0) - (transfers.data ?? []).filter(tr => !tr.cancelled_at && tr.target_kind === "supplier" && tr.target_id === id).reduce((a, tr) => a + Number(tr.amount ?? 0), 0) + (transfers.data ?? []).filter(tr => !tr.cancelled_at && tr.source_kind === "supplier" && tr.source_id === id).reduce((a, tr) => a + Number(tr.amount ?? 0), 0))], ["Onaylı, henüz teslim alınmamış siparişler", formatTL(pending.reduce((sum, p) => sum + Number(p.total), 0))]]} />
    <div className="flex flex-wrap items-center justify-between gap-3 no-print"><h2 className="font-display text-xl font-semibold">Sipariş & mal kabul</h2><SupplierOrderFilter value={filter} onChange={setFilter} archive /></div>
    <div className="no-print"><OrderTotal rows={visible} label="Seçili tedarikçi siparişleri toplamı" loading={purchases.isPending} error={purchases.isError} /></div>
    <Table><TableHeader><TableRow><TableHead>No</TableHead><TableHead>Ürün</TableHead><TableHead>Termin</TableHead><TableHead className="no-print">Durum</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>{visible.map((p) => <TableRow key={p.id}><TableCell>#{p.doc_no}{p.production_orders && <button type="button" className="block text-xs text-primary underline" onClick={() => { setEditingSale(false); setOpenSale(p.production_orders!.sale_id); }}>Müşteri siparişi #{p.production_orders.sales?.doc_no ?? ""}{p.production_orders.sales?.customers?.full_name ? " · " + p.production_orders.sales.customers.full_name : ""}</button>}</TableCell><TableCell className="min-w-48 max-w-sm"><SupplierOrderItems items={p.purchase_items} productionLines={p.production_orders?.production_lines ?? []} /></TableCell><TableCell>{p.expected_date ? formatDate(p.expected_date) : "—"}</TableCell><TableCell className="no-print"><Badge variant={p.status === "cancelled" ? "destructive" : "secondary"}>{p.production_orders ? (!p.production_orders.accepted_at && p.production_orders.state === "accepted" ? "Onay istenmeden üretimde" : PRODUCTION_LABELS[p.production_orders.state]) : p.status === "received" ? "Teslim alındı" : "Sipariş"}</Badge>{!p.production_orders && <PurchaseApproval purchase={p} />}{p.production_orders && !p.archived_at && (hasRole("accounting") || hasRole("warehouse") || hasRole("sales")) && (p.production_orders.state === "requested" || (p.production_orders.state === "accepted" && !p.production_orders.accepted_at)) && <label className="mt-2 flex items-center gap-2 text-xs"><Switch aria-label={`Onay alınsın ${p.doc_no}`} checked={p.production_orders.state === "requested"} disabled={busy} onCheckedChange={v => { if (p.production_orders) changeApproval(p.production_orders.id,v); }} />Onay {p.production_orders.state === "requested" ? "alınsın" : "alınmasın"}</label>}</TableCell><TableCell className="text-right">{formatTL(p.total)}<div className="mt-1 flex flex-wrap items-center justify-end gap-1 no-print">{canEdit && !p.archived_at && (p.status === "draft" || p.status === "ordered") && <Button size="sm" disabled={Boolean(p.production_orders ? p.production_orders.state !== "ready" : p.supplier_approval_required && !p.supplier_approved_at)} onClick={() => receive(p.id)}><PackageCheck />Mal kabul</Button>}<ArchiveButton kind="purchase" id={p.id} archived={Boolean(p.archived_at)} /></div></TableCell></TableRow>)}{!visible.length && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Sipariş yok.</TableCell></TableRow>}</TableBody></Table>
    <SupplierAdjustments supplierId={id} />
    {canPay && <form onSubmit={paySupplier} className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-4">
      <h2 className="w-full font-semibold">Tedarikçiye ödeme</h2>
      <select aria-label="İşlem türü" value={payFlow} onChange={(e)=>setPayFlow(e.target.value as "pay"|"collect")} className="h-9 rounded-md border bg-background px-2 text-sm"><option value="pay">Ödeme yap</option><option value="collect">Tahsilat al</option></select><AccountSearch hideLabel className="w-56" title="Kasa / banka" placeholder="Kasa / banka" value={pay.account_id} onChange={(v) => setPay({ ...pay, account_id: v })} options={(accounts.data ?? []).map((a) => ({ key: a.id, label: a.name }))} />
      <Input className="w-40" type="date" aria-label="Tarih" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
      <Input className="w-36" type="number" min="0" step="0.01" placeholder="Tutar ₺" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
      <Input className="w-48 flex-1" placeholder="Açıklama" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} />
      <Button type="submit">{payFlow==="pay"?"Öde":"Tahsilat al"}</Button>
    </form>}
    <h2 className={!(payments.data ?? []).length ? "font-display text-xl font-semibold no-print" : "font-display text-xl font-semibold"}>Ödemeler</h2><Table className={!(payments.data ?? []).length ? "no-print" : ""}><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>{payments.data?.map((p) => <TableRow key={p.id}><TableCell>{formatDate(p.created_at)}</TableCell><TableCell>{p.note ?? "Tedarikçi ödemesi"}</TableCell><TableCell className="text-right">{formatTL(p.amount)}<PaymentEditButton kind="supplier" id={p.id} amount={Number(p.amount)} createdAt={p.created_at} /></TableCell></TableRow>)}{virman.map((t) => <TableRow key={t.id}><TableCell>{t.created_at ? formatDate(t.created_at) : "—"}</TableCell><TableCell>Virman — {t.description}<TransferEditButton transfer={t} /></TableCell><TableCell className="text-right">{formatTL(t.amount)}</TableCell></TableRow>)}{!payments.data?.length && !virman.length && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">Ödeme yok.</TableCell></TableRow>}</TableBody></Table>
    <Dialog open={editOpen} onOpenChange={setEditOpen}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader><DialogTitle>Tedarikçi kartını düzenle</DialogTitle></DialogHeader>
        <form id="cari-supplier" className="grid gap-4 sm:grid-cols-2" onSubmit={saveSupplier}>
          <div className="space-y-2 sm:col-span-2"><Label>Firma adı *</Label><Input required {...supplierField("name")} /></div>
          <div className="space-y-2"><Label>Yetkili</Label><Input {...supplierField("contact_name")} /></div>
          <div className="space-y-2"><Label>Telefon</Label><Input {...supplierField("phone")} /></div>
          <div className="space-y-2"><Label>E-posta</Label><Input type="email" {...supplierField("email")} /></div>
          <div className="space-y-2"><Label>Vergi No</Label><Input {...supplierField("tax_no")} /></div>
          <div className="space-y-2 sm:col-span-2"><Label>Adres</Label><Textarea rows={2} {...supplierField("address")} /></div>
          <div className="space-y-2 sm:col-span-2"><Label>Notlar</Label><Textarea rows={2} {...supplierField("notes")} /></div>
        </form>
        <DialogFooter><Button variant="outline" onClick={() => setEditOpen(false)}>Vazgeç</Button><Button type="submit" form="cari-supplier">Kaydet</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={openSale !== null} onOpenChange={(v) => { if (!v) { setOpenSale(null); setEditingSale(false); } }}>
      <DialogContent className="max-h-[92vh] w-[calc(100%-1rem)] max-w-6xl overflow-y-auto">
        <DialogHeader><DialogTitle>{editingSale ? "Belgeyi düzenle" : "Müşteri siparişi"}</DialogTitle></DialogHeader>
        {openSale && (editingSale
          ? <SaleEditor editId={openSale} onSaved={() => { setEditingSale(false); qc.invalidateQueries(); }} onCancel={() => setEditingSale(false)} />
          : <SaleDetail saleId={openSale} embedded onEdit={() => setEditingSale(true)} />)}
      </DialogContent>
    </Dialog>
  </div>;
}