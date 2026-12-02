import { AccountSearch } from "@/components/app/AccountSearch";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Wallet, FileText, ArrowDownLeft, ArrowUpRight, Plus, Pencil, Trash2, Search, X, Printer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import { CASH_ACCOUNT_LABELS, expenseCategoryNames, movementMatches, validCashAmount } from "@/lib/cash-workspace";
import { formatTL, formatDate, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Movement = Tables<"cash_movements">;
const todayStr = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
const emptyForm = { mode: "in", account_id: "", direction: "in", category: "Tahsilat", amount: "", description: "", supplier_id: "none", customer_id: "none", source_kind: "cash", source_id: "", target_kind: "cash", target_id: "", party_kind: "customer", party_id: "", due_date: "", document_no: "", date: todayStr() };
const sections = [
  { key: "bank", label: "Banka", icon: Landmark },
  { key: "cash", label: "Kasa", icon: Wallet },
  { key: "instruments", label: "Çek / Senet", icon: FileText },
  { key: "in", label: "Girenler", icon: ArrowDownLeft },
  { key: "out", label: "Çıkanlar", icon: ArrowUpRight },
];

export function CashWorkspace() {
  const qc = useQueryClient();
  const canWrite = useAuth().hasRole("accounting");
  const [section, setSection] = useState("bank");
  const [accountFilter, setAccountFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [onlyPartyMoves, setOnlyPartyMoves] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [accountForm, setAccountForm] = useState({ name: "", kind: "cash" });
  const [categoryName, setCategoryName] = useState("");
  const [editing, setEditing] = useState<Movement | null>(null);
  const [deleting, setDeleting] = useState<Movement | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);

  const accounts = useQuery({ queryKey: ["cash_accounts"], queryFn: async () => {
    const { data, error } = await supabase.from("cash_accounts").select("*").order("name");
    if (error) throw error; return data ?? [];
  } });
  const transfers = useQuery({ queryKey: ["finance_transfers", "workspace"], queryFn: async () => (await supabase.from("finance_transfers").select("id,source_kind,source_id,target_kind,target_id,amount,description,created_at").is("cancelled_at", null).order("created_at", { ascending: false }).limit(1000)).data ?? [] });
  const customers = useQuery({ queryKey: ["finance-customers"], queryFn: async () => (await supabase.from("customers").select("id,full_name,balance,active").order("full_name")).data ?? [] });
  const suppliers = useQuery({ queryKey: ["finance-suppliers"], queryFn: async () => {
    const { data, error } = await supabase.from("suppliers").select("id,name,active").order("name");
    if (error) throw error; return data ?? [];
  } });
  const categories = useQuery({ queryKey: ["expense-categories"], queryFn: async () => {
    const { data, error } = await supabase.from("expense_categories").select("name").order("name");
    if (error) throw error; return data ?? [];
  } });
  const custPayments = useQuery({ queryKey: ["payments", "workspace"], queryFn: async () => (await supabase.from("payments").select("id,customer_id,amount,note,created_at").is("cancelled_at", null).order("created_at", { ascending: false }).limit(1000)).data ?? [] });
  const moves = useQuery({ queryKey: ["cash_movements", "workspace"], queryFn: async () => {
    const result: Movement[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("cash_movements").select("*").is("cancelled_at", null).order("created_at", { ascending: false }).order("id").range(offset, offset + 999);
      if (error) throw error; result.push(...(data ?? [])); if (!data || data.length < 1000) break;
    }
    return result;
  } });
  const accountMap = new Map(accounts.data?.map(a => [a.id, a]));
  const supplierMap = new Map(suppliers.data?.map(s => [s.id, s.name]));
  const customerMap = new Map(customers.data?.map(c => [c.id, c.full_name]));

  const partyNameForMove = (m: Movement) => {
    if (m.supplier_id) return supplierMap.get(m.supplier_id) || "—";
    const desc = String(m.description || "");
    const mTime = new Date(m.created_at || 0).getTime();
    const tr = (transfers.data ?? []).find((t: any) => desc.includes(t.id) || (m.ref_id && t.id === m.ref_id) || (Number(t.amount) === Number(m.amount) && Math.floor(Math.abs(new Date(t.created_at || 0).getTime() - mTime) / 86400000) === 0 && (t.source_kind === "customer" || t.target_kind === "customer")));
    if (tr) {
      if (tr.source_kind === "customer") return customerMap.get(tr.source_id) || "—";
      if (tr.target_kind === "customer") return customerMap.get(tr.target_id) || "—";
      if (tr.source_kind === "supplier") return supplierMap.get(tr.source_id) || "—";
      if (tr.target_kind === "supplier") return supplierMap.get(tr.target_id) || "—";
    }
    if (m.direction === "in") {
      const py = (custPayments.data ?? []).find((p: any) => (m.ref_id && p.id === m.ref_id) || (Number(p.amount) === Number(m.amount) && Math.floor(Math.abs(new Date(p.created_at || 0).getTime() - mTime) / 86400000) === 0));
      if (py?.customer_id) return customerMap.get(py.customer_id) || "—";
    }
    const matchedCust = (customers.data ?? []).find(c => c.full_name && desc.toLocaleLowerCase("tr-TR").includes(c.full_name.toLocaleLowerCase("tr-TR")));
    return matchedCust ? matchedCust.full_name : "—";
  };

  const cleanMoveDesc = (raw: string | null) => {
    const txt = String(raw || "");
    if (txt.startsWith("Virman ") || txt.startsWith("Virman düzeltmesi")) {
      let sep = txt.indexOf(" — ");
      if (sep === -1) sep = txt.indexOf(" - ");
      if (sep !== -1) {
        const body = txt.slice(sep + 3);
        if (body.startsWith("Giden Havale") || body.startsWith("Gelen Havale") || body.startsWith("Nakit") || body.startsWith("Borç Dekontu") || body.startsWith("Alacak Dekontu")) return body;
        if (txt.startsWith("Virman ") && sep > 20) return "Virman" + txt.slice(sep);
      }
    }
    return txt;
  };

  const selectedAccounts = (accounts.data ?? []).filter(a => section === "in" || section === "out" || movementMatches(section, a.kind, "in"));
  const q = searchText.trim().toLocaleLowerCase("tr-TR");
  const hasDate = Boolean(dateFrom || dateTo);

  const rows = (moves.data ?? []).filter(m => {
    if (!movementMatches(section, accountMap.get(m.account_id)?.kind ?? "", m.direction)) return false;
    if (accountFilter !== "all" && m.account_id !== accountFilter) return false;
    const dStr = String(m.created_at || "").slice(0, 10);
    if (dateFrom && dStr < dateFrom) return false;
    if (dateTo && dStr > dateTo) return false;
    const party = partyNameForMove(m);
    if ((hasDate || onlyPartyMoves) && party === "—") return false;
    if (q) {
      const hay = [accountMap.get(m.account_id)?.name || "", party, cleanMoveDesc(m.description), m.category, m.document_no || "", m.amount].join(" ").toLocaleLowerCase("tr-TR");
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const secIn = rows.filter(m => m.direction === "in").reduce((a, m) => a + Number(m.amount || 0), 0);
  const secOut = rows.filter(m => m.direction === "out").reduce((a, m) => a + Number(m.amount || 0), 0);
  const visible = rows.slice(page * 50, (page + 1) * 50);
  const catNames = expenseCategoryNames(["Tahsilat", ...(categories.data ?? []).map(c => c.name), ...(editing ? [editing.category] : [])]);
  const isTransferEdit = Boolean(editing && (editing.ref_type?.startsWith("virman") || /virman/i.test(editing.description ?? "")));
  const editTitle = isTransferEdit ? "Virman Kaydını Düzenle" : editing && accountMap.get(editing.account_id)?.kind === "bank" ? (editing.direction === "in" ? "Gelen Havale Düzenle" : "Giden Havale Düzenle") : editing?.direction === "in" ? "Giriş / Tahsilat Düzenle" : "Çıkış / Ödeme Düzenle";
  const isInstrument = ["check", "note"].includes(accountMap.get(form.account_id)?.kind ?? "");
  const error = accounts.isError || moves.isError || suppliers.isError || categories.isError;
  function printStatement() {
    const w = window.open("", "_blank");
    if (!w) return;
    const tr = rows.map(m => "<tr><td>" + formatDateTime(m.created_at) + "</td><td>" + (accountMap.get(m.account_id)?.name || "") + "</td><td>" + partyNameForMove(m) + "</td><td>" + (cleanMoveDesc(m.description) || m.category) + "</td><td style='text-align:right'>" + (m.direction === "in" ? "+" : "-") + formatTL(m.amount) + "</td></tr>").join("");
    w.document.write("<html><head><title>Ekstre</title><style>body{font-family:sans-serif;padding:20px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ddd;padding:6px}</style></head><body><h2>Kasa & Finans Ekstresi</h2><p>Gelen / Giriş: <b>" + formatTL(secIn) + "</b> | Giden / Çıkış: <b>" + formatTL(secOut) + "</b> | Net: <b>" + formatTL(secIn - secOut) + "</b></p><table><thead><tr><th>Tarih</th><th>Hesap</th><th>Cari</th><th>Açıklama</th><th>Tutar</th></tr></thead><tbody>" + tr + "</tbody></table><script>window.print()<\/script></body></html>");
    w.document.close();
  }

  function startNew() {
    setEditing(null);
    const isOut = section === "out";
    setForm({ ...emptyForm, mode: isOut ? "out" : "in", direction: isOut ? "out" : "in", category: isOut ? "Diğer" : "Tahsilat", account_id: (accountFilter !== "all" ? accountFilter : selectedAccounts.find(a => a.active)?.id) ?? "", date: todayStr() });
    setOpen(true);
  }

  function startEdit(m: Movement) {
    setEditing(m);
    const uuidMatch = (m.description ?? "").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    const trId = m.ref_id || (uuidMatch ? uuidMatch[0] : null);
    const tr = trId ? (transfers.data ?? []).find((x: any) => x.id === trId) : null;
    if (tr) {
      setForm({ ...emptyForm, mode: "virman", source_kind: tr.source_kind, source_id: tr.source_id, target_kind: tr.target_kind, target_id: tr.target_id, amount: String(tr.amount), description: tr.description ?? "", date: new Date(tr.created_at || m.created_at).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) });
    } else {
      const pName = partyNameForMove(m);
      const foundCust = (customers.data ?? []).find(c => c.full_name === pName);
      setForm({ ...emptyForm, mode: m.direction === "in" ? "in" : "out", account_id: m.account_id, direction: m.direction, category: m.category, amount: String(m.amount), description: m.description ?? "", supplier_id: m.supplier_id ?? "none", customer_id: foundCust?.id ?? "none", due_date: m.due_date ?? "", document_no: m.document_no ?? "", date: new Date(m.created_at).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) });
    }
    setOpen(true);
  }

  async function revise(m: Movement, cancel: boolean, nextDesc?: string) {
    const supplier = cancel ? m.supplier_id : form.supplier_id === "none" ? null : form.supplier_id;
    const due = cancel ? m.due_date : form.due_date;
    const document = cancel ? m.document_no : form.document_no;
    return supabase.rpc("revise_cash_movement", { _id: m.id, _account: cancel ? m.account_id : form.account_id, _direction: cancel ? m.direction : form.direction, _amount: cancel ? Number(m.amount) : Number(form.amount), _category: cancel ? m.category : form.category, _description: cancel ? m.description ?? "" : (nextDesc ?? form.description), ...(supplier ? { _supplier: supplier } : {}), ...(due ? { _due: due } : {}), ...(document ? { _document: document } : {}), _cancel: cancel });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (form.mode === "virman") {
      if (!form.source_id || !form.target_id || (form.source_kind === form.target_kind && form.source_id === form.target_id) || !validCashAmount(Number(form.amount))) { toast.error("Kimden, Kime ve geçerli tutar girin."); return; }
      setBusy(true);
      try {
        const editTrId = editing?.ref_id || ((editing?.description ?? "").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? null);
        if (editTrId) {
          const cRes = await supabase.rpc("revise_transfer", { _id: editTrId, _amount: Number(editing!.amount), _description: editing!.description ?? "Virman", _cancel: true });
          if (cRes.error) throw cRes.error;
        }
        const r = await supabase.rpc("post_finance_transfer", { _source_kind: form.source_kind, _source_id: form.source_id, _target_kind: form.target_kind, _target_id: form.target_id, _amount: Number(form.amount), _description: form.description.trim() || "Virman" });
        if (r.error) throw r.error;
        if (r.data && form.date) await supabase.rpc("set_transfer_date", { _id: r.data, _date: form.date });
        toast.success(editTrId ? "Virman güncellendi" : "Virman kaydedildi; hesaplar güncellendi"); setOpen(false); await qc.invalidateQueries();
      } catch (err) { toast.error(err instanceof Error ? err.message : "Virman kaydedilemedi."); } finally { setBusy(false); }
      return;
    }
    if (!editing && (form.mode === "debit_note" || form.mode === "credit_note")) {
      if (!form.party_id || !validCashAmount(Number(form.amount))) { toast.error("Cari ve geçerli tutar girin."); return; }
      setBusy(true);
      try {
        const isIncrease = form.mode === "debit_note";
        const tbl = form.party_kind === "customer" ? "customer_balance_adjustments" : "supplier_balance_adjustments";
        const col = form.party_kind === "customer" ? "customer_id" : "supplier_id";
        const { error } = await (supabase.from as any)(tbl).insert({ [col]: form.party_id, direction: isIncrease ? "increase" : "decrease", amount: Number(form.amount), description: (isIncrease ? "Borç Dekontu: " : "Alacak Dekontu: ") + form.description.trim() });
        if (error) throw error;
        toast.success(isIncrease ? "Borç dekontu işlendi" : "Alacak dekontu işlendi"); setOpen(false); await qc.invalidateQueries();
      } catch (err) { toast.error(err instanceof Error ? err.message : "Dekont kaydedilemedi."); } finally { setBusy(false); }
      return;
    }
    const amount = Number(form.amount);
    if (!validCashAmount(amount)) { toast.error("Tutar sıfırdan büyük olmalı."); return; }
    setBusy(true);
    try {
      const isoDate = form.date ? new Date(form.date + "T12:00:00").toISOString() : new Date().toISOString();
      const selCust = form.customer_id !== "none" ? (customers.data ?? []).find(c => c.id === form.customer_id) : null;
      const descWithCust = selCust && !form.description.toLocaleLowerCase("tr-TR").includes(selCust.full_name.toLocaleLowerCase("tr-TR"))
        ? selCust.full_name + (form.description.trim() ? " — " + form.description.trim() : " — Tahsilat")
        : form.description.trim();
                      if (editing) {
        const { error } = await revise(editing, false, descWithCust);
        if (error) {
          if (editing.ref_id) {
            const pRes = await supabase.rpc("revise_payment", { _id: editing.ref_id, _amount: amount, _note: descWithCust, _cancel: false });
            if (pRes.error) {
              const tRes = await supabase.rpc("revise_transfer", { _id: editing.ref_id, _amount: amount, _description: descWithCust, _cancel: false });
              if (tRes.error) {
                const { error: uErr } = await supabase.from("cash_movements").update({ account_id: form.account_id, direction: form.direction, amount, category: form.category, description: descWithCust, created_at: isoDate }).eq("id", editing.id);
                if (uErr) throw new Error(uErr.message || pRes.error.message || error.message);
              }
            }
          } else {
            const { error: uErr } = await supabase.from("cash_movements").update({ account_id: form.account_id, direction: form.direction, amount, category: form.category, description: descWithCust, created_at: isoDate }).eq("id", editing.id);
            if (uErr) throw new Error(uErr.message || error.message);
          }
        }
        await supabase.from("cash_movements").update({ created_at: isoDate, description: descWithCust, category: form.category }).eq("id", editing.id);
        toast.success("Hareket düzeltildi");
      } else if (selCust && form.direction === "in" && form.account_id) {
        const r = await supabase.rpc("post_finance_transfer", { _source_kind: "customer", _source_id: selCust.id, _target_kind: "cash", _target_id: form.account_id, _amount: amount, _description: descWithCust || "Tahsilat" });
        if (r.error) throw new Error(r.error.message);
        if (r.data && form.date && form.date !== todayStr()) await supabase.rpc("set_transfer_date", { _id: r.data, _date: form.date });
        toast.success("Gelen havale / tahsilat müşteri carisiyle kaydedildi");
      } else {
        const supplier = form.supplier_id === "none" ? null : form.supplier_id;
        const { error } = await supabase.from("cash_movements").insert({ account_id: form.account_id, direction: form.direction, amount, category: form.category, supplier_id: supplier, due_date: form.due_date || null, document_no: form.document_no.trim() || null, description: descWithCust, created_at: isoDate });
        if (error) throw new Error(error.message);
        toast.success("Hareket kaydedildi");
      }
      setOpen(false); await qc.invalidateQueries();
    } catch (err: any) { toast.error(err?.message || "Hareket kaydedilemedi."); } finally { setBusy(false); }


  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      const { error } = await revise(deleting, true);
      if (error) throw error;
      toast.success("Hareket silindi"); setDeleting(null); await qc.invalidateQueries();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Hareket silinemedi."); } finally { setBusy(false); }
  }

  async function addAccount(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { error } = await supabase.from("cash_accounts").insert({ name: accountForm.name.trim(), kind: accountForm.kind });
    setBusy(false); if (error) { toast.error(error.message); return; }
    setAccountForm({ name: "", kind: accountForm.kind }); toast.success("Hesap eklendi"); await qc.invalidateQueries({ queryKey: ["cash_accounts"] });
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault(); const name = categoryName.trim(); if (!name) return;
    setBusy(true); const { error } = await supabase.from("expense_categories").insert({ name }); setBusy(false);
    if (error) { toast.error(error.code === "23505" ? "Bu gider başlığı zaten var." : error.message); return; }
    setCategoryName(""); toast.success("Gider başlığı eklendi"); await qc.invalidateQueries({ queryKey: ["expense-categories"] });
  }
  return <section className="space-y-5">
    <Tabs value={section} onValueChange={v => { setSection(v); setAccountFilter("all"); setPage(0); }}>
      <TabsList className="h-auto w-full flex-wrap justify-start gap-1">{sections.map(s => <TabsTrigger key={s.key} value={s.key} className="gap-2 py-2"><s.icon className="h-4 w-4" />{s.label}</TabsTrigger>)}</TabsList>
    </Tabs>
    {error && <p role="alert" className="text-destructive">Finans bilgileri yüklenemedi.</p>}
    {(section === "bank" || section === "cash" || section === "instruments") && (selectedAccounts.length ? <MoneyTotals values={selectedAccounts.map((a): [string, string] => [CASH_ACCOUNT_LABELS[a.kind] + " · " + a.name + (a.active ? "" : " · Pasif"), formatTL(a.balance)])} /> : !accounts.isPending && <p className="text-sm text-muted-foreground">Bu başlıkta hesap yok.</p>)}
    <MoneyTotals values={[
      [section === "bank" ? "Gelen Havale Toplamı" : "Giriş / Tahsilat Toplamı", formatTL(secIn)],
      [section === "bank" ? "Giden Havale Toplamı" : "Çıkış / Ödeme Toplamı", formatTL(secOut)],
      ["Net Fark (Gelen − Giden)", formatTL(secIn - secOut)],
      ["Listelenen Hareket Sayısı", String(rows.length)],
    ]} />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-xl font-semibold">{sections.find(s => s.key === section)?.label} hareketleri</h2>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={printStatement}><Printer className="h-4 w-4" />Ekstre Yazdır</Button>
        <Select value={accountFilter} onValueChange={v => { setAccountFilter(v); setPage(0); }}>
          <SelectTrigger className="w-48" aria-label="Hesap filtresi"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Tüm hesaplar</SelectItem>{selectedAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
        </Select>
        {canWrite && <Button onClick={startNew} disabled={accounts.isPending || error}><Plus />Hareket ekle</Button>}
      </div>
    </div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <div className="relative lg:col-span-2"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-8" placeholder="Akıllı arama: cari, açıklama, başlık, belge no veya tutar…" value={searchText} onChange={e => { setSearchText(e.target.value); setPage(0); }} /></div>
      <Input type="date" aria-label="Başlangıç tarihi" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setPage(0); }} />
      <div className="flex gap-1"><Input type="date" aria-label="Bitiş tarihi" value={dateTo} onChange={e => { setDateTo(e.target.value); setPage(0); }} />{(searchText || dateFrom || dateTo || onlyPartyMoves) && <Button variant="ghost" size="icon" onClick={() => { setSearchText(""); setDateFrom(""); setDateTo(""); setOnlyPartyMoves(false); setPage(0); }}><X className="h-4 w-4" /></Button>}</div>
    </div>
    <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={hasDate || onlyPartyMoves} disabled={hasDate} onChange={e => { setOnlyPartyMoves(e.target.checked); setPage(0); }} /><span>Sadece carisi (müşteri / tedarikçi) olan işlemleri göster {hasDate ? "(tarih seçiliyken otomatik aktif)" : ""}</span></label>
    <Table>
      <TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Hesap</TableHead><TableHead>Tür / Başlık</TableHead><TableHead>Cari (Müşteri / Tedarikçi)</TableHead><TableHead>Açıklama / Vade</TableHead><TableHead className="text-right">Tutar</TableHead>{canWrite && <TableHead className="text-right">İşlemler</TableHead>}</TableRow></TableHeader>
      <TableBody>
        {visible.map(m => <TableRow key={m.id}>
          <TableCell className="whitespace-nowrap">{formatDateTime(m.created_at)}</TableCell>
          <TableCell>{accountMap.get(m.account_id)?.name}</TableCell>
          <TableCell>{accountMap.get(m.account_id)?.kind === "bank" ? (m.direction === "in" ? "Gelen Havale" : "Giden Havale") : (m.direction === "in" ? "Giriş" : "Çıkış")}<div className="text-xs text-muted-foreground">{m.category}</div></TableCell>
          <TableCell>{partyNameForMove(m)}</TableCell>
          <TableCell className="max-w-60 whitespace-normal break-words">{cleanMoveDesc(m.description) || "—"}{m.document_no && <div className="text-xs text-muted-foreground">{m.document_no}</div>}{m.due_date && <div className="text-xs text-muted-foreground">Vade: {formatDate(m.due_date)}</div>}</TableCell>
          <TableCell className={"whitespace-nowrap text-right font-medium " + (m.direction === "in" ? "text-primary" : "text-destructive")}>{m.direction === "in" ? "+" : "−"}{formatTL(m.amount)}</TableCell>
          {canWrite && <TableCell><div className="flex justify-end gap-1"><Button variant="ghost" size="icon" aria-label="Hareketi düzenle" title="Hareketi düzenle" onClick={() => startEdit(m)}><Pencil /></Button><Button variant="ghost" size="icon" aria-label="Hareketi sil" title="Hareketi sil" onClick={() => setDeleting(m)}><Trash2 className="text-destructive" /></Button></div></TableCell>}
        </TableRow>)}
        {!visible.length && <TableRow><TableCell colSpan={canWrite ? 7 : 6} className="py-8 text-center text-muted-foreground">{moves.isPending || accounts.isPending ? "Yükleniyor…" : "Bu başlıkta hareket yok."}</TableCell></TableRow>}
      </TableBody>
    </Table>
    {rows.length > 50 && <div className="flex items-center justify-end gap-3"><Button variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Önceki</Button><span className="text-sm">{page + 1} / {Math.ceil(rows.length / 50)}</span><Button variant="outline" disabled={(page + 1) * 50 >= rows.length} onClick={() => setPage(p => p + 1)}>Sonraki</Button></div>}
    {canWrite && <div className="grid gap-6 border-t pt-5 lg:grid-cols-2"><form onSubmit={addAccount} className="space-y-3"><h2 className="font-semibold">Yeni hesap</h2><Input aria-label="Hesap adı" required maxLength={120} placeholder="Hesap adı" value={accountForm.name} onChange={e => setAccountForm({ ...accountForm, name: e.target.value })} /><Select value={accountForm.kind} onValueChange={kind => setAccountForm({ ...accountForm, kind })}><SelectTrigger aria-label="Hesap türü"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(CASH_ACCOUNT_LABELS).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent></Select><Button type="submit" variant="outline" disabled={busy}><Plus />Hesap ekle</Button></form><form onSubmit={addCategory} className="space-y-3"><h2 className="font-semibold">Gider başlıkları</h2><p className="text-sm text-muted-foreground">{catNames.join(" · ")}</p><Input aria-label="Yeni gider başlığı" required maxLength={80} placeholder="Yeni gider başlığı" value={categoryName} onChange={e => setCategoryName(e.target.value)} /><Button type="submit" variant="outline" disabled={busy}><Plus />Başlık ekle</Button></form></div>}
    <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}><DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto"><DialogHeader><DialogTitle>{editing ? editTitle : "Finansal İşlem Ekle"}</DialogTitle><DialogDescription>Kasa, banka ve cari bakiyeler otomatik güncellenir.</DialogDescription></DialogHeader><form onSubmit={save} className="space-y-3">
      <div className="space-y-1"><Label>İşlem Türü</Label><Select value={form.mode} onValueChange={v => setForm({ ...form, mode: v, direction: v === "in" ? "in" : "out", category: v === "in" ? "Tahsilat" : (form.category === "Tahsilat" ? "Diğer" : form.category) })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="in">Giriş / Tahsilat / Gelen Havale</SelectItem><SelectItem value="out">Çıkış / Gider / Ödeme / Giden Havale</SelectItem><SelectItem value="virman">Virman (Cari / Hesap Transferi)</SelectItem><SelectItem value="debit_note">Borç Dekontu (Cari Borçlandırma)</SelectItem><SelectItem value="credit_note">Alacak Dekontu (Cari Alacaklandırma)</SelectItem></SelectContent></Select></div>
      {form.mode === "virman" ? (<>
        <div className="space-y-1"><Label>Kimden (Kaynak Türü)</Label><Select value={form.source_kind} onValueChange={v => setForm({ ...form, source_kind: v, source_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="supplier">Tedarikçi</SelectItem><SelectItem value="cash">Kasa / Banka</SelectItem></SelectContent></Select></div>
        <div className="space-y-1"><Label>Kimden (Kaynak Cari / Hesap)</Label><Select value={form.source_id} onValueChange={v => setForm({ ...form, source_id: v })}><SelectTrigger><SelectValue placeholder="Seçin..." /></SelectTrigger><SelectContent>{(form.source_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : form.source_kind === "supplier" ? (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name })) : (accounts.data ?? []).filter(a => a.active).map(a => ({ id: a.id, name: a.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Kime (Hedef Türü)</Label><Select value={form.target_kind} onValueChange={v => setForm({ ...form, target_kind: v, target_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="supplier">Tedarikçi</SelectItem><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="cash">Kasa / Banka</SelectItem></SelectContent></Select></div>
        <div className="space-y-1"><Label>Kime (Hedef Cari / Hesap)</Label><Select value={form.target_id} onValueChange={v => setForm({ ...form, target_id: v })}><SelectTrigger><SelectValue placeholder="Seçin..." /></SelectTrigger><SelectContent>{(form.target_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : form.target_kind === "supplier" ? (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name })) : (accounts.data ?? []).filter(a => a.active).map(a => ({ id: a.id, name: a.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div>
      </>) : (form.mode === "debit_note" || form.mode === "credit_note") ? (<>
        <div className="space-y-1"><Label>Cari Türü</Label><Select value={form.party_kind} onValueChange={v => setForm({ ...form, party_kind: v, party_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="supplier">Tedarikçi</SelectItem></SelectContent></Select></div>
        <div className="space-y-1"><Label>Cari Seçin</Label><Select value={form.party_id} onValueChange={v => setForm({ ...form, party_id: v })}><SelectTrigger><SelectValue placeholder="Cari seçin..." /></SelectTrigger><SelectContent>{(form.party_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div>
      </>) : (<>
        <div className="space-y-1"><Label>Hesap</Label><Select value={form.account_id} onValueChange={account_id => setForm({ ...form, account_id })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter(a => a.active || a.id === form.account_id).map(a => <SelectItem key={a.id} value={a.id}>{a.name} ({formatTL(a.balance)})</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-1"><Label>Başlık / Kategori</Label><Select value={form.category} onValueChange={category => setForm({ ...form, category })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{catNames.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
        {form.direction === "in" && <div className="space-y-1"><Label>Müşteri (isteğe bağlı)</Label><AccountSearch label="Müşteri" items={[{ id: "none", name: "Yok", balance: 0 }, ...(customers.data ?? []).filter(c => c.active || c.id === form.customer_id).map(c => ({ id: c.id, name: c.full_name, balance: Number(c.balance || 0) }))]} value={form.customer_id} onChange={customer_id => setForm({ ...form, customer_id, category: customer_id !== "none" ? "Tahsilat" : form.category })} /></div>}
        <div className="space-y-1"><Label>Tedarikçi (isteğe bağlı)</Label><AccountSearch label="Tedarikçi" items={[{ id: "none", name: "Yok", balance: 0 }, ...(suppliers.data ?? []).filter(s => s.active).map(s => ({ id: s.id, name: s.name, balance: 0 }))]} value={form.supplier_id} onChange={supplier_id => setForm({ ...form, supplier_id })} /></div>
        {isInstrument && <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><Label>Vade tarihi</Label><Input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></div><div className="space-y-1"><Label>Belge / çek no</Label><Input maxLength={80} value={form.document_no} onChange={e => setForm({ ...form, document_no: e.target.value })} /></div></div>}
      </>)}
      <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><Label>Tarih</Label><Input type="date" required value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></div><div className="space-y-1"><Label>Tutar (₺)</Label><Input required type="number" step="0.01" min="0.01" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div></div>
      <div className="space-y-1"><Label>Açıklama</Label><Input maxLength={400} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
      <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Vazgeç</Button><Button type="submit" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</Button></div>
    </form></DialogContent></Dialog>
    <Dialog open={Boolean(deleting)} onOpenChange={value => { if (!busy) setDeleting(null); }}><DialogContent><DialogHeader><DialogTitle>Hareket silinsin mi?</DialogTitle><DialogDescription>{deleting ? formatTL(deleting.amount) : ""} tutarındaki hareket kaldırılacak ve bakiye etkisi geri alınacak.</DialogDescription></DialogHeader><div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setDeleting(null)}>Vazgeç</Button><Button variant="destructive" disabled={busy} onClick={remove}><Trash2 />{busy ? "Siliniyor…" : "Sil"}</Button></div></DialogContent></Dialog>
  </section>;
}
