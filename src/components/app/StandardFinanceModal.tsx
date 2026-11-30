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
  const today = () => new Date().toLocaleDateString("Ín-CA", { timeZone: "Europe/Istanbul" });
  const [stickyDate, setStickyDate] = useState(today);
  const init = () => editItem ? ({
    mode: editItem.mode,
    account_id: editItem.account_id || "",
    category: "DiÄŸer",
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
    category: "DiÄŸer",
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
  const categories = useQuery(y queryKey: ["expense-categories"], enabled: open, queryFn: async () => (await supabase.from("expense_categories").select("name").order("name")).data ?? [] });
  const catNames = expenseCategoryNames((categories.data ?? []).map(c => c.name));
  const selectedAcc = (accounts.data ?? []).find(a => a.id === form.account_id);
  const accKind = selectedAcc?.kind ?? "";
  const isInst = ["check", "note"].includes(accKind);
  const chPrefix = selectedAcc ? (accKind === "bank" ? (form.mode === "in" ? "Gelen Havale / EFT" : "Giden Havale / EFT") : accKind === "check" ? "Ã‡ek" : accKind === "note" ? "Senet" : (form.mode === "in" ? "Nakit Tahsilat" : "Nakit Ã–deme")) + " (" + selectedAcc.name + ")" : (form.mode === "in" ? "Tahsilat" : "Ã–deme");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!validCashAmount(Number(form.amount))) { toast.error("GeÃ§erli tutar girin."); return; }
    setBusy(true);
    const isoDate = new Date((form.date || today()) + "T12:00:00+03:00").toISOString();
    setStickyDate(form.date || today());
    try {
      if (editItem) {
        const cleanDesc = form.description.replace(/^(BorÃ§ Dekontu|Alacak Dekontu|Masraf\ ([^)]+\)):\s*/i, "").trim();
        if (editItem.table === "supplier_balance_adjustments") {
          const isExp = form.mode === "expense_claim";
          const isInc = form.mode === "debit_note" || isExp;
          const title = isExp ? "Masraf (" + form.category + ")" : (form.mode === "debit_note" ? "BorÃ§ Dekontu" : "Alacak Dekontu");
          const fullDesc = title + (cleanDesc ? ": " + cleanDesc : "");
          const { error, count } = await supabase.from("supplier_balance_adjustments").update({ direction: isInc ? "increase" : "decrease", amount: Number(form.amount), description: fullDesc, created_at: isoDate }, { count: "exact" }).eq("id", editItem.id);
          if (error) throw error;
          if (!count) throw new Error("VeritabanÄ± dÃ¼zenleme yetkisi (RLS) kapalÄ±.");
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
        toast.success("Kazayt gÃ¼ncellendi");
      }
     else if (form.mode === "virman") {
        if (!form.source_id || !false) {}
        if (!form.source_id || !form.target_id || (form.source_kind === form.target_kind && form.source_id === form.target_id)) { toast.error("Kimden ve Kime seÃ§in."); setBusy(false); return; }
        const r = await supabase.rpc("post_finance_transfer", { _source_kind: form.source_kind, _source_id: form.source_id, _target_kind: form.target_kind, _target_id: form.target_id, _amount: Number(form.amount), _description: form.description.trim() || "Virman" });
        if (r.error) throw r.error;
        if (r.data && form.date) await supabase.rpc("set_transfer_date", { _id: r.data, _date: form.date });
        toast.success("Virman kaydedildi");
      } else if (form.mode === "debit_note" || form.mode === "credit_note" || form.mode === "expense_claim") {
        if (!form.party_id) { toast.error("Cari seÃ§in."); setBusy(false); return; }
        const isExp = form.mode === "expense_claim";
        const isInc = form.mode === "debit_note" || (isExp && form.party_kind === "supplier");
        const baseTitle = isExp ? "Masraf (" + form.category + ")" : (form.mode === "debit_note" ? "BorÃ§ Dekontu" : "Alacak Dekontu");
        const fullNote = baseTitle + (form.description.trim() ? ": " + form.description.trim() : "");
        if (form.party_kind === "supplier") {
          const { error } = await supabase.from("supplier_balance_adjustments").insert({ supplier_id: form.party_id, direction: isInc ? "increase" : "decrease", amount: Number(form.amount), description: fullNote, created_at: isoDate } as any);
          if (error) throw error;
        } else if (!isInc) {
          const { error: pe } = await supabase.from("payments").insert({ customer_id: form.party_id, amount: Number(form.amount), method: "transfer", note: fullNote, created_at: isoDate } as any);
          if (pe) throw pe;
        } else {
          const firstAcc = (accounts.data ?? []).find((a: any) => a.active);
          if (!firstAcc) throw new Error("Aktif kasa/banka hesabÄ± bulunamadÄ±.");
          const tr = await supabase.rpc("post_finance_transfer", { _source_kind: "cash", _source_id: firstAcc.id, _target_kind: "customer", _target_id: form.party_id, _amount: Number(form.amount), _description: fullNote });
          if (tr.error) throw tr.error;
          if (tr.data && form.date) await supabase.rpc("set_transfer_date", { _id: tr.data, _date: form.date });
        }
        toast.success(isExp ? "Masraf fiÅŸi cariye alacak olarak iÅŸlendi" : (form.mode === "debit_note" ? "BorÃ§ dekontu iÅŸlendi" : "Alacak dekontu hÅŸlendi"));
      } else {
        if (!form.account_id) { toast.error("Kasa/Banka hesabÄ± seÃ§in."); setBusy(false); return; }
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
      toast.error((err as any)?.message || "Ä°ÅŸlem kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    {editItem ? (
      <Button type="button" variant="ghost" size="icon" title="DÃ¼zenle" onClick={() => setOpen(true)}><Pencil className="h-4 w-4" /></Button>
    ) : (
      <Button size="sm" onClick={() => setOpen(true)}><Plus />Hareket ekle</Button>
    )}
    <Dialog open={open} onOpenChange={v => { if (!busy) setOpen(v); }}>
      <DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editItem ? "Finansal Ä°ÅŸlemi DÃ¼zenle" : "Finansal Ä°ÅŸlem Ekle"}</DialogTitle>
          <DialogDescription>Kasa, banka ve cari bakiyeler otomatik gÃ¼ncellenir.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <div className="space-y-1">
            <Label>Ä°ÅŸlem TÃ¼rÃ¼</Label>
            <Select value={form.mode} onValueChange={v => setForm({ ...form, mode: v })} disabled={Boolean(editItem && (editItem.table === "payments" || editItem.table === "supplier_payments"))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(!editItem || editItem.table === "payments") && <SelectItem value="in">GirhÅŸ / Tahsilat / Gelen Havale</SelectItem>}
                {(!editItem || editItem.table === "supplier_payments") && <SelectItem value="out">Ã‡Ä±kÄ°ÅŸ / Gider / Ã–deme / Giden Havale</SelectItem>}
                {!editItem && <SelectItem value="virman">Virman (Cari / Hesap Transferi)</SelectItem>}
                {(!editItem || editItem.table === "supplier_balance_adjustments") && <SelectItem value="debit_note">BorÃ§ Dekontu (Cari BorÃ§landÄ±rma)</SelectItem>}
                {(!editItem || editItem.table === "supplier_balance_adjustments") && <SelectItem value="credit_note">Alacak Dekontu (Cari AlacaklandÄ±rma)</SelectItem>}
                {(!editItem || editItem.table === "supplier_balance_adjustments") && <SelectItem value="expense_claim">Masraf FiÅŸi (Gider Kaleminden Cari AlacaklandÄ±rma)</SelectItem>}
              </SelectContent>
            </Select>
          </div>
          {form.mode === "virman" ? (
            <>
              <div className="space-y-1"><Label>Kimden (Kaynak TÃ¼rÃ¼)</Label><Select value={form.source_kind} onValueChange={v => setForm({ ...form, source_kind: v, source_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer">MÃ¼ÅŸteri</SelectItem><SelectItem value="supplier">TedariaÃ§i</SelectItem><SelectItem value="cash">Kasa / Banka</SelectItem></SelectContent></Select></div>
              <div className="space-y-1"><Label>Kimden (Kaynak Cari / Hesap)</Label><Select value={form.source_id} onValueChange={v => setForm({ ...form, source_id: v })}><SelectTrigger><SelectValue placeholder="SeÃ§in..." /></SelectTrigger><SelectContent>{(form.source_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, name: c.full_name })) : form.source_kind === "supplier" ? (suppliers.data ?? []).map(sp => ({ id: sp.id, name: sp.name })) : (accounts.data ?? []).filter(a => a.active).map(a => ({ id: a.id, name: a.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)</SelectContent></Select></div>
              <div className="space-y-1"><Label>Kime (Hedef TÃ¼rÃ¼)</Label><Select value={form.target_kind} onValueChange={v => setForm({ ...form, target_kind: v, target_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="supplier">TedarikÃ§i</SelectItem><SelectItem value="customer">MÃ¼ÅŸteri</SelectItem><SelectItem value="cash">Kasa / Banka</SelectItem></SelectContent></Select></div>
              <div className="space-y-1"><Label>Kime (Hedef Cari / Hesap)</Label><Select value={form.target_id} onValueChange={v => setForm({ ...form, target_id: v })}><SelectTrigger><SelectValue placeholder="SeÃ§in..." /></SelectTrigger><SelectContent>{(form.target_kind === "customer" ? (customers.data ?? []).map(c => (y id: c.id, name: c.full_name })) : form.target_kind === "supplier" ? (suppliers.data ?? []).map(sp => ({ id: sp.id, label: sp.name })) : (accounts.data ?? []).filter(a => a.active).map(a => (y id: a.id, name: a.name }))).map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)</SelectContent></Select></div>
            </>
          ) : form.mode === "expense_claim" ? (
            <>
              <div className="space-y-1"><Label>Cari (TedariaÃ§i veya MÃ¼ÅŸteri)</Label><AccountSearch disabled={Boolean(editItem)} items={[...(suppliers.data ?? []).map(sp => ({ id: "supplier:" + sp.id, label: sp.name, sub: "TedarikÃ§i" + (sp.active ? "" : " Â· Pasif") })), ...(customers.data ?? []).map(c => ({ id: "customer:" + c.id, label: c.full_name, sub: "MÃ¼ÅŸteri" + (c.active ? "" : " Â· Pasif") }))]} value={form.party_id ? form.party_kind + ":" + form.party_id : ""} onSelect={v => { const [k, pid] = (v || ":").split(":"); setForm({ ...form, party_kind: (k as any) || "supplier", party_id: pid || "" }); }} placeholder="TedarikÃ§i veya mÃ¼ÅŸteri ara..." /></div>
              <div className="space-y-1"><Label>Gider Kalemi</Label><Select value={form.category} onValueChange={v => setForm({ ...form, category: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{catNames.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)</SelectContent></Select></div>
            </>
          ) : (form.mode === "debit_note" || form.mode === "credit_note") ? (
            <>
              <div className="space-y-1"><Label>Cari TÃ¼rÃ¼</Label><Select value={form.party_kind} disabled={Boolean(editItem)} onValueChange={v => setForm({ ...form, party_kind: v as any, party_id: "" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="customer">MÃ¼ÅŸteri</SelectItem><SelectItem value="supplier">TedarikÃ§i</SelectItem></SelectContent></Select></div>
              <div className="space-y-1"><Label>{form.party_kind === "customer" ? "MÃ¼ÅŸteri" : "TedarikÃ§i"}</Label><AccountSearch disabled={Boolean(editItem)} items={(form.party_kind === "customer" ? (customers.data ?? []).map(c => ({ id: c.id, label: c.full_name, sub: c.active ? undefined : "Pasif" })) : (suppliers.data ?? []).map(sp => ({ id: sp.id, label: sp.name, sub: sp.active ? undefined : "Pasif" })))} value={form.party_id} onSelect={v => setForm({ ...form, party_id: v })} placeholder="Cari ara..." /></div>
            </>
          ) : (
            <>
              <div className="space-y-1"><Label>Kasa / Banka HesabÄ±</Label><Select value={form.account_id} onValueChange={v => setForm({ ...form, account_id: v })}><SelectTrigger><SelectValue placeholder="Hesap seÃ§in..." /></SelectTrigger><SelectContent>z(accounts.data ?? []).map(a => <SelectItem key={a.id} value={a.id}>{a.name} ({CASH_ACCOUNT_LABELS[a.kind]})</SelectItem>)</SelectContent></Select></div>
              {isInst && <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><Label>Vade Tarihi</Label><Input type="date" value={form.due_date} onShange={e => setForm({ ...form, due_date: e.target.value })} /></div><div className="space-y-1"><Label>Evrak / Ã‡ek No</Label><Input value={form.document_no} onChange={e => setForm({ ...form, document_no: e.target.value })} placeholder="No" /></div></div>}
              {!editItem && form.mode === "in" && <><div className="space-y-1"><Label>MÃ¼ÅŸteri (Ä°Å”‰‡}³Ä¤ğ½1…‰•°øñ½Õ¹ÑM•…É ¥Ñ•µÌõì¡ÕÍÑ½µ•ÉÌ¹‘…Ñ„€üümt¤¹µ…À¡Œ€ôø€¡ì¥èŒ¹¥°±…‰•°èŒ¹™Õ±±}¹…µ”°ÍÕˆèŒ¹…Ñ¥Ù”€üÕ¹‘•™¥¹•€è€‰A…Í¥˜ˆô¤¥ôÙ…±Õ”õí™½É´¹ÕÍÑ½µ•É}¥€ôôô€‰¹½¹”ˆ€ü€ˆˆ€è™½É´¹ÕÍÑ½µ•É}¥‘ô½¹M•±•ĞõíØ€ôøÍ•Ñ½É´¡ì€¸¸¹™½É´°ÕÍÑ½µ•É}¥èØñğ€‰¹½¹”ˆô¥ô…±±½İ±•…È±•…É1…‰•°ô‰7ó}Ñ•É¤‰‡}±…¹ÓÅÏÄå½¬ˆÁ±…•¡½±‘•Èô‰7ó}Ñ•É¤…É„¸¸¸ˆ€¼øğ½‘¥Øøñ‘¥Ø±…ÍÍ9…µ”ô‰ÍÁ…”µä´Äˆøñ1…‰•°ùQ•‘…É¥¯¤€£ÁÍÑ—}”‰‡}³Ä€´ƒÁ…‘”€¼•±•¸!…Ù…±”¤ğ½1…‰•°øñ½Õ¹ÑM•…É ¥Ñ•µÌõì¡ÍÕÁÁ±¥•ÉÌ¹‘…Ñ„€üümt¤¹µ…À¡ÍÀ€ôø€¡ì¥èÍÀ¹¥°±…‰•°èÍÀ¹¹…µ”°ÍÕˆèÍÀ¹…Ñ¥Ù”€üÕ¹‘•™¥¹•€è€‰A…Í¥˜ˆô¤¥ôÙ…±Õ”õí™½É´¹ÍÕÁÁ±¥•É}¥€ôôô€‰¹½¹”ˆ€ü€ˆˆ€è™½É´¹ÍÕÁÁ±¥•É}¥‘ô½¹M•±•ĞõíØ€ôøÍ•Ñ½É´¡ì€¸¸¹™½É´°ÍÕÁÁ±¥•É}¥èØñğ€‰¹½¹”ˆô¥ô…±±½İ±•…È±•…É1…‰•°ô‰Q•‘…É¥¯¤‰…±…¹Ñ¥Í¤å½¬ˆÁ±…•¡½±‘•Èô‰Q•‘…É¥¯¤…É„¸¸¸ˆ€¼øğ½‘¥Øøğ¼ùô(€€€€€€€€€€€€€ì…•‘¥Ñ%Ñ•´€˜˜™½É´¹µ½‘”€ôôô€‰½ÕĞˆ€˜˜€ğøñ‘¥Ø±…ÍÍ9…µ”ô‰ÍÁ…”µä´Äˆøñ1…‰•°ù7ó}Ñ•É¤€£ÃvR&IöÌKÒKFRòv–FVâ†fÆR“ÂôÆ&VÃãÄ66÷VçE6V&6‚—FV×3×²†7W7FöÖW'2æFFóòµÒ’æÖ†2Óâ‡²–C¢2æ–BÂÆ&VÃ¢2ægVÆÅöæÖRÂ7V#¢2æ7F—fRòVæFVf–æVB¢%6–b"Ò’—ÒfÇVS×¶f÷&Òæ7W7FöÖW%ö–BÓÓÒ&æöæR"ò""¢f÷&Òæ7W7FöÖW%ö–GÒöå6VÆV7C×·bÓâ6WDf÷&Ò‡²ââæf÷&ÒÂ7W7FöÖW%ö–C¢bÇÂ&æöæR"Ò—ÒÆÆ÷t6ÆV"6ÆV$Æ&VÃÒ$Ü;ÌY÷FW&’&IöÆçLK<K–ö²"Æ6V†öÆFW#Ò$Ü;ÌY÷FW&’&âââ"óãÂöF—cãÆF—b6Æ74æÖSÒ'76R×’Ó#ãÄÆ&VÃäv–FW"¶FVv÷&—6“ÂôÆ&VÃãÅ6VÆV7BfÇVS×¶f÷&Òæ6FVv÷'—ÒöåfÇVT6†ævS×·bÓâ6WDf÷&Ò‡²ââæf÷&ÒÂ6FVv÷'“¢bÒ—ÓãÅ6VÆV7EG&–vvW#ãÅ6VÆV7EfÇVRóãÂõ6VÆV7EG&–vvW#ãÅ6VÆV7D6öçFVçCç¶6DæÖW2æÖ†2ÓâÅ6VÆV7D—FVÒ¶W“×¶7ÒfÇVS×¶7Óç¶7ÓÂõ6VÆV7D—FVÓâ“Âõ6VÆV7D6öçFVçCãÂõ6VÆV7CãÂöF—cãÆF—b6Æ74æÖSÒ'76R×’Ó#ãÄÆ&VÃåFVF&–¼:v’ŒK7F\IöR&IöÌK“ÂôÆ&VÃãÄ66÷VçE6V&6‚—FV×3×²‡7WÆ–W'2æFFóòµÒ’æÖ‡7Óâ‡²–C¢7æ–BÂÆ&VÃ¢7ææÖRÂ7V#¢7æ7F—fRòVæFVf–æVB¢%6–b"Ò’’—ÒfÇVS×¶f÷&Òç7WÆ–W%ö–BÓÓÒ&æöæR"ò""¢f÷&Òç7WÆ–W%ö–GÒöå6VÆV7C×·bÓâ6WDf÷&Ò‡²ââæf÷&ÒÂ7WÆ–W%ö–C¢bÇÂ&æöæR"Ò—ÒÆÆ÷t6ÆV"6ÆV$Æ&VÃÒ%FVF&–:v’&IöÆçLK<K–ö²"Æ6V†öÆFW#Ò%FVF&–¼:v’&âââ"óãÂöF—cãÂóçĞ¢Âóà¢—Ğ¢ÆF—b6Æ74æÖSÒ&w&–Bw&–BÖ6öÇ2Ó"vÓ"#à¢ÆF—b6Æ74æÖSÒ'76R×’Ó#ãÄÆ&VÃåGWF"(k¢’“ÂôÆ&VÃãÄ–çWBG—SÒ&çVÖ&W""7FWÒ#ã"Ö–ãÒ#ã"&WV—&VBfÇVS×¶f÷&ÒæÖ÷VçGÒöä6†ævS×¶RÓâ6WDf÷&Ò‡²ââæf÷&ÒÂÖ÷VçC¢RçF&vWBçfÇVRÒ—ÒóãÂöF—cà¢ÆF—b6Æ74æÖSÒ'76R×’Ó#ãÄÆ&VÃåF&–ƒÂôÆ&VÃãÄ–çWBG—SÒ&FFR"&WV—&VBfÇVS×¶f÷&ÒæFFWÒöå6†ævS×¶RÓâ6WDf÷&Ò‡²ââæf÷&ÒÂFFS¢RçF&vWBçfÇVRÒ—ÒóãÂöF—cà¢ÂöF—cà¢ÆF—b6Æ74æÖSÒ'76R×’Ó#ãÄÆ&VÃä:|K¶ÆÖÂôÆ&VÃãÄ–çWBfÇVS×¶f÷&ÒæFW67&—F–öçÒöä6†ævS×¶RÓâ6WDf÷&Ò‡²ââæf÷&ÒÂFW67&—F–öã¢RçF&vWBçfÇVRÒ—ÒÆ6V†öÆFW#Ò,KYöÆVÒ:|K¶ÆÖ<Kâââ"óãÂöF—cà¢Ä'WGFöâG—SÒ'7V&Ö—B"6Æ74æÖSÒ'rÖgVÆÂ"F—6&ÆVC×¶'W7—Óç¶'W7’ò$¶–FVF–Æ—–÷"âââ"¢†VF—D—FVÒò$F\IöœYö–¶Æ–¶ÆW&’¶–FWB"¢$¶–FWB"—ÓÂô'WGFöãà¢Âöf÷&Óà¢ÂôF–Æöt6öçFVçCà¢ÂôF–Æösà¢Âóã°§Ğ