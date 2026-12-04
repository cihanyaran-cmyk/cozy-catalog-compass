import { StandardFinanceButton } from "@/components/app/StandardFinanceModal";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL } from "@/lib/format";
import { Select as StatusSelect, SelectContent as StatusContent, SelectItem as StatusItem, SelectTrigger as StatusTrigger, SelectValue as StatusValue } from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { SupplierOrderFilter } from "@/components/app/SupplierOrderFilter";
import { orderTotal, purchaseMatches, readAllRows, roundMoney, totalsByParty } from "@/lib/order-summary";
import { channelOf, collectedTotals, inDayRange, type MethodTotals } from "@/lib/customer-collections";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { PinnedList } from "@/components/app/PinnedList";

export const Route = createFileRoute("/_app/tedarikciler")({
  head: () => ({ meta: [
    { title: "Tedarikçiler — CA MAĞAZA TAKİP" },
    { name: "description", content: "Tedarikçi kartları ve borç durumu." },
    { property: "og:title", content: "Tedarikçiler — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Tedarikçi kartları." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Suppliers,
});

const empty = { name: "", contact_name: "", phone: "", email: "", address: "", tax_no: "", notes: "" };

function Suppliers() {
  const { hasRole } = useAuth();
  const canWrite = hasRole("accounting") || hasRole("warehouse");
  const qc = useQueryClient();
  const [activity, setActivity] = useState("active");
  const [orderFilter, setOrderFilter] = useState("all");
  const [debtFilter, setDebtFilter] = useState("all");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const list = useQuery({ queryKey: ["suppliers"], queryFn: async () => (await supabase.from("suppliers").select("*").order("name")).data ?? [] });
  const orders = useQuery({ queryKey: ["supplier-order-totals"], queryFn: () => readAllRows((start, end) => supabase.from("purchase_orders").select("id,doc_no,supplier_id,total,status,created_at,archived_at,supplier_approval_required,supplier_approved_at,production_orders(state,sale_id,sales(doc_type,status,archived_at))").neq("doc_no", 5066).is("archived_at", null).order("id").range(start, end)) });
  const payments = useQuery({ queryKey: ["supplier-payment-totals"], queryFn: () => readAllRows((start, end) => supabase.from("supplier_payments").select("supplier_id,amount,note,account_id,created_at,cancelled_at").is("cancelled_at", null).order("id").range(start, end)) });
  const cashMoves = useQuery({ queryKey: ["supplier-cash-moves"], queryFn: () => readAllRows((start, end) => supabase.from("cash_movements").select("id,supplier_id,account_id,amount,direction,category,description,ref_type,created_at,cancelled_at").is("cancelled_at", null).not("supplier_id", "is", null).order("id").range(start, end)) });const transfers = useQuery({ queryKey: ["finance-transfer-totals"], queryFn: () => readAllRows((start, end) => supabase.from("finance_transfers").select("amount,description,created_at,cancelled_at,source_kind,source_id,target_kind,target_id").is("cancelled_at", null).order("id").range(start, end)) });
  const adjustments = useQuery({ queryKey: ["supplier-all-adjustments"], queryFn: () => readAllRows((start, end) => supabase.from("supplier_balance_adjustments").select("id,supplier_id,amount,direction,description,created_at").order("id").range(start, end)) }); const accounts = useQuery({ queryKey: ["cash-account-kinds"], queryFn: async () => (await supabase.from("cash_accounts").select("id,kind")).data ?? [] });
  const poItems = useQuery({ queryKey: ["all-po-items"], queryFn: () => readAllRows((s, e) => supabase.from("purchase_items").select("purchase_id,quantity,unit_cost").order("id").range(s, e)) });
  const mergedOrders = (orders.data ?? []).map(function(row){ if (Number(row.total) === 0) { var sum = (poItems.data ?? []).filter(function(x){ return x.purchase_id === row.id; }).reduce(function(a, x){ return a + (Number(x.quantity) || 0) * (Number(x.unit_cost) || 0); }, 0); if (sum !== 0) return { ...row, total: sum }; } return row; });
  const filteredOrders = mergedOrders.filter(p => purchaseMatches(p, orderFilter));
  const save = useMutation({
    mutationFn: async () => {
      const r = await supabase.from("suppliers").insert(form);
      if (r.error) throw r.error;
    },
    onSuccess: () => { toast.success("Tedarikçi kaydedildi"); setOpen(false); qc.invalidateQueries({ queryKey: ["suppliers"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const f = (k: keyof typeof empty) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });
  const term = q.trim().toLocaleLowerCase("tr");
  const codeMap = new Map([...(list.data ?? [])].sort((a,b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()).map((x,i) => [x.id, "320.01." + String(i+1).padStart(3,"0")])); const nextCode = "320.01." + String((list.data ?? []).length + 1).padStart(3, "0"); const rows = (list.data ?? []).filter((s) =>
    (activity === "all" || s.active === (activity === "active")) &&
    (!term || (codeMap.get(s.id) ?? "").includes(term) || s.name.toLocaleLowerCase("tr").includes(term) || (s.contact_name ?? "").toLocaleLowerCase("tr").includes(term) ||
      (s.phone ?? "").includes(term) || (s.email ?? "").toLocaleLowerCase("tr").includes(term) || (s.tax_no ?? "").includes(term)) &&
    (orderFilter === "all" || filteredOrders.some(p => p.supplier_id === s.id))).sort((a,b) => (codeMap.get(a.id) ?? "").localeCompare(codeMap.get(b.id) ?? ""));
  const visibleIds = new Set(rows.map(s => s.id));
  const accountKinds = new Map((accounts.data ?? []).map(a => [a.id, a.kind]));
  const datedOrders = filteredOrders.filter(p => p.doc_no !== 5066 && !p.archived_at && p.supplier_id && visibleIds.has(p.supplier_id) && inDayRange(p.created_at, from, to));
  const supplierOrderTotals = totalsByParty(datedOrders, p => p.supplier_id);const deliveredOrders = mergedOrders.filter(p => p.supplier_id && visibleIds.has(p.supplier_id) && (["received","delivered","completed"].includes(p.status) || Boolean(p.production_orders?.sales && !p.production_orders.sales.archived_at && (p.production_orders.sales.doc_type === "sale" || ["delivered","completed"].includes(p.production_orders.sales.status)))));const allOrderTotals = totalsByParty(deliveredOrders, p => p.supplier_id);const datedDeliveredTotals = totalsByParty(deliveredOrders.filter(p => inDayRange(p.created_at, from, to)), p => p.supplier_id);
  const collections = collectedTotals({
    payments: [...(payments.data ?? []).filter(p => inDayRange(p.created_at, from, to)).map(p => ({ customer_id: p.supplier_id, amount: p.amount, method: channelOf(p.note ?? "", accountKinds.get(p.account_id)), created_at: p.created_at, cancelled_at: p.cancelled_at })), ...(cashMoves.data ?? []).filter(m => m.direction === "out" && m.ref_type !== "supplier_payment" && m.ref_type !== "virman_internal" && inDayRange(m.created_at, from, to)).map(m => ({ customer_id: m.supplier_id, amount: m.amount, method: channelOf(`${m.category ?? ""} ${m.description ?? ""}`, accountKinds.get(m.account_id)), created_at: m.created_at, cancelled_at: m.cancelled_at }))],
    transfers: (transfers.data ?? []).filter(t => inDayRange(t.created_at, from, to)),
    party: "supplier", ids: visibleIds, accountKinds,
  });
  const totalsLoading = orders.isPending || payments.isPending || transfers.isPending || accounts.isPending || list.isPending;
  const totalsError = orders.isError || payments.isError || transfers.isError || accounts.isError || list.isError;
  const money = (value: number | undefined) => totalsError ? "—" : totalsLoading ? "…" : formatTL(value ?? 0);
  const adjNet = new Map<string, number>(); const adjDated = new Map<string, number>(); for (const a of adjustments.data ?? []) { if (!a.supplier_id || (a.description ?? "").includes("Virman") || (a.description ?? "").startsWith("Belge düzeltmesi")) continue; const d = a.direction === "increase" ? Number(a.amount) : -Number(a.amount); adjNet.set(a.supplier_id, (adjNet.get(a.supplier_id) ?? 0) + d); if (inDayRange(a.created_at, from, to)) adjDated.set(a.supplier_id, (adjDated.get(a.supplier_id) ?? 0) + d); } const supplierPay = (id: string): MethodTotals => collections.byCustomer.get(id) ?? { cash: 0, card: 0, transfer: 0, total: 0 };
  /**
   * Tedarikçi başına net borç: teslim alınan alış + manuel düzeltme − ödenen.
   * Pozitif değer bizim borcumuz, negatif değer avans / alacağımızdır.
   */
  const debtOf = (id: string) => roundMoney((from || to)
    ? (datedDeliveredTotals.get(id) ?? 0) + (adjDated.get(id) ?? 0) - supplierPay(id).total
    : (allOrderTotals.get(id) ?? 0) + (adjNet.get(id) ?? 0) - supplierPay(id).total);
  const debtRows = rows.filter((s) => {
    const debt = debtOf(s.id);
    if (debtFilter === "owed") return debt > 0;
    if (debtFilter === "credit") return debt < 0;
    if (debtFilter === "clear") return debt === 0;
    return true;
  });
  const debtTotal = roundMoney(debtRows.reduce((sum, s) => sum + Math.max(0, debtOf(s.id)), 0));
  const creditTotal = roundMoney(debtRows.reduce((sum, s) => sum + Math.min(0, debtOf(s.id)), 0));
  const owedCount = debtRows.filter((s) => debtOf(s.id) > 0).length;

  return (
    <PinnedList header={<>
      <PageHeader title="Tedarikçiler" description={`${debtRows.length} tedarikçi`} actions={<><StandardFinanceButton />{canWrite && <Button onClick={() => { setForm(empty); setOpen(true); }}><Plus />Yeni Tedarikçi</Button>}</>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <StatusSelect value={activity} onValueChange={setActivity}><StatusTrigger className="w-40"><StatusValue /></StatusTrigger><StatusContent><StatusItem value="active">Aktif cariler</StatusItem><StatusItem value="passive">Pasif cariler</StatusItem><StatusItem value="all">Tüm cariler</StatusItem></StatusContent></StatusSelect>
        <SupplierOrderFilter value={orderFilter} onChange={setOrderFilter} />
        <StatusSelect value={debtFilter} onValueChange={setDebtFilter}><StatusTrigger className="w-44"><StatusValue /></StatusTrigger><StatusContent><StatusItem value="all">Tüm borç durumları</StatusItem><StatusItem value="owed">Borçlu olduklarımız</StatusItem><StatusItem value="credit">Alacaklı olduklarımız</StatusItem><StatusItem value="clear">Kapalı hesaplar</StatusItem></StatusContent></StatusSelect>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="w-full max-w-xs pl-9" placeholder="Firma, yetkili, telefon, e-posta veya vergi no ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {term && <Button variant="ghost" size="sm" onClick={() => setQ("")}>Aramayı temizle</Button>}
        <Input className="w-40" type="date" aria-label="Başlangıç" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input className="w-40" type="date" aria-label="Bitiş" value={to} onChange={(e) => setTo(e.target.value)} />
        {(from || to) && <Button variant="ghost" onClick={() => { setFrom(""); setTo(""); }}>Tarihi temizle</Button>}
      </div>
      <MoneyTotals values={[
        ["Sipariş toplamı", money(orderTotal(datedOrders))],
        ["Ödeme toplamı", money(collections.all.total)],
        ["Nakit", money(collections.all.cash)],
        ["Kart", money(collections.all.card)],
        ["Havale", money(collections.all.transfer)],
        ["Net borcumuz", money(debtTotal)],
        ["Alacağımız (avans)", money(Math.abs(creditTotal))],
        ["Borçlu tedarikçi", totalsError ? "—" : totalsLoading ? "…" : String(owedCount)],
      ]} />
      </>}>
      <div className="min-w-0 rounded-lg border bg-card"><Table fit className="table-auto">
        <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:whitespace-nowrap [&_th]:bg-card"><TableRow><TableHead>Hesap Kodu</TableHead><TableHead>Firma</TableHead><TableHead>Yetkili</TableHead><TableHead>Telefon</TableHead><TableHead className="text-right">Sipariş</TableHead><TableHead className="text-right">Ödeme</TableHead><TableHead className="text-right">Nakit</TableHead><TableHead className="text-right">Kart</TableHead><TableHead className="text-right">Havale</TableHead><TableHead className="text-right">Borcumuz</TableHead></TableRow></TableHeader>
        <TableBody>
          {debtRows.length === 0 && <TableRow><TableCell colSpan={10} className="py-10 text-center text-muted-foreground">{orders.isPending || list.isPending ? "Yükleniyor…" : "Seçiminizle eşleşen tedarikçi bulunamadı."}</TableCell></TableRow>}
          {debtRows.map((s) => { const pay = supplierPay(s.id); const netDebt = debtOf(s.id); return (
            <TableRow key={s.id}><TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">{codeMap.get(s.id)}</TableCell><TableCell className="whitespace-nowrap font-medium"><Link to="/tedarikci-cari/$id" params={{ id: s.id }} className="text-primary hover:underline">{s.name}</Link></TableCell><TableCell className="whitespace-nowrap">{s.contact_name}</TableCell><TableCell className="whitespace-nowrap">{s.phone}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{money(supplierOrderTotals.get(s.id) ?? 0)}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{money(pay.total)}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{money(pay.cash)}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{money(pay.card)}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{money(pay.transfer)}</TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{money(netDebt)}</TableCell></TableRow>); })}
        </TableBody></Table></div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>Yeni tedarikçi ({nextCode})</DialogTitle></DialogHeader>
          <form id="sf" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div className="space-y-2 sm:col-span-2"><Label>Firma adı *</Label><Input required {...f("name")} /></div>
            <div className="space-y-2"><Label>Yetkili</Label><Input {...f("contact_name")} /></div>
            <div className="space-y-2"><Label>Telefon</Label><Input {...f("phone")} /></div>
            <div className="space-y-2"><Label>E-posta</Label><Input type="email" {...f("email")} /></div>
            <div className="space-y-2"><Label>Vergi No</Label><Input {...f("tax_no")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Adres</Label><Textarea rows={2} {...f("address")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Notlar</Label><Textarea rows={2} {...f("notes")} /></div>
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button><Button type="submit" form="sf" disabled={save.isPending}>Kaydet</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </PinnedList>
  );
}
