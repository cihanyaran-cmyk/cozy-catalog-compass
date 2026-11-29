import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import type { EditableTransfer } from "@/lib/transfer-history";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

export function usePartyTransfers(kind: "customer" | "supplier", id: string) {
  return useQuery({ queryKey: ["finance-transfers", kind, id], queryFn: async () => {
    const { data, error } = await supabase.from("finance_transfers").select("id,amount,description,cancelled_at,created_at,source_kind,source_id,target_kind,target_id")
      .or(`and(source_kind.eq.${kind},source_id.eq.${id}),and(target_kind.eq.${kind},target_id.eq.${id})`);
    if (error) throw error;
    return data ?? [];
  } });
}

export function TransferEditButton({ transfer }: { transfer: EditableTransfer }) {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(transfer.amount));
  const [description, setDescription] = useState(transfer.description);
  const toDay = (v?: string) => v ? new Date(v).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) : "";
  const [date, setDate] = useState(toDay(transfer.created_at));
  const [busy, setBusy] = useState(false);
  if (!hasRole("accounting") || transfer.cancelled_at) return null;

  async function revise(cancel: boolean) {
    if (cancel && !window.confirm("Bu virman silinsin mi? Hesaplar otomatik geri alınır.")) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("revise_transfer", { _id: transfer.id, _amount: Number(amount), _description: description, _cancel: cancel });
      if (error) { toast.error(error.message); return; }
      if (!cancel && date && date !== toDay(transfer.created_at)) {
        const r = await supabase.rpc("set_transfer_date", { _id: transfer.id, _date: date });
        if (r.error) { toast.error("Tutar kaydedildi ama tarih değiştirilemedi: " + r.error.message); await qc.invalidateQueries(); return; }
      }
      toast.success(cancel ? "Virman silindi" : "Virman güncellendi");
      setOpen(false);
      await qc.invalidateQueries();
    } catch {
      toast.error("Virman kaydedilemedi. Lütfen tekrar deneyin.");
    } finally { setBusy(false); }
  }

  return <span className="inline-flex shrink-0 align-middle print:hidden">
    <Button variant="ghost" size="icon" aria-label="Virmanı düzenle" title="Virmanı düzenle" disabled={busy} onClick={() => { setAmount(String(transfer.amount)); setDescription(transfer.description); setDate(toDay(transfer.created_at)); setOpen(true); }}><Pencil /></Button>
    <Button variant="ghost" size="icon" aria-label="Virmanı sil" title="Virmanı sil" className="text-destructive" disabled={busy} onClick={() => void revise(true)}><Trash2 /></Button>
    <Dialog open={open} onOpenChange={v => { if (!busy) setOpen(v); }}>
      <DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto"><DialogHeader><DialogTitle>Virmanı düzenle</DialogTitle><DialogDescription>Kasa, banka ve cari bakiyeler otomatik düzeltilir.</DialogDescription></DialogHeader>
        <form onSubmit={e => { e.preventDefault(); void revise(false); }} className="space-y-3">
          <div className="space-y-1"><Label htmlFor={`${fieldId}-amount`}>Tutar ₺</Label><Input id={`${fieldId}-amount`} type="number" min="0.01" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor={`${fieldId}-date`}>Tarih</Label><Input id={`${fieldId}-date`} type="date" required value={date} onChange={e => setDate(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor={`${fieldId}-note`}>Açıklama</Label><Input id={`${fieldId}-note`} minLength={3} maxLength={500} required value={description} onChange={e => setDescription(e.target.value)} /></div>
          <Button type="submit" className="w-full" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</Button>
          <Button type="button" variant="destructive" className="w-full" disabled={busy} onClick={() => void revise(true)}><Trash2 />Sil</Button>
        </form>
      </DialogContent>
    </Dialog>
  </span>;
}