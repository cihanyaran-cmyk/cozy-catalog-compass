import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const localDate = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });

export function PaymentEditButton({ kind, id, amount, createdAt }: { kind: "customer" | "supplier"; id: string; amount: number; createdAt: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(amount));
  const [date, setDate] = useState(localDate(createdAt));
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const a = Number(value);
    if (!(a > 0) || !date) { toast.error("Tarih ve geçerli tutar girin."); return; }
    setBusy(true);
    const { error } = await supabase.rpc("revise_payment", { _kind: kind, _id: id, _amount: a, _date: date });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(kind === "customer" ? "Tahsilat güncellendi" : "Ödeme güncellendi"); setOpen(false); await qc.invalidateQueries();
  }
  async function remove() {
    if (!window.confirm(kind === "customer" ? "Bu tahsilat silinsin mi? Cari, kasa ve sipariş kalanı geri alınır." : "Bu ödeme silinsin mi? Tedarikçi bakiyesi ve kasa geri alınır.")) return;
    setBusy(true);
    const { error } = await supabase.rpc("cancel_payment", { _kind: kind, _id: id });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(kind === "customer" ? "Tahsilat silindi" : "Ödeme silindi"); setOpen(false); await qc.invalidateQueries();
  }
  return <>
    <Button variant="ghost" size="icon" className="print:hidden" aria-label="Düzenle / sil" title="Düzenle / sil" onClick={() => { setValue(String(amount)); setDate(localDate(createdAt)); setOpen(true); }}><Pencil /></Button>
    <Dialog open={open} onOpenChange={v => { if (!busy) setOpen(v); }}><DialogContent className="max-w-sm"><DialogHeader><DialogTitle>{kind === "customer" ? "Tahsilatı düzenle" : "Ödemeyi düzenle"}</DialogTitle><DialogDescription>Bakiye, kasa ve cari otomatik düzeltilir.</DialogDescription></DialogHeader>
      <form onSubmit={save} className="space-y-3"><div className="space-y-1"><Label htmlFor="pe-date">Tarih</Label><Input id="pe-date" type="date" required value={date} onChange={e => setDate(e.target.value)} /></div><div className="space-y-1"><Label htmlFor="pe-amount">Tutar ₺</Label><Input id="pe-amount" type="number" min="0.01" step="0.01" required value={value} onChange={e => setValue(e.target.value)} /></div><Button type="submit" className="w-full" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</Button><Button type="button" variant="destructive" className="w-full" disabled={busy} onClick={remove}><Trash2 />Sil</Button></form>
    </DialogContent></Dialog>
  </>;
}
