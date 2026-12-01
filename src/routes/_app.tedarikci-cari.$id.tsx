import { exportSupplierExcel } from "@/lib/supplier-excel";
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
  const [editPo, setEditPo] = useState<any>(null);
  const [editPoLines, setEditPoLines] = useState<any[]>([]);
  const [editPoNote, setEditPoNote] = useState("");
  const [editPoDate, setEditPoDate] = useState("");
  const [editPoDirectTotal, setEditPoDirectTotal] = useState("");
  async function openEditPo(p: any) { const { data } = await supabase.from("purchase_items").select("id,product_id,quantity,unit_cost,products(name)").eq("purchase_id", p.id); setEditPo(p); setEditPoNote(p.notes || ""); const effDate = poDateOverrides.get(p.id) || p.received_at || p.created_at; setEditPoDate(effDate ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(effDate)) : ""); setEditPoDirectTotal(String(Number(p.total) || "")); setEditPoLines((data || []).map(function(x: any){ return { id: x.id, product_id: x.product_id, name: x.products?.name || "Ürün", quantity: String(x.quantity), oldQty: Number(x.quantity), unit_cost: String(x.unit_cost) }; })); }
  async function saveEditPo(e: React.FormEvent) { e.preventDefault(); if (!editPo) return; setBusy(true); try { var newTot = editPoLines.length ? editPoLines.reduce(function(a, l){ return a + (Number(l.quantity) || 0) * (Number(String(l.unit_cost).replace(",",".")) || 0); }, 0) : (Number(String(editPoDirectTotal).replace(",",".")) || 0); for (var i = 0; i < editPoLines.length; i++) { var ln = editPoLines[i]; var nq = Math.max(1, Number(ln.quantity) || 1); var nuc = Number(String(ln.unit_cost).replace(",",".")) || 0; await supabase.from("purchase_items").update({ quantity: nq, unit_cost: nuc }).eq("id", ln.id); if (editPo.received_at && editPo.warehouse_id && nq !== ln.oldQty) { var diff = nq - ln.oldQty; await supabase.from("stock_movements").insert({ product_id: ln.product_id, warehouse_id: editPo.warehouse_id, movement_type: diff > 0 ? "in" : "out", quantity: Math.abs(diff), note: "Satınalma Düzenleme #" + editPo.doc_no }); } } var oldTot = Number(editPo.total) || 0; const poUpd: any = { total: newTot, notes: editPoNote.trim() || null }; if (editPoDate) { const isoPo = new Date(editPoDate + "T12:00:00+03:00").toISOString(); poUpd.created_at = isoPo; if (editPo.received_at) poUpd.received_at = isoPo; } await supabase.from("purchase_orders").update(poUpd).eq("id", editPo.id); if (editPoDate && editPo.production_order_id) { const isoLinked = new Date(editPoDate + "T12:00:00+03:00").toISOString(); const { data: prRow } = await supabase.from("production_orders").select("sale_id,sales(id,notes,customer_id)").eq("id", editPo.production_order_id).single(); if (prRow?.sale_id && editPoDate) { const oldSn = String((prRow as any)?.sales?.notes || "").replace(/\s*\[TARİH:\d{4}-\d{2}-\d{2}\]/g, "").trim(); await supabase.from("sales").update({ notes: (oldSn + " [TARİH:" + editPoDate + "]").trim() }).eq("id", prRow.sale_id); } if (prRow?.sale_id) { const linkedCustId = (prRow as any)?.sales?.customer_id; if (linkedCustId) { await supabase.from("customer_balance_adjustments").insert({ customer_id: linkedCustId, direction: "increase", amount: 0.01, description: "[SALE_DATE:" + prRow.sale_id + ":" + editPoDate + "]", created_at: isoLinked } as any); await supabase.from("customer_balance_adjustments").insert({ customer_id: linkedCustId, direction: "decrease", amount: 0.01, description: "[SALE_DATE_BAL:" + prRow.sale_id + "]", created_at: isoLinked } as any); } await supabase.from("sales").update({ created_at: isoLinked }).eq("id", prRow.sale_id); await supabase.from("customer_ledger").update({ created_at: isoLinked }).eq("sale_id", prRow.sale_id); } } if (editPoDate) { const chkDate = await supabase.from("purchase_orders").select("received_at,created_at").eq("id", editPo.id).single(); const savedIso = chkDate.data?.received_at || chkDate.data?.created_at || ""; const savedDay = savedIso ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(savedIso)) : ""; if (savedDay !== editPoDate) { await supabase.from("supplier_balance_adjustments").insert({ supplier_id: id, direction: "increase", amount: 0.01, description: "[PO_DATE:" + editPo.id + ":" + editPoDate + "] Satınalma Tarih Güncelleme #" + editPo.doc_no, created_at: new Date(editPoDate + "T12:00:00+03:00").toISOString() } as any); await supabase.from("supplier_balance_adjustments").insert({ supplier_id: id, direction: "decrease", amount: 0.01, description: "[PO_DATE_BAL:" + editPo.id + "]" } as any); } } var chk = await supabase.from("purchase_orders").select("total").eq("id", editPo.id).single(); var dbTot = Number(chk.data?.total ?? oldTot); if (editPo.received_at && Math.abs(dbTot - newTot) > 0.009) { var adjDiff = newTot - oldTot; if (Math.abs(adjDiff) > 0.009) { await supabase.from("supplier_balance_adjustments").insert({ supplier_id: id, direction: adjDiff > 0 ? "increase" : "decrease", amount: Math.abs(adjDiff), description: "Satınalma Fiyat Düzeltme #" + editPo.doc_no }); } }  if (editPoDate) { const docMatch = String(editPoNote || editPo.notes || "").match(/#(\d+)/); const docNum = docMatch ? Number(docMatch.at(1)) : 0; if (docNum) { const { data: sByNo } = await supabase.from("sales").select("id,notes").eq("doc_no", docNum); for (const sr of sByNo ?? []) { const cleanSn = String(sr.notes || "").replace(/\s*\[TARİH:\d{4}-\d{2}-\d{2}\]/g, "").trim(); await supabase.from("sales").update({ notes: (cleanSn + " [TARİH:" + editPoDate + "]").trim() }).eq("id", sr.id); } } } toast.success("Satınalma #" + editPo.doc_no + " güncellendi (" + formatTL(newTot) + ")"); setEditPo(null); await qc.invalidateQueries(); } catch (err: any) { toast.error(err?.message || "Güncellenemedi"); } finally { setBusy(false); } }
  async function removeEditPo() { if (!editPo) return; if (!window.confirm("Satınalma belgesi silinsin mi? Teslim alınmışsa depodaki stoğu da geri düşülecektir.")) return; setBusy(true); try { await supabase.from("production_orders").update({ state: "ready", accepted_at: new Date().toISOString() }).eq("purchase_id", editPo.id); if (editPo.received_at && editPo.warehouse_id) { const { data: pItems } = await supabase.from("purchase_items").select("product_id,quantity").eq("purchase_id", editPo.id); for (const it of (pItems || [])) { if (Number(it.quantity) > 0) { await supabase.from("stock_movements").insert({ product_id: it.product_id, warehouse_id: editPo.warehouse_id, movement_type: "out", quantity: Number(it.quantity), note: "Satınalma Silme / İptal #" + editPo.doc_no }); } } } var r = await supabase.rpc("archive_document", { _kind: "purchase", _id: editPo.id, _archive: true }); if (r.error) { await supabase.from("purchase_orders").update({ archived_at: new Date().toISOString() }).eq("id", editPo.id); } toast.success("Satınalma silindi ve depodan düşüldü"); setEditPo(null); await qc.invalidateQueries(); } catch (err: any) { toast.error(err?.message || "Silinemedi"); } finally { setBusy(false); } }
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
  const pItems = useQuery({ queryKey: ["supplier-purchase-items", id], queryFn: async function() { return (await supabase.from("purchase_items").select("purchase_id,quantity,unit_cost")).data ?? []; } });const itemsQ = useQuery({ queryKey: ["po-items", id], queryFn: async function() { return (await supabase.from("purchase_items").select("purchase_id,quantity,unit_cost")).data ?? []; } });
  const visible = (purchases.data ?? []).map(function(row){ if (Number(row.total) === 0) { var s = (itemsQ.data || []).filter(function(x){ return x.purchase_id === row.id; }).reduce(function(a, x){ return a + (Number(x.quantity) || 0) * (Number(x.unit_cost) || 0); }, 0); if (s !== 0) return { ...row, total: s }; } return row; }).map(function(row){if(Number(row.total)===0){var sum=(pItems.data||[]).filter(function(x){return x.purchase_id===row.id;}).reduce(function(a,x){return a+(Number(x.quantity)||0)*(Number(x.unit_cost)||0);},0);if(sum!==0)return{...row,total:sum};}return row;}).map(function(row){if(Number(row.total)===0){var m=(adjustments.data||[]).find(function(a){return String(a.description||"").indexOf("#"+row.doc_no)!==-1;});if(m)return{...row,total:Number(m.amount)};}return row;}).map(function(row){var itSum=((row as any).purchase_items||[]).reduce(function(a,x){return a+(Number(x.quantity)||0)*(Number(x.unit_cost)||0);},0);return Number(row.total)===0&&itSum!==0?{...row,total:itSum}:row;}).filter(p => p.doc_no !== 5066 && !p.archived_at).filter(p => p.doc_no !== 5066 && !p.archived_at && (filter === "archived" ? Boolean(p.archived_at) : !p.archived_at) && purchaseMatches(p, filter));
  const pending = visible.filter(p => p.doc_no !== 5066 && !p.archived_at).filter(p => purchaseMatches(p, "pending") && purchaseMatches(p, "approved"));
  const deliveredList = visible.filter(function(p){ return !p.archived_at && (["received","delivered","completed"].includes(p.status) || Boolean(p.production_orders?.sales && !p.production_orders.sales.archived_at && (p.production_orders.sales.doc_type === "sale" || ["delivered","completed"].includes(p.production_orders.sales.status)))); });
  const pendingList = visible.filter(function(p){ return !p.archived_at && !deliveredList.some(function(d){ return d.id === p.id; }); });
  const poDateOverrides = new Map<string, string>();
  for (var oi = 0; oi < (adjustments.data ?? []).length; oi++) { var oad = (adjustments.data ?? [])[oi]; var om = String(oad.description || "").match(/\[PO_DATE:([^:]+):(\d{4}-\d{2}-\d{2})\]/); if (om) poDateOverrides.set(om[1], om[2] + "T12:00:00+03:00"); }
  const rawLedger: any[] = [];
  for (var di = 0; di < deliveredList.length; di++) { var dp = deliveredList[di]; rawLedger.push({ key: "po-" + dp.id, date: poDateOverrides.get(dp.id) || dp.received_at || dp.created_at, kind: "po", raw: dp, desc: "Alış Faturası #" + dp.doc_no + (dp.notes ? " · " + String(dp.notes).replace(/Müşteri belgesi/gi, "Müşteri siparişi") : ""), debit: 0, credit: Number(dp.total || 0) }); }
  for (var pi = 0; pi < (payments.data ?? []).length; pi++) { var py = (payments.data ?? [])[pi]; if (py.cancelled_at) continue; rawLedger.push({ key: "py-" + py.id, date: py.created_at, kind: "py", raw: py, desc: py.note || "Tedarikçi ödemesi", debit: Number(py.amount || 0), credit: 0 }); }
  for (var vi = 0; vi < virman.length; vi++) { var vt = virman[vi]; if (vt.cancelled_at) continue; var isIn = vt.target_kind === "supplier" && vt.target_id === id; rawLedger.push({ key: "tr-" + vt.id, date: vt.created_at, kind: "tr", raw: vt, desc: "Virman - " + (vt.description || ""), debit: isIn ? Number(vt.amount || 0) : 0, credit: isIn ? 0 : Number(vt.amount || 0) }); }
  for (var ai = 0; ai < (adjustments.data ?? []).length; ai++) { var ad = (adjustments.data ?? [])[ai]; if ((ad.description || "").indexOf("Virman") !== -1 || (ad.description || "").indexOf("[PO_DATE") !== -1) continue; var inc = ad.direction === "increase"; rawLedger.push({ key: "ad-" + ad.id, date: ad.created_at, kind: "ad", raw: ad, desc: ad.description ? ad.description : (inc ? "Borç Dekontu" : "Alacak Dekontu"), debit: inc ? 0 : Number(ad.amount || 0), credit: inc ? Number(ad.amount || 0) : 0 }); }
  rawLedger.sort(function(a, b){ return new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime(); });
  var runBal = 0; const ledgerRows = rawLedger.map(function(r){ runBal += r.credit - r.debit; return { ...r, balance: runBal }; });
  const supplierField = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });
  return <div className="space-y-6"><style media="print">{` .no-print, form, select, button, [role="switch"] { display: none !important; } table button { display: inline !important; text-decoration: none !important; } .no-print button { display: none !important; } table button svg, table label { display: none !important; } `}</style><Link to="/tedarikciler" className="text-sm text-primary no-print">← Tedarikçiler</Link><PageHeader title={info.data?.name ?? "Tedarikçi cari"} actions={canEdit && info.data && <div className="flex flex-wrap items-center gap-2 no-print"><StandardFinanceButton defaultSupplierId={id} /><Button variant="outline" onClick={() => { setDetailedPrint(false); setTimeout(() => window.print(), 100); }}><Printer />Ekstre yazdır</Button><Button variant="outline" onClick={() => { setDetailedPrint(true); setTimeout(() => window.print(), 200); }}><Printer />Ayrıntılı ekstre yazdır</Button><Button variant="outline" onClick={() => exportSupplierExcel({ detailed: false, supplierName: info.data?.name ?? "", subtitle: [info.data?.phone, info.data?.tax_no].filter(Boolean).join(" · "), supplierId: id, orders: visible as any[], adjustments: adjustments.data ?? [], payments: payments.data ?? [], virman })}><Download />Excel</Button><Button variant="outline" onClick={() => exportSupplierExcel({ detailed: true, supplierName: info.data?.name ?? "", subtitle: [info.data?.phone, info.data?.tax_no].filter(Boolean).join(" · "), supplierId: id, orders: visible as any[], adjustments: adjustments.data ?? [], payments: payments.data ?? [], virman })}><Download />Detaylı Excel</Button><label className="inline-flex items-center gap-2 text-sm"><Switch aria-label={`${info.data.name} aktif`} checked={info.data.active} onCheckedChange={v => toggleActive(v)} />{info.data.active ? "Aktif" : "Pasif"}</label><Button variant="outline" onClick={openSupplier}><Pencil />Kartı düzenle</Button><Button variant="outline" onClick={removeSupplier}><Trash2 />Sil</Button></div>} />
    {info.isError || purchases.isError || payments.isError || transfers.isError ? <p role="alert" className="text-destructive">Cari bilgileri yüklenemedi.</p> : null}
    <MoneyTotals values={[["Tedarikçi alacağı", formatTL(visible.filter(p => p.doc_no !== 5066 && !p.archived_at).filter(p => !p.archived_at && (["received","delivered","completed"].includes(p.status) || Boolean(p.production_orders?.sales && !p.production_orders.sales.archived_at && (p.production_orders.sales.doc_type === "sale" || ["delivered","completed"].includes(p.production_orders.sales.status))))).reduce((a, p) => a + Number(p.total ?? 0), 0) + (adjustments.data ?? []).filter(a => !(a.description ?? "").includes("Virman")).reduce((a, x) => a + (x.direction === "increase" ? Number(x.amount ?? 0) : -Number(x.amount ?? 0)), 0) - (payments.data ?? []).filter(p => !p.cancelled_at).reduce((a, p) => a + Number(p.amount ?? 0), 0) - (transfers.data ?? []).filter(tr => !tr.cancelled_at && tr.target_kind === "supplier" && tr.target_id === id).reduce((a, tr) => a + Number(tr.amount ?? 0), 0) + (transfers.data ?? []).filter(tr => !tr.cancelled_at && tr.source_kind === "supplier" && tr.source_id === id).reduce((a, tr) => a + Number(tr.amount ?? 0), 0))], ["Onaylı, henüz teslim alınmamış siparişler", formatTL(pending.reduce((sum, p) => sum + Number(p.total), 0))]]} />
    <div className="flex flex-wrap items-center justify-between gap-3 no-print"><h2 className="font-display text-xl font-semibold">Cari Hesap Hareketleri</h2><span className="font-semibold">Net Bakiye: {formatTL(runBal)}</span></div>
    <div className="rounded-lg border bg-card"><Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Borç</TableHead><TableHead className="text-right">Alacak</TableHead><TableHead className="text-right">Bakiye</TableHead></TableRow></TableHeader><TableBody>{ledgerRows.map(function(r){ return (<TableRow key={r.key}><TableCell className="whitespace-nowrap">{r.date ? formatDate(r.date) : "-"}</TableCell><TableCell><div className="flex flex-wrap items-center gap-1"><span>{r.desc}</span>{r.kind === "po" && canEdit && <Button type="button" size="icon" variant="ghost" title="Satınalmayı düzenle" onClick={function(){ openEditPo(r.raw); }}><Pencil /></Button>}{r.kind === "py" && <PaymentEditButton kind="supplier" id={r.raw.id} amount={Number(r.raw.amount)} createdAt={r.raw.created_at} />}{r.kind === "tr" && <TransferEditButton transfer={r.raw} />}{r.kind === "ad" && canPay && <><StandardFinanceButton defaultSupplierId={id} editItem={{ table: "supplier_balance_adjustments", id: r.raw.id, mode: r.raw.direction === "increase" ? "debit_note" : "credit_note", amount: Number(r.raw.amount), description: r.raw.description ?? "", date: r.raw.created_at ?? "", party_kind: "supplier", party_id: id }} /></>}</div>{r.kind === "po" && <div className="mt-1 text-xs text-muted-foreground"><SupplierOrderItems items={r.raw.purchase_items} productionLines={r.raw.production_orders?.production_lines ?? []} /></div>}</TableCell><TableCell className="text-right tabular-nums">{r.debit ? formatTL(r.debit) : ""}</TableCell><TableCell className="text-right tabular-nums">{r.credit ? formatTL(r.credit) : ""}</TableCell><TableCell className="text-right font-semibold tabular-nums">{formatTL(r.balance)}</TableCell></TableRow>); })}{!ledgerRows.length && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Cari hareket yok.</TableCell></TableRow>}</TableBody></Table></div>

    <div className="flex flex-wrap items-center justify-between gap-3 pt-2"><h2 className="font-display text-xl font-semibold">Bekleyen siparişler</h2><div className="flex items-center gap-3"><span className="text-sm font-semibold">Bekleyen toplamı: {formatTL(pendingList.reduce(function(a, p){ return a + Number(p.total || 0); }, 0))}</span><SupplierOrderFilter value={filter} onChange={setFilter} archive /></div></div>
    <div className="rounded-lg border bg-card"><Table><TableHeader><TableRow><TableHead>No</TableHead><TableHead>Ürün</TableHead><TableHead>Termin</TableHead><TableHead className="no-print">Durum</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>{pendingList.map(function(p){ return (<TableRow key={p.id}><TableCell>#{p.doc_no}{p.production_orders && <button type="button" className="block text-xs text-primary underline" onClick={function(){ setEditingSale(false); setOpenSale(p.production_orders!.sale_id); }}>Müşteri siparişi #{p.production_orders.sales?.doc_no ?? ""}{p.production_orders.sales?.customers?.full_name ? " · " + p.production_orders.sales.customers.full_name : ""}</button>}</TableCell><TableCell className="min-w-48 max-w-sm"><SupplierOrderItems items={p.purchase_items} productionLines={p.production_orders?.production_lines ?? []} /></TableCell><TableCell>{p.expected_date ? formatDate(p.expected_date) : "-"}</TableCell><TableCell className="no-print"><Badge variant={p.status === "cancelled" ? "destructive" : "secondary"}>{p.production_orders ? (!p.production_orders.accepted_at && p.production_orders.state === "accepted" ? "Onay istenmeden üretimde" : PRODUCTION_LABELS[p.production_orders.state]) : p.status === "received" ? "Teslim alındı" : "Sipariş"}</Badge>{!p.production_orders && <PurchaseApproval purchase={p} />}</TableCell><TableCell className="text-right">{formatTL(p.total)}<div className="mt-1 flex flex-wrap items-center justify-end gap-1 no-print">{canEdit && !p.archived_at && (p.status === "draft" || p.status === "ordered") && <Button size="sm" disabled={Boolean(p.production_orders ? p.production_orders.state !== "ready" : p.supplier_approval_required && !p.supplier_approved_at)} onClick={function(){ receive(p.id); }}><PackageCheck />Mal kabul</Button>}{canEdit && <Button type="button" size="icon" variant="ghost" title="Satınalmayı düzenle" onClick={function(){ openEditPo(p); }}><Pencil /></Button>}</div></TableCell></TableRow>); })}{!pendingList.length && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Bekleyen sipariş yok.</TableCell></TableRow>}</TableBody></Table></div>
    <SupplierAdjustments supplierId={id} />
    <Dialog open={Boolean(editPo)} onOpenChange={function(v){ if (!v && !busy) setEditPo(null); }}><DialogContent className="max-w-lg"><DialogHeader><DialogTitle>Satınalma #{editPo?.doc_no} Düzenle</DialogTitle></DialogHeader><form onSubmit={saveEditPo} className="space-y-3">{editPoLines.length ? editPoLines.map(function(ln, idx){ return (<div key={ln.id} className="grid grid-cols-[1fr_80px_110px] gap-2 items-end"><div><Label className="text-xs">Ürün</Label><Input disabled value={ln.name} /></div><div><Label className="text-xs">Adet</Label><Input type="number" min="1" value={ln.quantity} onChange={function(e){ var v=e.target.value; setEditPoLines(function(prev){ return prev.map(function(x, j){ return j===idx ? {...x, quantity: v} : x; }); }); }} /></div><div><Label className="text-xs">Birim ₺</Label><Input type="number" min="0" step="0.01" value={ln.unit_cost} onChange={function(e){ var v=e.target.value; setEditPoLines(function(prev){ return prev.map(function(x, j){ return j===idx ? {...x, unit_cost: v} : x; }); }); }} /></div></div>); }) : <div><Label>Toplam Tutar (₺)</Label><Input type="number" min="0" step="0.01" value={editPoDirectTotal} onChange={function(e){ setEditPoDirectTotal(e.target.value); }} /></div>}<div><Label>Alış / Fatura Tarihi</Label><Input type="date" value={editPoDate} onChange={function(e){ setEditPoDate(e.target.value); }} /></div><div><Label>Sipariş Notu</Label><Input value={editPoNote} onChange={function(e){ setEditPoNote(e.target.value); }} /></div><DialogFooter className="flex w-full justify-between sm:justify-between"><Button type="button" variant="destructive" disabled={busy} onClick={removeEditPo}>Sil</Button><Button type="submit" disabled={busy}>{busy ? "Kaydediliyor..." : "Değişiklikleri Kaydet"}</Button></DialogFooter></form></DialogContent></Dialog>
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