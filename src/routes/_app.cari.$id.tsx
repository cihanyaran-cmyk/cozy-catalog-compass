import { downloadFormattedExcel } from "@/lib/excel-statement";
import { downloadCsv } from "@/lib/reports";
import { Mail, Download } from "lucide-react";
import { CustomerFinanceEntryButton } from "@/components/app/CustomerFinanceEntryButton";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArchiveButton } from "@/components/app/ArchiveButton";
import { Pencil, Printer, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PaymentForm } from "@/components/app/PaymentForm";
import { PaymentEditButton } from "@/components/app/PaymentEditButton";
import { TransferEditButton, usePartyTransfers } from "@/components/app/TransferEditButton";
import { isRemovedLedgerEntry, transferForEntry } from "@/lib/transfer-history";
import { cleanPartyDescription, customerRefundLabel } from "@/lib/finance-entry";
import { formatTL, formatDateTime } from "@/lib/format";
import { ledgerDocumentLabel, statementLines } from "@/lib/sales";
import { OrderTotal } from "@/components/app/OrderTotal";
import { readAllRows } from "@/lib/order-summary";
import { SaleDetail } from "@/routes/_app.satislar.$id";
import { SaleEditor } from "@/routes/_app.satislar.yeni";

export const Route = createFileRoute("/_app/cari/$id")({
  head: () => ({ meta: [
    { title: "Cari Ekstre — CA MAĞAZA TAKİP" },
    { name: "description", content: "Müşteri cari hesap ekstresi ve tahsilat." },
    { property: "og:title", content: "Cari Ekstre — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Müşteri cari hesap ekstresi." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Statement,
});

const emptyCustomer = { full_name: "", phone: "", phone2: "", email: "", address: "", city: "", district: "", country: "", tax_no: "", notes: "", group_id: "" };

function Statement() {
  const { id } = Route.useParams();
  const { hasRole, roles } = useAuth();
  const canEdit = hasRole("sales") || hasRole("accounting");
  const canDelete = roles.includes("admin");
  const nav = useNavigate();
  const qc = useQueryClient();
  const [archived, setArchived] = useState(false);
  const [detailedPrint, setDetailedPrint] = useState(false);
  
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState(emptyCustomer);
  const [openSale, setOpenSale] = useState<string | null>(null);
  const [editingSale, setEditingSale] = useState(false);
  const transfers = usePartyTransfers("customer", id);
  const c = useQuery({ queryKey: ["customer", id], queryFn: async () => (await supabase.from("customers").select("*").eq("id", id).single()).data });
  const groups = useQuery({ queryKey: ["customer_groups"], queryFn: async () => (await supabase.from("customer_groups").select("*").order("name")).data ?? [] });
  const saveCustomer = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("customers").update({ ...form, group_id: form.group_id || null }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Müşteri kartı güncellendi"); setEditOpen(false); qc.invalidateQueries({ queryKey: ["customer", id] }); qc.invalidateQueries({ queryKey: ["customers"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const field = (k: keyof typeof emptyCustomer) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });
  function openCustomer() {
    const current = c.data;
    if (!current) return;
    setForm({ full_name: current.full_name, phone: current.phone ?? "", phone2: current.phone2 ?? "", email: current.email ?? "", address: current.address ?? "", city: current.city ?? "", district: current.district ?? "", country: current.country ?? "", tax_no: current.tax_no ?? "", notes: current.notes ?? "", group_id: current.group_id ?? "" });
    setEditOpen(true);
  }
  function openDocument(saleId: string) { setEditingSale(false); setOpenSale(saleId); }
  async function toggleActive(active: boolean) {
    const { error } = await supabase.from("customers").update({ active }).eq("id", id);
    if (error) toast.error(error.message); else { toast.success(active ? "Cari aktif yapıldı" : "Cari pasif yapıldı"); await qc.invalidateQueries(); }
  }
  async function removeCustomer() {
    const name = c.data?.full_name ?? "Müşteri";
    if (!confirm(`${name} silinsin mi?`)) return;
    const { error } = await supabase.from("customers").delete().eq("id", id);
    if (error) toast.error(error.message); else { toast.success("Müşteri silindi"); await nav({ to: "/musteriler" }); }
  }
  const led = useQuery({ queryKey: ["ledger", id], queryFn: async () => (await supabase.from("customer_ledger").select("*").eq("customer_id", id).order("created_at")).data ?? [] });
  const sales = useQuery({ queryKey: ["cust-sales", id], queryFn: () => readAllRows((from, to) => supabase.from("sales").select("id,doc_no,doc_type,status,total,notes,created_at,archived_at").eq("customer_id", id).order("created_at", { ascending: false }).order("id").range(from, to)) });
  const visibleSales = (sales.data ?? []).filter(s => Boolean(s.archived_at) === archived);
  const activeSales = (sales.data ?? []).filter(s => !s.archived_at); const saleType = new Map(activeSales.map(s => [s.id, s.doc_type])); const allSales = sales.data ?? []; const saleIds = allSales.map(s => s.id); const docNoToId = new Map(allSales.map(s => [String(s.doc_no), s.id])); const getSid = (r: any) => r.sale_id || docNoToId.get(((r.description ?? "").match(/#(\d+)/) || [])[1] || "") || null; const saleItems = useQuery({ queryKey: ["cust-sale-items", id, saleIds.length], enabled: saleIds.length > 0, queryFn: async () => (await supabase.from("sale_items").select("*").in("sale_id", saleIds)).data ?? [] }); const prodMap = useQuery({ queryKey: ["cust-prod-map"], queryFn: async () => new Map(((await supabase.from("products").select("id,name")).data ?? []).map((p: any) => [p.id, p.name])) });
  const pays = useQuery({ queryKey: ["cust-pays", id], queryFn: async () => (await supabase.from("payments").select("id,amount,note,created_at,cancelled_at").eq("customer_id", id)).data ?? [] });
  const payMap = new Map(pays.data?.filter(p => !p.cancelled_at).map((p) => [p.id, p]));
  const cashAccounts = useQuery({ queryKey: ["cash_accounts"], queryFn: async () => (await supabase.from("cash_accounts").select("id,name,kind")).data ?? [] });
  const cashAccountMap = new Map((cashAccounts.data ?? []).map((a) => [a.id, a]));
  /** Kasadan müşteriye yapılan iadenin etiketi: hesap türü + banka/kasa adı + açıklama. */
  const refundLabel = (r: { description?: string | null }): string | null => {
    const transfer = transferForEntry(transfers.data ?? [], r.description ?? null);
    if (!transfer) return null;
    const cashId = transfer.source_kind === "cash" ? transfer.source_id : transfer.target_kind === "cash" ? transfer.target_id : "";
    return customerRefundLabel(transfer, cashId ? cashAccountMap.get(cashId) : null);
  };
  const shown = new Set<string>();
  const saleDateOverrides = new Map<string, string>();
  for (const sItem of sales.data ?? []) { const sm = String((sItem as any).notes || "").match(/\[TARİH:(\d{4}-\d{2}-\d{2})\]/); if (sm && sm.at(1)) saleDateOverrides.set(sItem.id, sm.at(1) + "T12:00:00+03:00"); }
  for (var li = 0; li < (led.data ?? []).length; li++) { var ld = String((led.data ?? []).at(li)?.description || ""); var sIdx = ld.indexOf("[SALE_DATE:"); if (sIdx !== -1) { var sEnd = ld.indexOf("]", sIdx); if (sEnd !== -1) { var sp = ld.slice(sIdx + 11, sEnd).split(":"); if (sp.length === 2) saleDateOverrides.set(sp.at(0) || "", (sp.at(1) || "") + "T12:00:00+03:00"); } } }
  
  const rows = statementLines((led.data ?? []).filter(l => !(sales.isSuccess && l.sale_id && !saleType.has(l.sale_id)) && String(l.description || "").indexOf("[SALE_DATE") === -1 && !isRemovedLedgerEntry(l.description, Boolean(l.payment_id && pays.data?.some(p => p.id === l.payment_id && p.cancelled_at)), transfers.data ?? [])).map(l => { const sid = getSid(l); const ov = (l.payment_id && payMap.get(l.payment_id)?.created_at) || (sid ? saleDateOverrides.get(sid) : undefined); return ov ? { ...l, created_at: ov } : l; }).sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime()));
  const cu = c.data; const lastRow = rows[rows.length - 1]; const liveBalance = lastRow ? lastRow.run : Number(cu?.balance ?? 0);
  if (!cu) return <p className="text-muted-foreground">Yükleniyor…</p>;
  const cleanDesc = function(raw: string) { return cleanPartyDescription(raw); };
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <Link to="/musteriler" className="text-sm text-muted-foreground hover:text-foreground">← Müşteriler</Link>
        <div className="flex items-center gap-2"><CustomerFinanceEntryButton customerId={id} customerName={cu.full_name} /><Button variant="outline" onClick={() => { setDetailedPrint(false); setTimeout(() => window.print(), 100); }}><Printer />Ekstre yazdır</Button><Button variant="outline" onClick={() => { setDetailedPrint(true); setTimeout(() => window.print(), 450); }}><Printer />Ayrıntılı ekstre yazdır</Button><Button variant="outline" onClick={() => downloadFormattedExcel(cu.full_name + "_ekstre.xls", "Cari Ekstre", cu.full_name, [cu.phone, cu.city].filter(Boolean).join(" · "), formatTL(liveBalance), ["Tarih", "Açıklama", "Borç", "Alacak", "Bakiye"], rows.map(r => [formatDateTime(r.created_at), r.sale_id ? ledgerDocumentLabel(r.description ?? "", saleType.get(r.sale_id)) : (r.payment_id && payMap.get(r.payment_id)?.note && (String(payMap.get(r.payment_id)?.note).startsWith("Alacak Dekontu") || String(payMap.get(r.payment_id)?.note).startsWith("Masraf (")) ? String(payMap.get(r.payment_id)?.note) : refundLabel(r) ?? (r.description ?? "")), r.entry_type === "debit" ? formatTL(r.amount) : "", r.entry_type === "credit" ? formatTL(r.amount) : "", formatTL(r.run)]))}><Download />Excel</Button><Button variant="outline" onClick={() => { const exp: any[] = []; rows.forEach(r => { exp.push([formatDateTime(r.created_at), r.sale_id ? ledgerDocumentLabel(r.description ?? "", saleType.get(r.sale_id)) : (r.payment_id && payMap.get(r.payment_id)?.note && (String(payMap.get(r.payment_id)?.note).startsWith("Alacak Dekontu") || String(payMap.get(r.payment_id)?.note).startsWith("Masraf (")) ? String(payMap.get(r.payment_id)?.note) : refundLabel(r) ?? (r.description ?? "")), r.entry_type === "debit" ? formatTL(r.amount) : "", r.entry_type === "credit" ? formatTL(r.amount) : "", formatTL(r.run)]); const sid = getSid(r); if (sid) (saleItems.data ?? []).filter((x: any) => x.sale_id === sid).forEach((it: any) => { const nm = prodMap.data?.get(it.product_id) || it.description || "Ürün"; const ex = it.description && it.description !== nm ? " - " + it.description : ""; const tot = it.total ?? Number(it.quantity) * Number(it.unit_price); exp.push(["", "  • " + nm + ex + " - " + it.quantity + " Adet × " + formatTL(it.unit_price), "", "", ""]); }); }); downloadFormattedExcel(cu.full_name + "_detayli_ekstre.xls", "Ayrıntılı Cari Ekstre", cu.full_name, [cu.phone, cu.city].filter(Boolean).join(" · "), formatTL(liveBalance), ["Tarih", "Açıklama", "Borç", "Alacak", "Bakiye"], exp); }}><Download />Detaylı Excel</Button></div>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-3xl font-semibold">{cu.full_name}</h1>
          {canEdit && <label className="inline-flex items-center gap-2 text-sm"><Switch aria-label={`${cu.full_name} aktif`} checked={cu.active} onCheckedChange={v => toggleActive(v)} />{cu.active ? "Aktif" : "Pasif"}</label>}
          {canEdit && <Button variant="outline" size="sm" onClick={openCustomer}><Pencil />Kartı düzenle</Button>}
          {canDelete && <Button variant="outline" size="sm" onClick={removeCustomer}><Trash2 />Sil</Button>}</div>
          <p className="text-sm text-muted-foreground">{[cu.phone, cu.phone2, cu.email, [cu.district, cu.city, cu.country].filter(Boolean).join(" / ")].filter(Boolean).join(" · ")}</p>
          {cu.notes && <p className="mt-1 text-sm">{cu.notes}</p>}</div>
        <div className="text-right"><div className="text-sm text-muted-foreground">Bakiye</div>
          <div className={`font-display text-3xl font-semibold ${liveBalance > 0 ? "text-destructive" : "text-success"}`}>{formatTL(liveBalance)}</div>
          <div className="text-xs text-muted-foreground">{liveBalance > 0 ? "Müşteri borçlu" : liveBalance < 0 ? "Müşteri alacaklı" : "Hesap kapalı"}</div></div>
      </div>
      
      <div className="rounded-lg border bg-card"><Table>
        <TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Borç</TableHead><TableHead className="text-right">Alacak</TableHead><TableHead className="text-right">Bakiye</TableHead></TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">Hareket yok.</TableCell></TableRow>}
          {rows.map((r) => (
            <TableRow key={r.id}><TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.created_at)}</TableCell>
              <TableCell>{r.sale_id ? <button type="button" className="hover:underline" onClick={() => openDocument(r.sale_id!)}>{cleanDesc(ledgerDocumentLabel(r.description ?? "", saleType.get(r.sale_id)))}</button> : cleanDesc((r.payment_id && payMap.get(r.payment_id)?.note && (String(payMap.get(r.payment_id)?.note).startsWith("Alacak Dekontu") || String(payMap.get(r.payment_id)?.note).startsWith("Masraf (")) ? String(payMap.get(r.payment_id)?.note) : (r.payment_id && payMap.get(r.payment_id)?.note && (String(payMap.get(r.payment_id)?.note).startsWith("Alacak Dekontu") || String(payMap.get(r.payment_id)?.note).startsWith("Masraf (")) ? String(payMap.get(r.payment_id)?.note) : refundLabel(r) ?? (r.description ?? ""))))}{(() => { const sid = getSid(r); if (!detailedPrint || !sid) return null; const list = (saleItems.data ?? []).filter((it: any) => it.sale_id === sid); if (!list.length) return null; return <ul className="mt-1.5 space-y-1 border-l-2 border-primary/30 pl-3 text-xs text-muted-foreground">{list.map((it: any, idx: number) => { const nm = prodMap.data?.get(it.product_id) || it.description || "Ürün"; const ex = it.description && it.description !== nm ? ` - ${it.description}` : ""; const tot = it.total ?? Number(it.quantity) * Number(it.unit_price); return <li key={idx}>• <strong>{nm}</strong>{ex} - {it.quantity} Adet × {formatTL(it.unit_price)} = <strong>{formatTL(tot)}</strong></li>; })}</ul>; })()}{(() => { const transfer = transferForEntry(transfers.data ?? [], r.description); return transfer ? <TransferEditButton transfer={transfer} /> : null; })()}{(() => { const p = r.payment_id ? payMap.get(r.payment_id) : undefined; if (!p || shown.has(p.id)) return null; shown.add(p.id); return <PaymentEditButton kind="customer" id={p.id} amount={Number(p.amount)} createdAt={p.created_at} />; })()}</TableCell>
              <TableCell className="text-right">{r.entry_type === "debit" ? formatTL(r.amount) : ""}</TableCell>
              <TableCell className="text-right">{r.entry_type === "credit" ? formatTL(r.amount) : ""}</TableCell>
              <TableCell className="text-right font-medium">{formatTL(r.run)}</TableCell></TableRow>))}
        </TableBody></Table></div>
      <div className="print:hidden">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-xl font-semibold">Teklif / sipariş / satış</h2><Button variant="outline" onClick={() => setArchived(!archived)}>{archived ? "Güncel belgeler" : "Arşiv"}</Button></div>
        <OrderTotal rows={visibleSales.filter(s => s.doc_type !== "quote")} label="Sipariş / satış toplamı" loading={sales.isPending} error={sales.isError} />
        <OrderTotal rows={visibleSales.filter(s => s.doc_type === "quote")} label="Teklif toplamı" loading={sales.isPending} error={sales.isError} />
        <div className="divide-y rounded-lg border bg-card text-sm">
          {visibleSales.length === 0 && <p className="p-4 text-muted-foreground">Belge yok.</p>}
          {visibleSales.map((s) => <div key={s.id} className="flex items-center gap-2 pr-2"><button type="button" onClick={() => openDocument(s.id)} className="flex flex-1 flex-wrap justify-between gap-2 p-3 text-left hover:bg-muted">
            <span>#{s.doc_no} · {s.doc_type === "quote" ? "Teklif" : s.doc_type === "order" ? "Sipariş" : "Satış"}</span><span>{formatTL(s.total)} · {formatDateTime(saleDateOverrides.get(s.id) || s.created_at)}</span></button><Button type="button" size="icon" variant="ghost" title="Belgeyi düzenle" onClick={() => { setOpenSale(s.id); setEditingSale(true); }}><Pencil className="h-4 w-4" /></Button><ArchiveButton kind="sale" id={s.id} archived={Boolean(s.archived_at)} /></div>)}
        </div>
      </div>
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>Müşteri kartını düzenle</DialogTitle></DialogHeader>
          <form id="cari-customer" className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); saveCustomer.mutate(); }}>
            <div className="space-y-2 sm:col-span-2"><Label>Ad Soyad *</Label><Input required {...field("full_name")} /></div>
            <div className="space-y-2"><Label>Telefon</Label><Input {...field("phone")} /></div>
            <div className="space-y-2"><Label>Telefon 2</Label><Input {...field("phone2")} /></div>
            <div className="space-y-2"><Label>E-posta</Label><Input type="email" {...field("email")} /></div>
            <div className="space-y-2"><Label>Şehir</Label><Input {...field("city")} /></div>
            <div className="space-y-2"><Label>İlçe</Label><Input {...field("district")} /></div>
            <div className="space-y-2"><Label>Ülke</Label><Input {...field("country")} /></div>
            <div className="space-y-2"><Label>Vergi / TC No</Label><Input {...field("tax_no")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Grup</Label>
              <Select value={form.group_id || "none"} onValueChange={(v) => setForm({ ...form, group_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Grupsuz</SelectItem>{groups.data?.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-2 sm:col-span-2"><Label>Adres</Label><Textarea rows={2} {...field("address")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Özel notlar</Label><Textarea rows={2} {...field("notes")} /></div>
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setEditOpen(false)}>Vazgeç</Button><Button type="submit" form="cari-customer" disabled={saveCustomer.isPending}>Kaydet</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={openSale !== null} onOpenChange={(v) => { if (!v) { setOpenSale(null); setEditingSale(false); } }}>
        <DialogContent className="max-h-[92vh] w-[calc(100%-1rem)] max-w-6xl overflow-y-auto">
          <DialogHeader><DialogTitle>{editingSale ? "Belgeyi düzenle" : "Ayrıntılı ekstre"}</DialogTitle></DialogHeader>
          {openSale && (editingSale
            ? <SaleEditor editId={openSale} onSaved={() => { setEditingSale(false); qc.invalidateQueries(); }} onCancel={() => setEditingSale(false)} />
            : <SaleDetail saleId={openSale} embedded onEdit={() => setEditingSale(true)} />)}
        </DialogContent>
      </Dialog>
    </div>
  );
}
