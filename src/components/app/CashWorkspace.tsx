import { TransferEditButton } from "@/components/app/TransferEditButton";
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
const emptyForm = { mode: "cash", account_id: "", direction: "out", category: "Diğer", amount: "", description: "", supplier_id: "none", customer_id: "none", source_key: "", target_key: "", source_kind: "cash", source_id: "", target_kind: "cash", target_id: "", party_kind: "customer", party_id: "", due_date: "", document_no: "", date: new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) };
const sections = [{ key: "bank", label: "Banka", icon: Landmark }, { key: "cash", label: "Kasa", icon: Wallet }, { key: "instruments", label: "Çek / Senet", icon: FileText }, { key: "in", label: "Girenler", icon: ArrowDownLeft }, { key: "out", label: "Çıkanlar", icon: ArrowUpRight }];

export function CashWorkspace() {
  const qc = useQueryClient();
  const canWrite = useAuth().hasRole("accounting");
  const [section, setSection] = useState("bank");
  const [accountFilter, setAccountFilter] = useState("all");
  const [form, setForm] = useState(emptyForm);
  const [accountForm, setAccountForm] = useState({ name: "", kind: "cash" });
  const [categoryName, setCategoryName] = useState("");
  const [editing, setEditing] = useState<Movement | null>(null);
  const [deleting, setDeleting] = useState<Movement | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);const[searchText,setSearchText]=useState("");const[dateFrom,setDateFrom]=useState("");const[dateTo,setDateTo]=useState("");const[onlyPartyMoves,setOnlyPartyMoves]=useState(false);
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
  const custPayments = useQuery({ queryKey: ["payments", "workspace"], queryFn: async function() { return (await supabase.from("payments").select("id,customer_id,amount,note,created_at").is("cancelled_at", null).order("created_at", { ascending: false }).limit(1000)).data ?? []; } });
  const partyNameForMove = function(m: Movement) { if (m.supplier_id) return supplierMap.get(m.supplier_id) || "\u2014"; var desc = String(m.description || ""); var mTime = new Date(m.created_at || 0).getTime(); var tr = (transfers.data ?? []).find(function(t: any) { return desc.indexOf(t.id) !== -1 || (m.ref_id && t.id === m.ref_id) || (Number(t.amount) === Number(m.amount) && Math.floor(Math.abs(new Date(t.created_at || 0).getTime() - mTime) / 86400000) === 0 && (t.source_kind === "customer" || t.target_kind === "customer")); }); if (tr) { if (tr.source_kind === "customer") return customerMap.get(tr.source_id) || "\u2014"; if (tr.target_kind === "customer") return customerMap.get(tr.target_id) || "\u2014"; if (tr.source_kind === "supplier") return supplierMap.get(tr.source_id) || "\u2014"; if (tr.target_kind === "supplier") return supplierMap.get(tr.target_id) || "\u2014"; } if (m.direction === "in") { var py = (custPayments.data ?? []).find(function(p: any) { return (m.ref_id && p.id === m.ref_id) || (Number(p.amount) === Number(m.amount) && Math.floor(Math.abs(new Date(p.created_at || 0).getTime() - mTime) / 86400000) === 0); }); if (py && py.customer_id) return customerMap.get(py.customer_id) || "\u2014"; } return "\u2014"; };
  const cleanMoveDesc = function(raw: string | null) { var txt = String(raw || ""); if (txt.indexOf("Virman ") === 0 || txt.indexOf("Virman düzeltmesi") === 0) { var sep = txt.indexOf(" \u2014 "); if (sep === -1) sep = txt.indexOf(" - "); if (sep !== -1) { var body = txt.slice(sep + 3); if (body.indexOf("Giden Havale") === 0 || body.indexOf("Nakit Ödeme") === 0 || body.indexOf("Borç Dekontu") === 0 || body.indexOf("Alacak Dekontu") === 0) return body; if (txt.indexOf("Virman ") === 0 && 20 < sep) return "Virman" + txt.slice(sep); } } return txt; };
  
  const selectedAccounts = (accounts.data ?? []).filter(a => section === "in" || section === "out" || movementMatches(section, a.kind, "in"));
  const rows = (moves.data ?? []).filter(function(m){const q=searchText.trim().toLocaleLowerCase("tr-TR");const hd=Boolean(dateFrom||dateTo);if(!movementMatches(section,accountMap.get(m.account_id)?.kind??"",m.direction))return false;if(accountFilter!=="all"&&m.account_id!==accountFilter)return false;const ds=String(m.created_at||"").slice(0,10);if(dateFrom&&ds<dateFrom)return false;if(dateTo&&ds>dateTo)return false;const pt=partyNameForMove(m);if((hd||onlyPartyMoves)&&pt==="\u2014")return false;if(q){const hay=((accountMap.get(m.account_id)?.name||"")+" "+pt+" "+cleanMoveDesc(m.description)+" "+m.category+" "+(m.document_no||"")+" "+m.amount).toLocaleLowerCase("tr-TR");if(!hay.includes(q))return false;}return true;}).sort(function(a, b){ return new Date(b.created_at).getTime() - new Date(a.created_at).getTime(); });
  const secIn = rows.filter(function(m){ return m.direction === "in"; }).reduce(function(a, m){ return a + Number(m.amount || 0); }, 0);
  const secOut = rows.filter(function(m){ return m.direction === "out"; }).reduce(function(a, m){ return a + Number(m.amount || 0); }, 0);
  
  const visible = rows.slice(page * 50, (page + 1) * 50);
  const catNames = expenseCategoryNames([...(categories.data ?? []).map(c => c.name), ...(editing ? [editing.category] : [])]);
  const linked = Boolean(editing?.ref_type);
  const isTransferEdit = Boolean(editing && (editing.ref_type?.startsWith("virman") || /virman/i.test(editing.description ?? "")));
  const editTitle = isTransferEdit ? "Virman Kaydını Düzenle" : editing && accountMap.get(editing.account_id)?.kind === "bank" ? (editing.direction === "in" ? "Gelen Havale Düzenle" : "Giden Havale Düzenle") : editing?.direction === "in" ? "Giriş / Tahsilat Düzenle" : "Çıkış / Ödeme Düzenle";
  const virmanAccounts = [ ...(accounts.data ?? []).filter(a => a.active).map(a => ({ key: "cash:" + a.id, id: a.id, kind: "cash" as const, label: (a.kind === "bank" ? "Banka" : "Kasa") + " · " + a.name + " (" + formatTL(a.balance) + ")" })), ...(customers.data ?? []).filter(c => c.active).map(c => ({ key: "customer:" + c.id, id: c.id, kind: "customer" as const, label: "Müşteri · " + c.full_name + " (" + formatTL(c.balance) + ")" })), ...(suppliers.data ?? []).filter(sp => sp.active).map(sp => ({ key: "supplier:" + sp.id, id: sp.id, kind: "supplier" as const, label: "Tedarikçi · " + sp.name })) ];
  const isInstrument = ["check", "note"].includes(accountMap.get(form.account_id)?.kind ?? "");
  const error = accounts.isError || moves.isError || suppliers.isError || categories.isError;

  function startNew() {
    setEditing(null);
    const isOut = section === "out";
    setForm({ ...emptyForm, mode: isOut ? "out" : "in", direction: isOut ? "out" : "in", account_id: selectedAccounts.find(a => a.active)?.id ?? "", date: new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) });
    setOpen(true);
  }
  function startEdit(m: Movement) {
    setEditing(m);
    const uuidMatch = (m.description ?? "").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i); const trId = m.ref_id || (uuidMatch ? uuidMatch[0] : null); const tr = trId ? (transfers.data ?? []).find((x: any) => x.id === trId) : null;
    if (tr) {
      setForm({ ...emptyForm, mode: "virman", source_kind: tr.source_kind, source_id: tr.source_id, target_kind: tr.target_kind, target_id: tr.target_id, amount: String(tr.amount), description: tr.description ?? "", date: new Date(tr.created_at || m.created_at).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) });
    } else {
      setForm({ ...emptyForm, mode: m.direction === "in" ? "in" : "out", account_id: m.account_id, direction: m.direction, category: m.category, amount: String(m.amount), description: m.description ?? "", supplier_id: m.supplier_id ?? "none", customer_id: "none", due_date: m.due_date ?? "", document_no: m.document_no ?? "", date: new Date(m.created_at).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) });
    }
    setOpen(true);
  }
  async function revise(m: Movement, cancel: boolean) {
    const supplier = cancel ? m.supplier_id : form.supplier_id === "none" ? null : form.supplier_id;
    const due = cancel ? m.due_date : form.due_date;
    const document = cancel ? m.document_no : form.document_no;
    return supabase.rpc("revise_cash_movement", { _id: m.id, _account: cancel ? m.account_id : form.account_id, _direction: cancel ? m.direction : form.direction, _amount: cancel ? Number(m.amount) : Number(form.amount), _category: cancel ? m.category : form.category, _description: cancel ? m.description ?? "" : form.description, ...(supplier ? { _supplier: supplier } : {}), ...(due ? { _due: due } : {}), ...(document ? { _document: document } : {}), _cancel: cancel });
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (form.mode === "virman") {
      const editTrId = editing?.ref_id || ((editing?.description ?? "").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? null); if (editTrId) {
        if (!form.source_id || !form.target_id || (form.source_kind === form.target_kind && form.source_id === form.target_id) || !validCashAmount(Number(form.amount))) { toast.error("Kimden, Kime ve geçerli tutar girin."); return; }
        setBusy(true);
        try {
          const cRes = await supabase.rpc("revise_transfer", { _id: editTrId, _amount: Number(editing!.amount), _description: editing!.description ?? "Virman", _cancel: true });
          if (cRes.error) throw cRes.error;
          const nRes = await supabase.rpc("post_finance_transfer", { _source_kind: form.source_kind, _source_id: form.source_id, _target_kind: form.target_kind, _target_id: form.target_id, _amount: Number(form.amount), _description: form.description.trim() || "Virman" });
          if (nRes.error) throw nRes.error;
          if (nRes.data && form.date) await supabase.rpc("set_transfer_date", { _id: nRes.data, _date: form.date });
          toast.success("Virman güncellendi"); setOpen(false); await qc.invalidateQueries();
        } catch (err) { toast.error(err instanceof Error ? err.message : "Virman güncellenemedi."); } finally { setBusy(false); }
        return;
      } const src = virmanAccounts.find(x => x.key === form.source_key); const dst = virmanAccounts.find(x => x.key === form.target_key); if (!src || !dst || src.key === dst.key || !validCashAmount(Number(form.amount)) ) { toast.error("Kaynak, hedef, tutar ve en az 3 karakter açıklama girin."); return; } setBusy(true); try { const r = await supabase.rpc("post_finance_transfer", { _source_kind: src.kind, _source_id: src.id, _target_kind: dst.kind, _target_id: dst.id, _amount: Number(form.amount), _description: form.description.trim() || "Virman" }); if (r.error) throw r.error; if (r.data && form.date && form.date !== new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })) await supabase.rpc("set_transfer_date", { _id: r.data, _date: form.date }); toast.success("Virman kaydedildi; hesaplar güncellendi"); setOpen(false); await qc.invalidateQueries(); } catch (err) { toast.error(err instanceof Error ? err.message : "Virman kaydedilemedi."); } finally { setBusy(false); } return; }
    if (!editing && (form.mode === "debit_note" || form.mode === "credit_note")) { if (!form.party_id || !validCashAmount(Number(form.amount)) ) { toast.error("Cari ve geçerli tutar girin."); return; } setBusy(true); try { const isIncrease = form.mode === "debit_note"; const tbl = form.party_kind === "customer" ? "customer_balance_adjustments" : "supplier_balance_adjustments"; const col = form.party_kind === "customer" ? "customer_id" : "supplier_id"; const { error } = await (supabase.from as any)(tbl).insert({ [col]: form.party_id, direction: isIncrease ? "increase" : "decrease", amount: Number(form.amount), description: (isIncrease ? "Borç Dekontu: " : "Alacak Dekontu: ") + form.description.trim() }); if (error) throw error; toast.success(isIncrease ? "Borç dekontu işlendi" : "Alacak dekontu işlendi"); setOpen(false); await qc.invalidateQueries(); } catch (err) { toast.error(err instanceof Error ? err.message : "Dekont kaydedilemedi."); } finally { setBusy(false); } return; }
    if (!editing && form.mode === "virman") {
      if (!form.source_id || !form.target_id || (form.source_kind === form.target_kind && form.source_id === form.target_id) || !validCashAmount(Number(form.amount)) || form.description.trim().length < 3) { toast.error("Kimden, Kime ve geçerli tutar girin."); return; }
      setBusy(true);
      try {
        const r = await supabase.rpc("post_finance_transfer", { _source_kind: form.source_kind, _source_id: form.source_id, _target_kind: form.target_kind, _target_id: form.target_id, _amount: Number(form.amount), _description: form.description.trim() });
        if (r.error) throw r.error;
        if (r.data && form.date && form.date !== new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })) await supabase.rpc("set_transfer_date", { _id: r.data, _date: form.date });
        toast.success("Virman kaydedildi; hesaplar güncellendi"); setOpen(false); await qc.invalidateQueries();
      } catch (err) { toast.error(err instanceof Error ? err.message : "Virman kaydedilemedi."); } finally { setBusy(false); }
      return;
    }
    if (!editing && (form.mode === "debit_note" || form.mode === "credit_note")) {
      if (!form.party_id || !validCashAmount(Number(form.amount)) || !form.description.trim()) { toast.error("Cari, tutar ve açıklama girin."); return; }
      setBusy(true);
      try {
        const isInc = form.mode === "debit_note";
        const tbl = form.party_kind === "customer" ? "customer_balance_adjustments" : "supplier_balance_adjustments";
        const col = form.party_kind === "customer" ? "customer_id" : "supplier_id";
        const { error } = await (supabase.from as any)(tbl).insert({ [col]: form.party_id, direction: isInc ? "increase" : "decrease", amount: Number(form.amount), description: (isInc ? "Borç Dekontu" : "Alacak Dekontu") + (form.description.trim() ? ": " + form.description.trim() : "") });
        if (error) throw error;
        toast.success(isInc ? "Borç dekontu işlendi" : "Alacak dekontu işlendi"); setOpen(false); await qc.invalidateQueries();
      } catch (err) { toast.error(err instanceof Error ? err.message : "Dekont kaydedilemedi."); } finally { setBusy(false); }
      return;
    }
    if (!form.account_id || !validCashAmount(Number(form.amount))) { toast.error("Hesap ve geçerli tutar girin."); return; }
    if (isInstrument && (!form.due_date || !form.document_no.trim())) { toast.error("Çek/senet için belge numarası ve vade girin."); return; }
    setBusy(true);
    try {
      const result = editing ? await revise(editing, false) : await supabase.from("cash_movements").insert({ account_id: form.account_id, direction: form.direction, category: form.category, amount: Number(form.amount), description: form.description || null, supplier_id: form.direction === "out" && form.supplier_id !== "none" ? form.supplier_id : null, due_date: form.due_date || null, document_no: form.document_no || null, ...(form.date ? { created_at: new Date(`${form.date}T12:00:00+03:00`).toISOString() } : {}) });
      if (result.error) throw result.error;
      if (!editing && form.direction === "in" && form.customer_id && form.customer_id !== "none") { const cName = customers.data?.find(x => x.id === form.customer_id)?.full_name ?? ""; await supabase.from("payments").insert({ customer_id: form.customer_id, amount: Number(form.amount), method: accountMap.get(form.account_id)?.kind === "bank" ? "transfer" : "cash", note: form.description.trim() || (cName + " tahsilat") }); }
      if (editing && form.date && form.date !== new Date(editing.created_at).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" })) { const d = await supabase.rpc("set_cash_movement_date", { _id: editing.id, _date: form.date }); if (d.error) throw d.error; }
      toast.success(editing ? "Hareket güncellendi" : "Hareket kaydedildi"); setOpen(false); await qc.invalidateQueries();
    } catch (e) { toast.error(e instanceof Error ? e.message : "İşlem kaydedilemedi."); } finally { setBusy(false); }
  }
  async function remove() {
    if (!deleting) return; setBusy(true);
    try { const { error } = await revise(deleting, true); if (error) throw error; toast.success("Hareket silindi; bakiyeler güncellendi"); setDeleting(null); await qc.invalidateQueries(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Hareket silinemedi."); } finally { setBusy(false); }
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
    {(section === "bank" || section === "cash" || section === "instruments") && (selectedAccounts.length ? <MoneyTotals values={selectedAccounts.map((a): [string, string] => [`${CASH_ACCOUNT_LABELS[a.kind]} · ${a.name}${a.active ? "" : " · Pasif"}`, formatTL(a.balance)])} /> : !accounts.isPending && <p className="text-sm text-muted-foreground">Bu başlıkta hesap yok.</p>)}
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-semibold">{sections.find(s => s.key === section)?.label} hareketleri</h2><div className="flex flex-wrap gap-2"><Select value={accountFilter} onValueChange={v => { setAccountFilter(v); setPage(0); }}><SelectTrigger className="w-48" aria-label="Hesap filtresi"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tüm hesaplar</SelectItem>{selectedAccounts.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select>{canWrite && <Button onClick={startNew} disabled={accounts.isPending || error}><Plus />Hareket ekle</Button>}</div></div>
    {(section === "in" || section === "out") && <MoneyTotals values={section === "in" ? [["Girenler toplamı", formatTL(secIn)], ["Hareket sayısı", String(rows.length)]] : [["Çıkanlar toplamı", formatTL(secOut)], ["Hareket sayısı", String(rows.length)]]} />}
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4"><div className="relative lg:col-span-2"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-8" placeholder="Akıllı arama: cari, açıklama, başlık, belge no veya tutar…" value={searchText} onChange={e=>{setSearchText(e.target.value);setPage(0);}} /></div><Input type="date" value={dateFrom} onChange={e=>{setDateFrom(e.target.value);setPage(0);}} /><div className="flex gap-1"><Input type="date" value={dateTo} onChange={e=>{setDateTo(e.target.value);setPage(0);}} />{(searchText||dateFrom||dateTo||onlyPartyMoves)&&<Button variant="ghost" size="icon" onClick={()=>{setSearchText("");setDateFrom("");setDateTo("");setOnlyPartyMoves(false);setPage(0);}}><X className="h-4 w-4" /></Button>}</div></div><label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={Boolean(dateFrom||dateTo)||onlyPartyMoves} disabled={Boolean(dateFrom||dateTo)} onChange={e=>{setOnlyPartyMoves(e.target.checked);setPage(0);}} /><span>Sadece carisi (müşteri / tedarikçi) olan işlemleri göster {Boolean(dateFrom||dateTo)?"(tarih seçiliyken otomatik aktif)":""}</span></label><Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Hesap</TableHead><TableHead>Tür / Başlık</TableHead><TableHead>Cari (Müşteri / Tedarikçi)</TableHead><TableHead>Açıklama / Vade</TableHead><TableHead className="text-right">Tutar</TableHead>{canWrite && <TableHead className="text-right">İşlemler</TableHead>}</TableRow></TableHeader><TableBody>{visible.map(m => <TableRow key={m.id}><TableCell className="whitespace-nowrap">{formatDateTime(m.created_at)}</TableCell><TableCell>{accountMap.get(m.account_id)?.name}</TableCell><TableCell>{accountMap.get(m.account_id)?.kind === "bank" ? (m.direction === "in" ? "Gelen Havale" : "Giden Havale") : (m.direction === "in" ? "Giriş" : "Çıkış")}<div className="text-xs text-muted-foreground">{m.category}</div></TableCell><TableCell>{partyNameForMove(m)}</TableCell><TableCell className="max-w-60 whitespace-normal break-words">{m.description || "—"}{m.document_no && <div className="text-xs text-muted-foreground">{m.document_no}</div>}{m.due_date && <div className="text-xs text-muted-foreground">Vade: {formatDate(m.due_date)}</div>}</TableCell><TableCell className={`whitespace-nowrap text-right font-medium ${m.direction === "in" ? "text-primary" : "text-destructive"}`}>{m.direction === "in" ? "+" : "−"}{formatTL(m.amount)}</TableCell>{canWrite && <TableCell><div className="flex justify-end gap-1"><Button variant="ghost" size="icon" aria-label="Hareketi düzenle" title="Hareketi düzenle" onClick={() => startEdit(m)}><Pencil /></Button></div></TableCell>}</TableRow>)}{!visible.length && <TableRow><TableCell colSpan={canWrite ? 7 : 6} className="py-8 text-center text-muted-foreground">{moves.isPending || accounts.isPending ? "Yükleniyor…" : "Bu başlıkta hareket yok."}</TableCell></TableRow>}</TableBody></Table>
    {rows.length > 50 && <div className="flex items-center justify-end gap-3"><Button variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Önceki</Button><span className="text-sm">{page + 1} / {Math.ceil(rows.length / 50)}</span><Button variant="outline" disabled={(page + 1) * 50 >= rows.length} onClick={() => setPage(p => p + 1)}>Sonraki</Button></div>}
    {canWrite && <div className="grid gap-6 border-t pt-5 lg:grid-cols-2"><form onSubmit={addAccount} className="space-y-3"><h2 className="font-semibold">Yeni hesap</h2><Input aria-label="Hesap adı" required maxLength={120} placeholder="Hesap adı" value={accountForm.name} onChange={e => setAccountForm({ ...accountForm, name: e.target.value })} /><Select value={accountForm.kind} onValueChange={kind => setAccountForm({ ...accountForm, kind })}><SelectTrigger aria-label="Hesap türü"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(CASH_ACCOUNT_LABELS).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent></Select><Button type="submit" variant="outline" disabled={busy}><Plus />Hesap ekle</Button></form><form onSubmit={addCategory} className="space-y-3"><h2 className="font-semibold">Gider başlıkları</h2><p className="text-sm text-muted-foreground">{catNames.join(" · ")}</p><Input aria-label="Yeni gider başlığı" required maxLength={80} placeholder="Yeni gider başlığı" value={categoryName} onChange={e => setCategoryName(e.target.value)} /><Button type="submit" variant="outline" disabled={busy}><Plus />Başlık ekle</Button></form></div>}
    <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}><DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto"><DialogHeader><DialogTitle>{editing ? editTitle : "Finansal İşlem Ekle"}</DialogTitle><DialogDescription>{editing ? <><span className="block font-medium text-foreground break-words">{accountMap.get(editing.account_id)?.name ?? "Hesap"} · {editing.direction === "in" ? "Giriş" : "Çıkış"} · {formatTL(Number(editing.amount))}</span>{editing.description && <span className="block break-words">{editing.description}</span>}<span className="block">Kasa, banka ve cari bakiyeler otomatik güncellenir.</span></> : "Kasa, banka ve cari bakiyeler otomatik güncellenir."}</DialogDescription></DialogHeader><form onSubmit={save} className="space-y-3"><div className="space-y-1"><Label>İşlem Türü</Label><Select value={form.mode} onValueChange={v => setForm({ ...form, mode: v, direction: v === "in" ? "in" : "out" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="in">Giriş / Tahsilat / Gelen Havale</SelectItem><SelectItem value="out">Çıkış / Gider / Ödeme / Giden Havale</SelectItem><SelectItem value="virman">Virman (Cari / Hesap Transferi)</SelectItem><SelectItem value="debit_note">Borç Dekontu (Cari Borçlandırma)</SelectItem><SelectItem value="credit_note">Alacak Dekontu (Cari Alacaklandırma)</SelectItem></SelectContent></Select></div>{form.mode === "virman" ? (<><div className="space-y-1"><Label>Kimden (Kaynak Türü)</Label><Select value={form.source_kind} onValueChange={v => setForm({ ...form, source_kind: v, source_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="supplier">Tedarikçi</SelectItem><SelectItem value="cash">Kasa / Banka</SelectItem></SelectContent></Select></div><div className="space-y-1"><Label>Kimden (Kaynak Cari / Hesap)</Label><Select value={form.source_id} onValueChange={v => setForm({ ...form, source_id: v })}><SelectTrigger><SelectValue placeholder="Seçin..." /></SelectTrigger><SelectContent>{(form.source_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : form.source_kind === "supplier" ? (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name })) : (accounts.data ?? []).filter(a => a.active).map(a => ({ id: a.id, name: a.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1"><Label>Kime (Hedef Türü)</Label><Select value={form.target_kind} onValueChange={v => setForm({ ...form, target_kind: v, target_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="supplier">Tedarikçi</SelectItem><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="cash">Kasa / Banka</SelectItem></SelectContent></Select></div><div className="space-y-1"><Label>Kime (Hedef Cari / Hesap)</Label><Select value={form.target_id} onValueChange={v => setForm({ ...form, target_id: v })}><SelectTrigger><SelectValue placeholder="Seçin..." /></SelectTrigger><SelectContent>{(form.target_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : form.target_kind === "supplier" ? (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name })) : (accounts.data ?? []).filter(a => a.active).map(a => ({ id: a.id, name: a.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div></>) : (form.mode === "debit_note" || form.mode === "credit_note") ? (<><div className="space-y-1"><Label>Cari Türü</Label><Select value={form.party_kind} onValueChange={v => setForm({ ...form, party_kind: v, party_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="supplier">Tedarikçi</SelectItem></SelectContent></Select></div><div className="space-y-1"><Label>Cari Hesap</Label><Select value={form.party_id} onValueChange={v => setForm({ ...form, party_id: v })}><SelectTrigger><SelectValue placeholder="Cari seçin..." /></SelectTrigger><SelectContent>{(form.party_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div></>) : (<><AccountSearch title="Kasa / Banka Hesabı" value={form.account_id} disabled={false} onChange={account_id => setForm({ ...form, account_id })} options={(accounts.data ?? []).filter(a => a.active || a.id === form.account_id).map(a => ({ key: a.id, label: CASH_ACCOUNT_LABELS[a.kind] + " · " + a.name }))} /><div className="space-y-1"><Label>Gider / İşlem Başlığı</Label><Select value={form.category} onValueChange={category => setForm({ ...form, category })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{catNames.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}</SelectContent></Select></div><AccountSearch title="Müşteri (Opsiyonel)" placeholder="Müşteri seçilmedi" value={form.customer_id} disabled={false} onChange={customer_id => setForm({ ...form, customer_id, supplier_id: customer_id !== "none" ? "none" : form.supplier_id })} options={[{ key: "none", label: "Müşteri seçilmedi" }, ...(customers.data ?? []).filter(c => c.active || c.id === form.customer_id).map(c => ({ key: c.id, label: c.full_name }))]} /><AccountSearch title="Tedarikçi (Opsiyonel)" placeholder="Tedarikçi seçilmedi" value={form.supplier_id} disabled={false} onChange={supplier_id => setForm({ ...form, supplier_id, customer_id: supplier_id !== "none" ? "none" : form.customer_id })} options={[{ key: "none", label: "Tedarikçi seçilmedi" }, ...(suppliers.data ?? []).filter(sp => sp.active || sp.id === form.supplier_id).map(sp => ({ key: sp.id, label: sp.name }))]} />{isInstrument && <><div className="space-y-1"><Label>Belge numarası</Label><Input required maxLength={100} value={form.document_no} onChange={e => setForm({ ...form, document_no: e.target.value })} /></div><div className="space-y-1"><Label>Vade</Label><Input type="date" required value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></div></>}</>)}<div className="space-y-1"><Label>Tutar ₺</Label><Input type="number" min="0.01" step="0.01" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div><div className="space-y-1"><Label>Tarih</Label><Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></div><div className="space-y-1"><Label>Açıklama (İsteğe bağlı)</Label><Input maxLength={500} placeholder="İsteğe bağlı açıklama" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div><Button type="submit" className="w-full" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</Button>{editing && <Button type="button" variant="destructive" className="w-full" disabled={busy} onClick={() => { setOpen(false); setDeleting(editing); }}><Trash2 />Sil</Button>}</form></DialogContent></Dialog>
    <Dialog open={Boolean(deleting)} onOpenChange={value => { if (!value && !busy) setDeleting(null); }}><DialogContent><DialogHeader><DialogTitle>Hareket silinsin mi?</DialogTitle><DialogDescription>{deleting ? formatTL(deleting.amount) : ""} tutarındaki hareket kaldırılacak ve bakiye etkisi geri alınacak. Bağlı tahsilat, ödeme veya virman da iptal edilir; işlem geçmişi korunur.</DialogDescription></DialogHeader><div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setDeleting(null)}>Vazgeç</Button><Button variant="destructive" disabled={busy} onClick={remove}><Trash2 />{busy ? "Siliniyor…" : "Sil"}</Button></div></DialogContent></Dialog>
  </section>;
}