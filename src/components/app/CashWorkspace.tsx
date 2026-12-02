import { TransferEditButton } from "@/components/app/TransferEditButton";
import { AccountSearch } from "@/components/app/AccountSearch";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Wallet, FileText, ArrowDownLeft, ArrowUpRight, Plus, Pencil, Trash2, Layers, AlertTriangle, CheckCircle2 } from "lucide-react";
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
      setSelectedTab(visibleAccounts[0]?.id ?? "all");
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

  const activeAccount = selectedTab && selectedTab !== "all" ? accountMap.get(selectedTab) : null;
  const rows = allMoves
    .filter(m => {
      if (!selectedTab || selectedTab === "all") return true;
      return String(m.account_id) === String(selectedTab);
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const secIn = Math.round(rows.filter(m => m.direction === "in").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const secOut = Math.round(rows.filter(m => m.direction === "out").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const expectedBalance = Math.round((secIn - secOut) * 100) / 100;
  const balanceDiff = activeAccount ? Math.round((Number(activeAccount.balance) - expectedBalance) * 100) / 100 : 0;
  const visible = rows.slice(page * 50, (page + 1) * 50);
  const catNames = expenseCategoryNames((categories.data ?? []).map(c => c.name));
  const error = accounts.isError || moves.isError || suppliers.isError;

  const isVirmanForm = Boolean(form?.id && (form.description.startsWith("Virman ") || form.description.startsWith("Virman düzeltmesi")));
  const formAccount = form ? accountMap.get(form.account_id) : undefined;
  const formTitle = !form ? "" : !form.id ? "Yeni kasa / banka hareketi" : isVirmanForm ? "Virman Kaydını Düzenle" : formAccount?.kind === "bank" ? (form.direction === "in" ? "Gelen Havale Düzenle" : "Giden Havale Düzenle") : (form.direction === "in" ? "Giriş / Tahsilat Düzenle" : "Çıkış / Ödeme Düzenle");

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
          <button
            key={a.id}
            type="button"
            onClick={() => { setSelectedTab(a.id); setPage(0); }}
            className={"flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition " + (selectedTab === a.id ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:bg-muted")}
          >
            {a.kind === "bank" ? <Landmark className="h-4 w-4" /> : a.kind === "cash" ? <Wallet className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
            <span>{a.name}</span>
            <span className="text-xs opacity-80">({formatTL(a.balance)})</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => { setSelectedTab("all"); setPage(0); }}
          className={"flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition " + (selectedTab === "all" ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:bg-muted")}
        >
          <Layers className="h-4 w-4" />
          <span>Tüm Hesaplar</span>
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
            <span>
              <strong>Bakiye Tutarsızlığı Tespit Edildi:</strong> Kayıtlı bakiye <strong>{formatTL(activeAccount.balance)}</strong>, hareketlerden hesaplanan net bakiye <strong>{formatTL(expectedBalance)}</strong> (Fark: <strong>{formatTL(balanceDiff)}</strong>).
            </span>
          </div>
          {canWrite && (
            <Button size="sm" variant="outline" disabled={busy} onClick={syncAccountBalance}>
              <CheckCircle2 className="h-4 w-4" />
              Bakiyeyi Hareketlerle Eşitle
            </Button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-semibold">
          {activeAccount ? CASH_ACCOUNT_LABELS[activeAccount.kind] + " · " + activeAccount.name + " Hareketleri" : "Tüm Hareketler"}
        </h2>
        {canWrite && <Button onClick={startNew} disabled={accounts.isPending || error}><Plus />Hareket ekle</Button>}
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Tarih</TableHead>
            <TableHead>Hesap</TableHead>
            <TableHead>Tür / Başlık</TableHead>
            <TableHead>Cari (Müşteri / Tedarikçi)</TableHead>
            <TableHead>Açıklama / Vade</TableHead>
            <TableHead className="text-right">Tutar</TableHead>
            {canWrite && <TableHead className="text-right">İşlemler</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map(m => (
            <TableRow key={m.id}>
              <TableCell className="whitespace-nowrap">{formatDateTime(m.created_at)}</TableCell>
              <TableCell>{accountMap.get(m.account_id)?.name}</TableCell>
              <TableCell>
                {accountMap.get(m.account_id)?.kind === "bank" ? (m.direction === "in" ? "Gelen Havale" : "Giden Havale") : (m.direction === "in" ? "Giriş" : "Çıkış")}
                <div className="text-xs text-muted-foreground">{m.category}</div>
              </TableCell>
              <TableCell>{partyNameForMove(m)}</TableCell>
              <TableCell className="max-w-60 whitespace-normal break-words">
                {cleanMoveDesc(m.description) || "—"}
                {m.document_no && <div className="text-xs text-muted-foreground">{m.document_no}</div>}
                {m.due_date && <div className="text-xs text-muted-foreground">Vade: {formatDate(m.due_date)}</div>}
              </TableCell>
              <TableCell className={"whitespace-nowrap text-right font-medium " + (m.direction === "in" ? "text-primary" : "text-destructive")}>
                {m.direction === "in" ? "+" : "−"}{formatTL(m.amount)}
              </TableCell>
              {canWrite && (
                <TableCell>
                  <div className="flex justify-end gap-1">
                    {(() => {
                      const tr = (transfers.data ?? []).find(x => (m.description ?? "").includes(x.id) || m.ref_id === x.id);
                      return tr ? (
                        <TransferEditButton transfer={{ ...tr, cancelled_at: (tr as { cancelled_at?: string | null }).cancelled_at ?? null }} customers={(customers.data ?? []) as any} suppliers={(suppliers.data ?? []) as any} accounts={(accounts.data ?? []) as any} />
                      ) : (
                        <Button variant="ghost" size="icon" aria-label="Hareketi düzelt" title="Hareketi düzelt" onClick={() => startEdit(m)}><Pencil /></Button>
                      );
                    })()}
                    <Button variant="ghost" size="icon" aria-label="Hareketi sil" title="Hareketi sil" onClick={() => setDeleting(m)}><Trash2 className="text-destructive" /></Button>
                  </div>
                </TableCell>
              )}
            </TableRow>
          ))}
          {!visible.length && (
            <TableRow>
              <TableCell colSpan={canWrite ? 7 : 6} className="py-8 text-center text-muted-foreground">
                {moves.isPending || accounts.isPending ? "Yükleniyor…" : "Bu hesapta hareket yok."}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      {rows.length > 50 && (
        <div className="flex items-center justify-end gap-3">
          <Button variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>Önceki</Button>
          <span className="text-sm">{page + 1} / {Math.ceil(rows.length / 50)}</span>
          <Button variant="outline" disabled={(page + 1) * 50 >= rows.length} onClick={() => setPage(p => p + 1)}>Sonraki</Button>
        </div>
      )}

      {canWrite && (
        <div className="grid gap-6 border-t pt-5 lg:grid-cols-2">
          <form onSubmit={addAccount} className="space-y-3">
            <h2 className="font-semibold">Yeni hesap</h2>
            <Input aria-label="Hesap adı" required maxLength={120} placeholder="Hesap adı" value={accountForm.name} onChange={e => setAccountForm({ ...accountForm, name: e.target.value })} />
            <Select value={accountForm.kind} onValueChange={kind => setAccountForm({ ...accountForm, kind })}>
              <SelectTrigger aria-label="Hesap türü"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(CASH_ACCOUNT_LABELS).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent>
            </Select>
            <Button type="submit" variant="outline" disabled={busy}><Plus />Hesap ekle</Button>
          </form>
          <form onSubmit={addCategory} className="space-y-3">
            <h2 className="font-semibold">Gider başlıkları</h2>
            <p className="text-sm text-muted-foreground">{catNames.join(" · ")}</p>
            <Input aria-label="Yeni gider başlığı" required maxLength={80} placeholder="Yeni gider başlığı" value={categoryName} onChange={e => setCategoryName(e.target.value)} />
            <Button type="submit" variant="outline" disabled={busy}><Plus />Başlık ekle</Button>
          </form>
        </div>
      )}

      <Dialog open={Boolean(form)} onOpenChange={value => { if (!value && !busy) setForm(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{formTitle}</DialogTitle>
            <DialogDescription>
              {form?.id ? (
                <span>
                  {formAccount ? `${formAccount.name} · ` : ""}
                  {form.direction === "in" ? "Para girişi" : "Para çıkışı"} · {form.amount ? formatTL(Number(form.amount)) : "—"}
                  {form.description ? ` — ${cleanMoveDesc(form.description)}` : ""}
                </span>
              ) : "Kasa, banka ve çek/senet hareketi kaydedin."}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <form onSubmit={save} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>Tarih</Label><Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} required /></div>
                <div className="space-y-1"><Label>Hesap</Label>
                  <Select value={form.account_id} onValueChange={account_id => setForm({ ...form, account_id })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{(accounts.data ?? []).filter(a => a.active || a.id === form.account_id).map(a => <SelectItem key={a.id} value={a.id}>{a.name} ({formatTL(a.balance)})</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1"><Label>Yön</Label>
                  <Select value={form.direction} onValueChange={v => setForm({ ...form, direction: v as "in" | "out" })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="in"><span className="inline-flex items-center gap-1"><ArrowDownLeft className="h-3.5 w-3.5" />{accountMap.get(form.account_id)?.kind === "bank" ? "Gelen Havale" : "Giriş"}</span></SelectItem>
                      <SelectItem value="out"><span className="inline-flex items-center gap-1"><ArrowUpRight className="h-3.5 w-3.5" />{accountMap.get(form.account_id)?.kind === "bank" ? "Giden Havale" : "Çıkış"}</span></SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>Tutar (₺)</Label><Input required type="number" step="0.01" min="0.01" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
                <div className="space-y-1"><Label>Başlık / kategori</Label>
                  <Select value={form.category} onValueChange={category => setForm({ ...form, category })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{catNames.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>Tedarikçi (isteğe bağlı)</Label>
                  <AccountSearch title="Tedarikçi" options={[{ key: "none", label: "Yok" }, ...(suppliers.data ?? []).filter(s => s.active).map(s => ({ key: s.id, label: s.name }))]} value={form.supplier_id} onChange={supplier_id => setForm({ ...form, supplier_id })} />
                </div>
                <div className="space-y-1"><Label>Belge / çek no</Label><Input maxLength={80} placeholder="İsteğe bağlı" value={form.document_no} onChange={e => setForm({ ...form, document_no: e.target.value })} /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>Vade tarihi (çek/senet)</Label><Input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></div>
                <div className="space-y-1"><Label>Açıklama</Label><Input maxLength={400} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" disabled={busy} onClick={() => setForm(null)}>Vazgeç</Button>
                <Button type="submit" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleting)} onOpenChange={value => { if (!value && !busy) setDeleting(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hareket silinsin mi?</DialogTitle>
            <DialogDescription>{deleting ? formatTL(deleting.amount) : ""} tutarındaki hareket kaldırılacak ve bakiye etkisi geri alınacak.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setDeleting(null)}>Vazgeç</Button>
            <Button variant="destructive" disabled={busy} onClick={remove}><Trash2 />{busy ? "Siliniyor…" : "Sil"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
