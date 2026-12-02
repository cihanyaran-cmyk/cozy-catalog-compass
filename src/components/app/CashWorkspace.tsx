import { TransferEditButton } from "@/components/app/TransferEditButton";
import { AccountSearch } from "@/components/app/AccountSearch";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Wallet, FileText, ArrowDownLeft, ArrowUpRight, Plus, Pencil, Trash2, Layers, AlertTriangle, CheckCircle2, Printer, Search, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import { CASH_ACCOUNT_LABELS, expenseCategoryNames, validCashAmount } from "@/lib/cash-workspace";
import { formatTL, formatDate, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Movement = Tables<"cash_movements">;
type FormState = { id: string; account_id: string; direction: "in" | "out"; amount: string; category: string; supplier_id: string; due_date: string; document_no: string; description: string; date: string };

const EMPTY: FormState = { id: "", account_id: "", direction: "out", amount: "", category: "Genel Gider", supplier_id: "none", due_date: "", document_no: "", description: "", date: new Date().toISOString().slice(0, 10) };

export function CashWorkspace() {
  const qc = useQueryClient();
  const canWrite = useAuth().hasRole("accounting");
  const [selectedTab, setSelectedTab] = useState<string>("");
  const [searchText, setSearchText] = useState("");
  const [dirFilter, setDirFilter] = useState<"all" | "in" | "out">("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [onlyPartyMoves, setOnlyPartyMoves] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [accountForm, setAccountForm] = useState({ name: "", kind: "cash" });
  const [categoryName, setCategoryName] = useState("");
  const [deleting, setDeleting] = useState<Movement | null>(null);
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

  const allMoves = moves.data ?? [];
  const visibleAccounts = (accounts.data ?? []).filter(a => a.active || Number(a.balance) !== 0 || allMoves.some(m => m.account_id === a.id));

  useEffect(() => {
    if (!visibleAccounts.length) return;
    if (!selectedTab || (selectedTab !== "all" && !visibleAccounts.some(a => a.id === selectedTab))) {
      setSelectedTab(visibleAccounts[0].id);
    }
  }, [visibleAccounts.map(a => a.id).join(","), selectedTab]);

  const accountMap = new Map((accounts.data ?? []).map(a => [a.id, a]));
  const supplierMap = new Map((suppliers.data ?? []).map(s => [s.id, s.name]));
  const customerMap = new Map((customers.data ?? []).map(c => [c.id, c.full_name]));

  const partyNameForMove = (m: Movement) => {
    if (m.supplier_id) return supplierMap.get(m.supplier_id) || "—";
    const desc = String(m.description || "");
    const mTime = new Date(m.created_at || 0).getTime();
    const tr = (transfers.data ?? []).find((t: any) => desc.indexOf(t.id) !== -1 || (m.ref_id && t.id === m.ref_id) || (Number(t.amount) === Number(m.amount) && Math.floor(Math.abs(new Date(t.created_at || 0).getTime() - mTime) / 86400000) === 0 && (t.source_kind === "customer" || t.target_kind === "customer")));
    if (tr) {
      if (tr.source_kind === "customer") return customerMap.get(tr.source_id) || "—";
      if (tr.target_kind === "customer") return customerMap.get(tr.target_id) || "—";
      if (tr.source_kind === "supplier") return supplierMap.get(tr.source_id) || "—";
      if (tr.target_kind === "supplier") return supplierMap.get(tr.target_id) || "—";
    }
    if (m.direction === "in") {
      const py = (custPayments.data ?? []).find((p: any) => (m.ref_id && p.id === m.ref_id) || (Number(p.amount) === Number(m.amount) && Math.floor(Math.abs(new Date(p.created_at || 0).getTime() - mTime) / 86400000) === 0));
      if (py && py.customer_id) return customerMap.get(py.customer_id) || "—";
    }
    return "—";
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

  const dueBadge = (due: string | null) => {
    if (!due) return null;
    const days = Math.ceil((new Date(due + "T23:59:59").getTime() - Date.now()) / 86400000);
    if (days < 0) return <span className="ml-1.5 rounded bg-destructive/15 px-1.5 py-0.5 text-[11px] font-medium text-destructive">Vadesi Geçti</span>;
    if (days <= 7) return <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">{days === 0 ? "Bugün" : `${days} gün kaldı`}</span>;
    return null;
  };

  const activeAccount = selectedTab !== "all" ? accountMap.get(selectedTab) : null;
  const accountRows = allMoves.filter(m => selectedTab === "all" || String(m.account_id) === String(selectedTab));
  const accIn = Math.round(accountRows.filter(m => m.direction === "in").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const accOut = Math.round(accountRows.filter(m => m.direction === "out").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const expectedBalance = Math.round((accIn - accOut) * 100) / 100;
  const balanceDiff = activeAccount ? Math.round((Number(activeAccount.balance) - expectedBalance) * 100) / 100 : 0;

  const q = searchText.trim().toLocaleLowerCase("tr-TR");
  const hasDateFilter = Boolean(dateFrom || dateTo);
  const rows = accountRows.filter(m => {
    if (dirFilter !== "all" && m.direction !== dirFilter) return false;
    const dStr = String(m.created_at || "").slice(0, 10);
    if (dateFrom && dStr < dateFrom) return false;
    if (dateTo && dStr > dateTo) return false;
    const party = partyNameForMove(m);
    if ((hasDateFilter || onlyPartyMoves) && party === "—") return false;
    if (q) {
      const accName = accountMap.get(m.account_id)?.name || "";
      const hay = `${accName} ${party} ${cleanMoveDesc(m.description)} ${m.category} ${m.document_no || ""} ${m.amount}`.toLocaleLowerCase("tr-TR");
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const secIn = Math.round(rows.filter(m => m.direction === "in").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const secOut = Math.round(rows.filter(m => m.direction === "out").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const visible = rows.slice(page * 50, (page + 1) * 50);
  const catNames = expenseCategoryNames((categories.data ?? []).map(c => c.name));
  const error = accounts.isError || moves.isError || suppliers.isError;

  const isVirmanForm = Boolean(form?.id && (form.description.startsWith("Virman ") || form.description.startsWith("Virman düzeltmesi")));
  const formAccount = form ? accountMap.get(form.account_id) : undefined;
  function printStatement() {
    const w = window.open("", "_blank");
    if (!w) { toast.error("Açılır pencere engellendi."); return; }
    const title = activeAccount ? `${activeAccount.name} Hesap Ekstresi` : "Tüm Hesaplar Kasa & Banka Ekstresi";
    const trHtml = rows.map(m => `<tr><td>${formatDateTime(m.created_at)}</td><td>${accountMap.get(m.account_id)?.name || ""}</td><td>${partyNameForMove(m)}</td><td>${cleanMoveDesc(m.description) || m.category}</td><td style="text-align:right;color:${m.direction === "in" ? "#0a7" : "#c22"}">${m.direction === "in" ? "+" : "-"}${formatTL(m.amount)}</td></tr>`).join("");
    w.document.write(`<html><head><title>${title}</title><style>body{font-family:sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;margin-top:16px;font-size:12px}th,td{border:1px solid #ddd;padding:6px 8px;text-align:left}th{background:#f5f5f5}</style></head><body><h2>${title}</h2><p>Tarih: ${new Date().toLocaleDateString("tr-TR")} | Giriş: <b>${formatTL(secIn)}</b> | Çıkış: <b>${formatTL(secOut)}</b>${activeAccount ? ` | Güncel Bakiye: <b>${formatTL(activeAccount.balance)}</b>` : ""}</p><table><thead><tr><th>Tarih</th><th>Hesap</th><th>Cari</th><th>Açıklama</th><th style="text-align:right">Tutar</th></tr></thead><tbody>${trHtml}</tbody></table><script>window.print()</script></body></html>`);
    w.document.close();
  }

  function startNew() {
    const first = activeAccount ?? visibleAccounts.find(a => a.active) ?? accounts.data?.[0];
    if (!first) { toast.error("Önce bir kasa veya banka hesabı açın."); return; }
    setForm({ ...EMPTY, account_id: first.id, date: new Date().toISOString().slice(0, 10) });
  }

  function startEdit(m: Movement) {
    setForm({ id: m.id, account_id: m.account_id, direction: m.direction as "in" | "out", amount: String(m.amount), category: m.category, supplier_id: m.supplier_id ?? "none", due_date: m.due_date ?? "", document_no: m.document_no ?? "", description: m.description ?? "", date: new Date(m.created_at).toISOString().slice(0, 10) });
  }

  async function syncAccountBalance() {
    if (!activeAccount) return;
    setBusy(true);
    try {
      const { error } = await supabase.from("cash_accounts").update({ balance: expectedBalance }).eq("id", activeAccount.id);
      if (error) throw error;
      toast.success("Hesap bakiyesi hareket toplamıyla (" + formatTL(expectedBalance) + ") eşitlendi.");
      await qc.invalidateQueries();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bakiye güncellenemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    const amount = Number(form.amount);
    if (!validCashAmount(amount)) { toast.error("Tutar sıfırdan büyük olmalı."); return; }
    const supplier = form.supplier_id === "none" ? null : form.supplier_id;
    setBusy(true);
    try {
      const isoDate = form.date ? new Date(form.date + "T12:00:00").toISOString() : new Date().toISOString();
      if (form.id) {
        const { error } = await supabase.rpc("revise_cash_movement", { _id: form.id, _account: form.account_id, _direction: form.direction, _amount: amount, _category: form.category, _description: form.description.trim(), _cancel: false });
        if (error) throw error;
        await supabase.from("cash_movements").update({ supplier_id: supplier, due_date: form.due_date || null, document_no: form.document_no.trim() || null, created_at: isoDate }).eq("id", form.id);
        toast.success("Hareket düzeltildi");
      } else {
        const { error } = await supabase.from("cash_movements").insert({ account_id: form.account_id, direction: form.direction, amount, category: form.category, supplier_id: supplier, due_date: form.due_date || null, document_no: form.document_no.trim() || null, description: form.description.trim(), created_at: isoDate });
        if (error) throw error;
        toast.success("Hareket kaydedildi");
      }
      setForm(null);
      await qc.invalidateQueries();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Hareket kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("revise_cash_movement", { _id: deleting.id, _account: deleting.account_id, _direction: deleting.direction, _amount: Number(deleting.amount), _category: deleting.category, _description: deleting.description ?? "", _cancel: true });
      if (error) throw error;
      toast.success("Hareket silindi; bakiyeler güncellendi");
      setDeleting(null);
      await qc.invalidateQueries();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Hareket silinemedi.");
    } finally {
      setBusy(false);
    }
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

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {visibleAccounts.map(a => (
          <button key={a.id} type="button" onClick={() => { setSelectedTab(a.id); setPage(0); }} className={"flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition " + (selectedTab === a.id ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:bg-muted")}>
            {a.kind === "bank" ? <Landmark className="h-4 w-4" /> : a.kind === "cash" ? <Wallet className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
            <span>{a.name}</span>
            <span className="text-xs opacity-80">({formatTL(a.balance)})</span>
          </button>
        ))}
        <button type="button" onClick={() => { setSelectedTab("all"); setPage(0); }} className={"flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition " + (selectedTab === "all" ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:bg-muted")}>
          <Layers className="h-4 w-4" /><span>Tüm Hesaplar</span>
        </button>
      </div>

      {error && <p role="alert" className="text-destructive">Finans bilgileri yüklenemedi.</p>}

      {activeAccount ? (
        <MoneyTotals values={[["Hesap Girişleri", formatTL(secIn)], ["Hesap Çıkışları", formatTL(secOut)], ["Güncel Bakiye", formatTL(activeAccount.balance)]]} />
      ) : (
        <MoneyTotals values={[["Toplam Girişler", formatTL(secIn)], ["Toplam Çıkışlar", formatTL(secOut)], ["Hareket Sayısı", String(rows.length)]]} />
      )}

      {activeAccount && !moves.isPending && Math.abs(balanceDiff) >= 0.01 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span><strong>Bakiye Tutarsızlığı Tespit Edildi:</strong> Kayıtlı bakiye <strong>{formatTL(activeAccount.balance)}</strong>, hareketlerden hesaplanan net bakiye <strong>{formatTL(expectedBalance)}</strong> (Fark: <strong>{formatTL(balanceDiff)}</strong>).</span>
          </div>
          {canWrite && <Button size="sm" variant="outline" disabled={busy} onClick={syncAccountBalance}><CheckCircle2 className="h-4 w-4" />Bakiyeyi Hareketlerle Eşitle</Button>}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-semibold">{activeAccount ? CASH_ACCOUNT_LABELS[activeAccount.kind] + " · " + activeAccount.name + " Hareketleri" : "Tüm Hareketler"}</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={printStatement}><Printer className="h-4 w-4" />Ekstre Yazdır (A4)</Button>
          {canWrite && <Button onClick={startNew} disabled={accounts.isPending || error}><Plus />Hareket ekle</Button>}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Akıllı arama: cari, açıklama, başlık, belge no veya tutar…" value={searchText} onChange={e => { setSearchText(e.target.value); setPage(0); }} />
        </div>
        <Select value={dirFilter} onValueChange={v => { setDirFilter(v as "all" | "in" | "out"); setPage(0); }}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Tüm Giriş / Çıkışlar</SelectItem><SelectItem value="in">Sadece Giriş (Tahsilat / Gelen)</SelectItem><SelectItem value="out">Sadece Çıkış (Ödeme / Giden)</SelectItem></SelectContent>
        </Select>
        <Input type="date" aria-label="Başlangıç tarihi" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setPage(0); }} />
        <div className="flex gap-1">
