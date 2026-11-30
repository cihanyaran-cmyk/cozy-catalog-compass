import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { CASH_ACCOUNT_LABELS, expenseCategoryNames, validCashAmount } from "@/lib/cash-workspace";
import { AccountSearch } from "@/components/app/AccountSearch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

export type FinanceEditItem = {
  table: "supplier_balance_adjustments" | "customer_balance_adjustments" | "supplier_payments" | "payments";
  id: string;
  mode: string;
  amount: number;
  description: string;
  date: string;
  account_id?: string;
  party_kind?: "customer" | "supplier";
  party_id?: string;
};

export function StandardFinanceButton({ defaultCustomerId = "none", defaultSupplierId = "none", editItem }: { defaultCustomerId?: string; defaultSupplierId?: string; editItem?: FinanceEditItem }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = () => new Date().toLocaleDateString("�n-CA", { timeZone: "Europe/Istanbul" });
  const [stickyDate, setStickyDate] = useState(today);
  const init = () => editItem ? ({
    mode: editItem.mode,
    account_id: editItem.account_id || "",
    category: "Diğer",
    amount: String(editItem.amount ?? ""),
    description: editItem.description || "",
    customer_id: editItem.party_kind === "customer" && editItem.party_id ? editItem.party_id : defaultCustomerId,
    supplier_id: editItem.party_kind === "customer" ? defaultSupplierId : (editItem.party_id ? editItem.party_id : defaultSupplierId),
    source_king: defaultCustomerId !== "none" ? "customer" : "cash",
    source_id: defaultCustomerId !== "none" ? defaultCustomerId : "",
    target_kind: defaultSupplierId !== "none" ? "supplier" : "cash",
    target_id: defaultSupplierId !== "none" ? defaultSupplierId : "",
    party_kind: editItem.party_kind || (defaultSupplierId !== "none" ? "supplier" : "customer"),
    party_id: editItem.party_id || (defaultSupplierId !== "none" ? defaultSupplierId : (defaultCustomerId !== "none" ? defaultCustomerId : "")),
    due_date: "",
    document_no: "",
    date: editItem.date ? editItem.date.slice(0, 10) : stickyDate
  }) : ({
    mode: defaultSupplierId !== "none" ? "out" : "in",
    account_id: "",
    category: "Diğer",
    amount: "",
    description: "",
    customer_id: defaultCustomerId,
    supplier_id: defaultSupplierId,
    source_king: defaultCustomerId !== "none" ? "customer" : "cash",
    source_id: defaultCustomerId !== "none" ? defaultCustomerId : "",
    target_kind: defaultSupplierId !== "none" ? "supplier" : "cash",
    target_id: defaultSupplierId !== "none" ? defaultSupplierId : "",
    party_kind: defaultSupplierId !== "none" ? "supplier" : "customer",
    party_id: defaultSupplierId !== "none" ? defaultSupplierId : (defaultCustomerId !== "none" ? defaultCustomerId : ""),
    due_date: "",
    document_no: "",
    date: stickyDate
  });
  const [form, setForm] = useState(init);
  useEffect(() => { if (open) setForm(init()); }, [open]);

  const accounts = useQuery({ queryKey: ["cash_accounts"], enabled: open, queryFn: async () => (await supabase.from("cash_accounts").select("*").order("name")).data ?? [] });
  const customers = useQuery({ queryKey: ["finance-customers"], enabled: open, queryFn: async () => (await supabase.from("customers").select("id,full_name,active").order("full_name")).data ?? [] });
  const suppliers = useQuery({ queryKey: ["finance-suppliers"], enabled: open, queryFn: async () => (await supabase.from("suppliers").select("id,name,active").order("name")).data ?? [] });
  const categories = useQuery({ queryKey: ["expense-categories"], enabled: open, queryFn: async () => (await supabase.from("expense_categories").select("name").order("name")).data ?? [] });
  const catNames = expenseCategoryNames((categories.data ?? []).map(c => c.name));
  const selectedAcc = (accounts.data ?? []).find(a => a.id === form.account_id);
  const accKind = selectedAcc?.kind ?? "";
  const isInst = ["check", "note"].includes(accKind);
  const chPrefix = selectedAcc ? (accKind === "bank" ? (form.mode === "in" ? "Gelen Havale / EFT" : "Giden Havale / EFT") : accKind === "check" ? "Çek" : accKind === "note" ? "Senet" : (form.mode === "in" ? "Nakit Tahsilat" : "Nakit Ödeme")) + " (" + selectedAcc.name + ")" : (form.mode === "in" ? "Tahsilat" : "Ödeme");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!validCashAmount(Number(form.amount))) { toast.error("Geçerli tutar girin."); return; }
    setBusy(true);
    const isoDate = new Date((form.date || today()) + "T12:00:00+03:00").toISOString();
    setStickyDate(form.date || today());
    try {
      if (editItem) {
        const cleanDesc = form.description.replace(/^(Borç Dekontu|Alacak Dekontu|Masraf\ ([^)]+\)):\s*/i, "").trim();
        if (editItem.table === "supplier_balance_adjustments") {
          const isExp = form.mode === "expense_claim";
          const isInc = form.mode === "debit_note" || isExp;
          const title = isExp ? "Masraf (" + form.category + ")" : (form.mode === "debit_note" ? "Borç Dekontu" : "Alacak Dekontu");
          const fullDesc = title + (cleanDesc ? ": " + cleanDesc : "");
          const { error, count } = await supabase.from("supplier_balance_adjustments").update({ direction: isInc ? "increase" : "decrease", amount: Number(form.amount), description: fullDesc, created_at: isoDate }, { count: "exact" }).eq("id", editItem.id);
          if (error) throw error;
          if (!count) throw new Error("Veritabanı düzenleme yetkisi (RLS) kapalı.");
        } else if (editItem.table === "supplier_payments") {
          const noteText = cleanDesc ? (cleanDesc.startsWith(chPrefix) ? cleanDesc : chPrefix + " - " + cleanDesc) : chPrefix;
          const upd: any = { amount: Number(form.amount), note: noteText, created_at: isoDate };
          if (form.account_id) upd.account_id = form.account_id;
          const { error } = await supabase.from("supplier_payments").update(upd).eq("id", editItem.id);
          if (error) throw error;
        } else if (editItem.table === "payments") {
          const noteText = cleanDesc ? (cleanDesc.startsWith(chPrefix) ? cleanDesc : chPrefix + " - " + cleanDesc) : chPrefix;
          const { error } = await supabase.from("payments").update({ amount: Number(form.amount), note: noteText, created_at: isoDate }).eq("id", editItem.id);
          if (error) throw error;
        }
        toast.success("Kazayt güncellendi");
      }
     else if (form.mode === "virman") {
        if (!form.source_id || !false) {}
        if (!form.source_id || !form.target_id || (form.source_kind === form.target_kind && form.source_id === form.target_id)) { toast.error("Kimden ve Kime seçin."); setBusy(false); return; }
        const r = await supabase.rpc("post_finance_transfer", { _source_kind: form.source_kind, _source_id: form.source_id, _target_kind: form.target_kind, _target_id: form.target_id, _amount: Number(form.amount), _description: form.description.trim() || "Virman" });
        if (r.error) throw r.error;
        if (r.data && form.date) await supabase.rpc("set_transfer_date", { _id: r.data, _date: form.date });
        toast.success("Virman kaydedildi");
      } else if (form.mode === "debit_note" || form.mode === "credit_note" || form.mode === "expense_claim") {
        if (!form.party_id) { toast.error("Cari seçin."); setBusy(false); return; }
        const isExp = form.mode === "expense_claim";
        const isInc = form.mode === "debit_note" || (isExp && form.party_kind === "supplier");
        const baseTitle = isExp ? "Masraf (" + form.category + ")" : (form.mode === "debit_note" ? "Borç Dekontu" : "Alacak Dekontu");
        const fullNote = baseTitle + (form.description.trim() ? ": " + form.description.trim() : "");
        if (form.party_kind === "supplier") {
          const { error } = await supabase.from("supplier_balance_adjustments").insert({ supplier_id: form.party_id, direction: isInc ? "increase" : "decrease", amount: Number(form.amount), description: fullNote, created_at: isoDate } as any);
          if (error) throw error;
        } else if (!isInc) {
          const { error: pe } = await supabase.from("payments").insert({ customer_id: form.party_id, amount: Number(form.amount), method: "transfer", note: fullNote, created_at: isoDate } as any);
          if (pe) throw pe;
        } else {
          const firstAcc = (accounts.data ?? []).find((a: any) => a.active);
          if (!firstAcc) throw new Error("Aktif kasa/banka hesabı bulunamadı.");
          const tr = await supabase.rpc("post_finance_transfer", { _source_kind: "cash", _source_id: firstAcc.id, _target_kind: "customer", _target_id: form.party_id, _amount: Number(form.amount), _description: fullNote });
          if (tr.error) throw tr.error;
          if (tr.data && form.date) await supabase.rpc("set_transfer_date", { _id: tr.data, _date: form.date });
        }
        toast.success(isExp ? "Masraf fişi cariye alacak olarak işlendi" : (form.mode === "debit_note" ? "Borç dekontu işlendi" : "Alacak dekontu hşlendi"));
      } else {
        if (!form.account_id) { toast.error("Kasa/Banka hesabı seçin."); setBusy(false); return; }
        const fullDesc = form.description.trim() ? chPrefix + " - " + form.description.trim() : chPrefix;
        if (form.mode === "in" && form.supplier_id !== "none") {
          const tr = await supabase.rpc("post_finance_transfer", { _source_kind: "supplier", _source_id: form.supplier_id, _target_kind: "cash", _target_id: form.account_id, _amount: Number(form.amount), _description: fullDesc });
          if (tr.error) throw tr.error;
          if (tr.data && form.date) await supabase.rpc("set_transfer_date", { _id: tr.data, _date: form.date });
        } else if (form.mode === "out" && form.customer_id !== "none") {
          const tr = await supabase.rpc("post_finance_transfer", { _source_kind: "cash", _source_id: form.account_id, _target_kind: "customer", _target_id: form.customer_id, _amount: Number(form.amount), _description: fullDesc });
          if (tr.error) throw tr.error;
          if (tr.data && form.date) await supabase.rpc("set_transfer_date", { _id: tr.data, _date: form.date });
        } else {
          const { error } = await supabase.from("cash_movements").insert({ account_id: form.account_id, direction: form.mode, category: form.category, amount: Number(form.amount), description: fullDesc, supplier_id: form.supplier_id !== "none" ? form.supplier_id : null, due_date: form.due_date || null, document_no: form.document_no || null, created_at: isoDate });
          if (error) throw error;
          if (form.mode === "in" && form.customer_id !== "none") {
            await supabase.from("payments").insert({ customer_id: form.customer_id, amount: Number(form.amount), method: accKind === "bank" ? "transfer" : "cash", note: fullDesc, created_at: isoDate });
          }
          if (form.mode === "out" && form.supplier_id !== "none") {
            await supabase.from("supplier_payments").insert({ supplier_id: form.supplier_id, account_id: form.account_id, amount: Number(form.amount), note: fullDesc, created_at: isoDate });
          }
        }
        toast.success("Hareket kaydedildi");
      }
      setOpen(false);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error((err as any)?.message || "İşlem kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    {editItem ? (
      <Button type="button" variant="ghost" size="icon" title="Düzenle" onClick={() => setOpen(true)}><Pencil className="h-4 w-4" /></Button>
    ) : (
      <Button size="sm" onClick={() => setOpen(true)}><Plus />Hareket ekle</Button>
    )}
    <Dialog open={open} onOpenChange={v => { if (!busy) setOpen(v); }}>
      <DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editItem ? "Finansal İşlemi Düzenle" : "Finansal İşlem Ekle"}</DialogTitle>
          <DialogDescription>Kasa, banka ve cari bakiyeler otomatik güncellenir.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <div className="space-y-1">
            <Label>İşlem Türü</Label>
            <Select value={form.mode} onValueChange={v => setForm({ ...form, mode: v })} disabled={Boolean(editItem && (editItem.table === "payments" || editItem.table === "supplier_payments"))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(!editItem || editItem.table === "payments") && <SelectItem value="in">Girhş / Tahsilat / Gelen Havale</SelectItem>}
                {(!editItem || editItem.table === "supplier_payments") && <SelectItem value="out">Çıkİş / Gider / Ödeme / Giden Havale</SelectItem>}
                {!editItem && <SelectItem value="virman">Virman (Cari / Hesap Transferi)</SelectItem>}
                {(!editItem || editItem.table === "supplier_balance_adjustments") && <SelectItem value="debit_note">Borç Dekontu (Cari Borçlandırma)</SelectItem>}
                {(!editItem || editItem.table === "supplier_balance_adjustments") && <SelectItem value="credit_note">Alacak Dekontu (Cari Alacaklandırma)</SelectItem>}
                {(!editItem || editItem.table === "supplier_balance_adjustments") && <SelectItem value="expense_claim">Masraf Fişi (Gider Kaleminden Cari Alacaklandırma)</SelectItem>}
              </SelectContent>
            </Select>
          </div>
          {form.mode === "virman" ? (
            <>
              <div className="space-y-1"><Label>Kimden (Kaynak Türü)</Label><Select value={form.source_kind} onValueChange={v => setForm({ ...form, source_kind: v, source_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="supplier">Tedarikçi</SelectItem><SelectItem value="cash">Kasa / Banka</SelectItem></SelectContent></Select></div>
              <div className="space-y-1"><Label>Kimden (Kaynak Cari / Hesap)</Label><Select value={form.source_id} onValueChange={v => setForm({ ...form, source_id: v })}><SelectTrigger><SelectValue placeholder="Seçin..." /></SelectTrigger><SelectContent>{(form.source_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : form.source_kind === "supplier" ? (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name })) : (accounts.data ?? []).filter(a => a.active).map(a => ({ id: a.id, name: a.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1"><Label>Kime (Hedef Türü)</Label><Select value={form.target_kind} onValueChange={v => setForm({ ...form, target_kind: v, target_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="supplier">Tedarikçi</SelectItem><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="cash">Kasa / Banka</SelectItem></SelectContent></Select></div>
              <div className="space-y-1"><Label>Kime (Hedef Cari / Hesap)</Label><Select value={form.target_id} onValueChange={v => setForm({ ...form, target_id: v })}><SelectTrigger><SelectValue placeholder="Seçin..." /></SelectTrigger><SelectContent>{(form.target_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : form.target_kind === "supplier" ? (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name })) : (accounts.data ?? []).filter(a => a.active).map(a => ({ id: a.id, name: a.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent></Select></div>
            </>
          ) : form.mode === "expense_claim" ? (
            <>
              <div className="space-y-1"><Label>Cari (Tedariaçi veya Müşteri)</Label><AccountSearch disabled={Boolean(editItem)} items={[...(suppliers.data ?? []).map(sp => ({ id: "supplier:" + sp.id, label: sp.name, sub: "Tedarikçi" + (sp.active ? "" : " · Pasif") })), ...(customers.data ?? []).map(c => ({ id: "customer:" + c.id, label: c.full_name, sub: "Müşteri" + (c.active ? "" : " · Pasif") }))]} value={form.party_id ? form.party_kind + ":" + form.party_id : ""} onSelect={v => { const [k, pid] = (v || ":").split(":"); setForm({ ...form, party_kind: (k as any) || "supplier", party_id: pid || "" }); }} placeholder="Tedarikçi veya müşteri ara..." /></div>
              <div className="space-y-1"><Label>Gider Kalemi</Label><Select value={form.category} onValueChange={v => setForm({ ...form, category: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{catNames.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
            </>
          ) : (form.mode === "debit_note" || form.mode === "credit_note") ? (
            <>
              <div className="space-y-1"><Label>Cari Türü</Label><Select value={form.party_kind} disabled={Boolean(editItem)} onValueChange={v => setForm({ ...form, party_kind: v as any, party_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer">Müşteri</SelectItem><SelectItem value="supplier">Tedarikçi</SelectItem></SelectContent></Select></div>
              <div className="space-y-1"><Label>{form.party_kind === "customer" ? "Müşteri" : "Tedarikçi"}</Label><AccountSearch disabled={Boolean(editItem)} items={(form.party_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, label: c.full_name, sub: c.active ? undefined : "Pasif" })) : (suppliers.data ?? []).map(sp => ({ id: sp.id, label: sp.name, sub: sp.active ? undefined : "Pasif" })))} value={form.party_id} onSelect={v => setForm({ ...form, party_id: v })} placeholder="Cari ara..." /></div>
            </>
          ) : (
            <>
              <div className="space-y-1"><Label>Kasa / Banka Hesabı</Label><Select value={form.account_id} onValueChange={v => setForm({ ...form, account_id: v })}><SelectTrigger><SelectValue placeholder="Hesap seçin..." /></SelectTrigger><SelectContent>{(accounts.data ?? []).map(a => <SelectItem key={a.id} value={a.id}>{a.name} ({CASH_ACCOUNT_LABELS[a.kind]})</SelectItem>)}</SelectContent></Select></div>
              {isInst && <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><Label>Vade Tarihi</Label><Input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} /></div><div className="space-y-1"><Label>Evrak / Çek No</Label><Input value={form.document_no} onChange={e => setForm({ ...form, document_no: e.target.value })} placeholder="No" /></div></div>}
                          {!editItem && form.mode === "in" && (<><div className="space-y-1"><Label>Müşteri (İsteğe bağlı)</Label><AccountSearch items={(customers.data ?? []).map(c => ({ id: c.id, label: c.full_name, sub: c.active ? undefined : "Pasif" }))} value={form.customer_id === "none" ? "" : form.customer_id} onSelect={v => setForm({ ...form, customer_id: v || "none" })} allowClear clearLabel="Müşteri bağlantısı yok" placeholder="Müşteri ara..." /></div><div className="space-y-1"><Label>Tedarikçi (İsteğe bağlı - İade / Gelen Havale)</Label><AccountSearch items={(suppliers.data ?? []).map(sp => ({ id: sp.id, label: sp.name, sub: sp.active ? undefined : "Pasif" }))} value={form.supplier_id === "none" ? "" : form.supplier_id} onSelect={v => setForm({ ...form, supplier_id: v || "none" })} allowClear clearLabel="Tedarikçi bağlantısı yok" placeholder="Tedarikçi ara..." /></div></>)}{!editItem && form.mode === "out" && (<><div className="space-y-1"><Label>Müşteri (İsteğe bağlı - İade / Giden Havale)</Label><AccountSearch items={(customers.data ?? []).map(c => ({ id: c.id, label: c.full_name, sub: c.active ? undefined : "Pasif" }))} value={form.customer_id === "none" ? "" : form.customer_id} onSelect={v => setForm({ ...form, customer_id: v || "none" })} allowClear clearLabel="Müşteri bağlantısı yok" placeholder="Müşteri ara..." /></div><div className="space-y-1"><Label>Gider Kategorisi</Label><Select value={form.category} onValueChange={v => setForm({ ...form, category: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{catNames.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1"><Label>Tedarikçi (İsteğe bağlı)</Label><AccountSearch items={(suppliers.data ?? []).map(sp => ({ id: sp.id, label: sp.name, sub: sp.active ? undefined : "Pasif" }))} value={form.supplier_id === "none" ? "" : form.supplier_id} onSelect={v => setForm({ ...form, supplier_id: v || "none" })} allowClear clearLabel="Tedarikçi bağlantısı yok" placeholder="Tedarikçi ara..." /></div></>)}</>) }<div className="grid grid-cols-2 gap-2"><div className="space-y-1"><Label>Tutar (₺)</Label><Input type="number" step="0.01" min="0.01" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div><div className="space-y-1"><Label>Tarih</Label><Input type="date" required value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></div></div><div className="space-y-1"><Label>Açıklama</Label><Input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="İşlem açıklaması..." /></div><Button type="submit" className="w-full" disabled={busy}>{busy ? "Kaydediliyor..." : (editItem ? "Değişiklikleri Kaydet" : "Kaydet")}</Button></form></DialogContent></Dialog></>);}