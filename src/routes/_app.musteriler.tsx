import { StandardFinanceButton } from "@/components/app/StandardFinanceModal";
import { csvCell } from "@/lib/reports";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDate } from "@/lib/format";
import { Select as StatusSelect, SelectContent as StatusContent, SelectItem as StatusItem, SelectTrigger as StatusTrigger, SelectValue as StatusValue } from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { readAllRows, roundMoney, unshippedValue } from "@/lib/order-summary";
import { collectedTotals, inDayRange, type MethodTotals } from "@/lib/customer-collections";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { PinnedList } from "@/components/app/PinnedList";

export const Route = createFileRoute("/_app/musteriler")({
  validateSearch: (s: Record<string, unknown>): { q?: string } => (typeof s["q"] === "string" ? { q: s["q"] } : {}),
  head: () => ({ meta: [
    { title: "Müşteriler — CA MAĞAZA TAKİP" },
    { name: "description", content: "Müşteri kartları, gruplar ve bakiyeler." },
    { property: "og:title", content: "Müşteriler — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Müşteri kartları ve bakiyeler." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Customers,
});

const empty = { full_name: "", phone: "", phone2: "", email: "", address: "", city: "", district: "", country: "", tax_no: "", notes: "", group_id: "" };

function Customers() {
  const { q: initialQ } = Route.useSearch();
  const { hasRole } = useAuth();
  const canWrite = hasRole("sales") || hasRole("accounting");
  const qc = useQueryClient();
  const [activity, setActivity] = useState("active");
  const [q, setQ] = useState(initialQ ?? "");
  const [group, setGroup] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  useEffect(() => setQ(initialQ ?? ""), [initialQ]);

  const groups = useQuery({ queryKey: ["customer_groups"], queryFn: async () => (await supabase.from("customer_groups").select("*").order("name")).data ?? [] });
  const list = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const orders = useQuery({ queryKey: ["customer-open-order-totals"], queryFn: () => readAllRows((start, end) => supabase.from("sales").select("id, customer_id, status, total, created_at, sale_items(quantity, shipped_qty, line_total)").is("archived_at", null).in("doc_type", ["order", "sale"]).not("status", "in", "(cancelled,delivered,completed)").order("id").range(start, end)) });
  const payments = useQuery({ queryKey: ["customer-payment-totals"], queryFn: () => readAllRows((start, end) => supabase.from("payments").select("customer_id,amount,method,created_at,cancelled_at").is("cancelled_at", null).order("id").range(start, end)) });
  const transfers = useQuery({ queryKey: ["finance-transfer-totals"], queryFn: () => readAllRows((start, end) => supabase.from("finance_transfers").select("amount,description,created_at,cancelled_at,source_kind,source_id,target_kind,target_id").is("cancelled_at", null).order("id").range(start, end)) });
  const archivedSales = useQuery({ queryKey: ["customer-archived-sales"], queryFn: () => readAllRows((start, end) => supabase.from("sales").select("id, customer_id, total").not("archived_at", "is", null).in("doc_type", ["order", "sale"]).neq("status", "cancelled").order("id").range(start, end)) }); const accounts = useQuery({ queryKey: ["cash-account-kinds"], queryFn: async () => (await supabase.from("cash_accounts").select("id,kind")).data ?? [] });
  const save = useMutation({
    mutationFn: async () => {
      const payload = { ...form, group_id: form.group_id || null };
      const res = await supabase.from("customers").insert(payload);
      if (res.error) throw res.error;
    },
    onSuccess: () => { toast.success("Müşteri kaydedildi"); setOpen(false); qc.invalidateQueries({ queryKey: ["customers"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const groupName = (id: string | null) => groups.data?.find((g) => g.id === id)?.name ?? "—";
  const term = q.trim().toLocaleLowerCase("tr");
  const codeMap = new Map([...(list.data ?? [])].sort((a,b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()).map((x,i) => [x.id, "120.01." + String(i+1).padStart(3,"0")])); const nextCode = "120.01." + String((list.data ?? []).length + 1).padStart(3, "0"); const rows = (list.data ?? []).filter((c) =>
    (activity === "all" || c.active === (activity === "active")) && (group === "all" || c.group_id === group) &&
    (!term || (codeMap.get(c.id) ?? "").includes(term) || c.full_name.toLocaleLowerCase("tr").includes(term) || (c.phone ?? "").includes(term)));

  function openNew() { setForm(empty); setOpen(true); }
  const visibleIds = new Set(rows.map(c => c.id));
  const accountKinds = new Map((accounts.data ?? []).map(a => [a.id, a.kind]));
  const collections = collectedTotals({ payments: (payments.data ?? []).filter(p => inDayRange(p.created_at, from, to)), transfers: (transfers.data ?? []).filter(t => inDayRange(t.created_at, from, to)), party: "customer", ids: visibleIds, accountKinds });
  const customerTotals = new Map<string, number>();
  let pendingTotal = 0;
  for (const sale of orders.data ?? []) { if (!sale.customer_id || !visibleIds.has(sale.customer_id) || !inDayRange(sale.created_at, from, to)) continue; const items = sale.sale_items ?? []; const rawTotal = items.reduce((a, l) => a + Number(l.line_total ?? 0), 0); const rawOpen = items.reduce((a, l) => a + unshippedValue(l.quantity, l.shipped_qty, l.line_total), 0); const ratio = rawTotal > 0 ? Math.min(1, Math.max(0, rawOpen / rawTotal)) : 1; const open = roundMoney(Number(sale.total ?? 0) * ratio); if (open <= 0) continue; customerTotals.set(sale.customer_id, (customerTotals.get(sale.customer_id) ?? 0) + open); pendingTotal += open; }
  for (const [id, value] of customerTotals) customerTotals.set(id, roundMoney(value));
  pendingTotal = roundMoney(pendingTotal);
  /** Kalan fark = net sipariş (sevk edilmemiş) − bu aralıkta alınan ödeme. */
  const gapTotal = roundMoney(pendingTotal - collections.all.total);
  const totalsLoading = orders.isPending || payments.isPending || transfers.isPending || accounts.isPending || list.isPending;
  const totalsError = orders.isError || payments.isError || transfers.isError || accounts.isError || list.isError;
  const money = (value: number | undefined) => totalsError ? "—" : totalsLoading ? "…" : formatTL(value ?? 0);
  const archivedDeduction = new Map<string, number>(); for (const x of archivedSales.data ?? []) { if (x.customer_id) archivedDeduction.set(x.customer_id, roundMoney((archivedDeduction.get(x.customer_id) ?? 0) + Number(x.total ?? 0))); } const liveBal = (c: any) => roundMoney(Number(c.balance ?? 0) - (archivedDeduction.get(c.id) ?? 0)); const customerPay = (id: string): MethodTotals => collections.byCustomer.get(id) ?? { cash: 0, card: 0, transfer: 0, total: 0 };
  function exportCsv() {
    const head = ["Ad Soyad", "Telefon", "E-posta", "Şehir", "Grup", "Net sipariş", "Alınan ödeme", "Kalan fark", "Nakit", "Kart", "Havale", "Bakiye"];
    const lines = rows.map((c) => { const pay = customerPay(c.id); const pending = customerTotals.get(c.id) ?? 0; return [c.full_name, c.phone, c.email, c.city, groupName(c.group_id), pending, pay.total, roundMoney(pending - pay.total), pay.cash, pay.card, pay.transfer, liveBal(c)].map(csvCell).join(";"); });
    const blob = new Blob(["\uFEFF" + [head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "musteriler.csv"; a.click();
  }
  const f = (k: keyof typeof empty) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <PinnedList header={<>
      <PageHeader title="Müşteriler" description={`${rows.length} kayıt`} actions={<>
        <StandardFinanceButton />
        <Button variant="outline" onClick={exportCsv}><Download />Excel</Button>
        {canWrite && <Button onClick={openNew}><Plus />Yeni Müşteri</Button>}
      </>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <StatusSelect value={activity} onValueChange={setActivity}><StatusTrigger className="w-40"><StatusValue /></StatusTrigger><StatusContent><StatusItem value="active">Aktif cariler</StatusItem><StatusItem value="passive">Pasif cariler</StatusItem><StatusItem value="all">Tüm cariler</StatusItem></StatusContent></StatusSelect>
        <Input className="max-w-xs" placeholder="Ad veya telefon ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Input className="w-40" type="date" aria-label="Başlangıç" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input className="w-40" type="date" aria-label="Bitiş" value={to} onChange={(e) => setTo(e.target.value)} />
        {(from || to) && <Button variant="ghost" onClick={() => { setFrom(""); setTo(""); }}>Tarihi temizle</Button>}
        <Select value={group} onValueChange={setGroup}>
          <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tüm gruplar</SelectItem>
            {groups.data?.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <MoneyTotals values={[
        ["Net sipariş", money(pendingTotal)],
        ["Alınan ödeme", money(collections.all.total)],
        ["Kalan fark", money(gapTotal)],
        ["Nakit", money(collections.all.cash)],
        ["Kart", money(collections.all.card)],
        ["Havale", money(collections.all.transfer)],
      ]} />
      </>}>
      <div className="min-w-0 rounded-lg border bg-card">
        <Table fit className="table-auto">
          <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:whitespace-nowrap [&_th]:bg-card"><TableRow>
            <TableHead>Hesap Kodu</TableHead><TableHead>Ad Soyad</TableHead><TableHead>Telefon</TableHead><TableHead className="hidden md:table-cell">Şehir</TableHead>
            <TableHead className="hidden md:table-cell">Grup</TableHead><TableHead className="text-right">Net sipariş</TableHead><TableHead className="text-right">Alınan ödeme</TableHead>
            <TableHead className="text-right">Kalan fark</TableHead>
            <TableHead className="text-right">Nakit</TableHead><TableHead className="text-right">Kart</TableHead><TableHead className="text-right">Havale</TableHead>
            <TableHead className="text-right">Bakiye</TableHead>
            <TableHead className="hidden lg:table-cell">Kayıt</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={13} className="py-10 text-center text-muted-foreground">{list.isLoading ? "Yükleniyor…" : "Kayıt bulunamadı."}</TableCell></TableRow>}
            {rows.map((c) => { const pay = customerPay(c.id); return (
              <TableRow key={c.id}>
                <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">{codeMap.get(c.id)}</TableCell><TableCell className="whitespace-nowrap font-medium"><Link to="/cari/$id" params={{ id: c.id }} className="hover:underline">{c.full_name}</Link></TableCell>
                <TableCell className="whitespace-nowrap">{c.phone}</TableCell>
                <TableCell className="hidden whitespace-nowrap md:table-cell">{c.city}</TableCell>
                <TableCell className="hidden whitespace-nowrap md:table-cell">{groupName(c.group_id)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{money(customerTotals.get(c.id) ?? 0)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{money(pay.total)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{money(roundMoney((customerTotals.get(c.id) ?? 0) - pay.total))}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{money(pay.cash)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{money(pay.card)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{money(pay.transfer)}</TableCell>
                <TableCell className={`whitespace-nowrap text-right tabular-nums ${Number(liveBal(c)) > 0 ? "text-destructive" : ""}`}>{formatTL(liveBal(c))}</TableCell>
                <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">{formatDate(c.created_at)}</TableCell>
              </TableRow>
            ); })}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>Yeni müşteri ({nextCode})</DialogTitle></DialogHeader>
          <form id="cf" className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div className="space-y-2 sm:col-span-2"><Label>Ad Soyad *</Label><Input required {...f("full_name")} /></div>
            <div className="space-y-2"><Label>Telefon</Label><Input {...f("phone")} /></div>
            <div className="space-y-2"><Label>Telefon 2</Label><Input {...f("phone2")} /></div>
            <div className="space-y-2"><Label>E-posta</Label><Input type="email" {...f("email")} /></div>
            <div className="space-y-2"><Label>Şehir</Label><Input {...f("city")} /></div>
            <div className="space-y-2"><Label>İlçe</Label><Input {...f("district")} /></div>
            <div className="space-y-2"><Label>Ülke</Label><Input {...f("country")} /></div>
            <div className="space-y-2"><Label>Vergi / TC No</Label><Input {...f("tax_no")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Grup</Label>
              <Select value={form.group_id || "none"} onValueChange={(v) => setForm({ ...form, group_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Grupsuz</SelectItem>{groups.data?.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-2 sm:col-span-2"><Label>Adres</Label><Textarea rows={2} {...f("address")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Özel notlar</Label><Textarea rows={2} {...f("notes")} /></div>
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button><Button type="submit" form="cf" disabled={save.isPending}>Kaydet</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </PinnedList>
  );
}
