import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
export function ArchiveButton({ kind, id, archived = false, onDone }: { kind: "sale" | "purchase"; id: string; archived?: boolean; onDone?: () => void }) {
 const { hasRole } = useAuth(); const qc = useQueryClient(); const [busy, setBusy] = useState(false);
 const allowed = kind === "sale" ? hasRole("sales") || hasRole("accounting") : hasRole("warehouse") || hasRole("accounting");
 if (!allowed) return null;
 async function submit() {
  if (!window.confirm(archived ? "Belge arşivden geri alınsın mı?" : (kind === "purchase" ? "Satınalma belgesi silinsin/arşivlensin mi? Teslim alınmışsa depodaki stoğu da geri düşülecektir." : "Belge arşivlensin mi? Stok, tahsilat ve cari geçmişi korunur."))) return;
  setBusy(true); if (kind === "purchase" && !archived) { await supabase.from("production_orders").update({ state: "ready", accepted_at: new Date().toISOString() }).eq("purchase_id", id); } let { error }: { error: { message: string } | null } = await supabase.rpc("archive_document", { _kind: kind, _id: id, _archive: !archived }); if (error && kind === "purchase") { const fb = await supabase.from("purchase_orders").update({ archived_at: !archived ? new Date().toISOString() : null }, { count: "exact" }).eq("id", id); error = fb.error ?? (!fb.count ? new Error("Veritabanı RLS izni gerekli") : null); } setBusy(false); if (error) { toast.error(error.message); return; }
  if (kind === "purchase") { const { data: poInfo } = await supabase.from("purchase_orders").select("id,doc_no,warehouse_id,received_at").eq("id", id).single(); if (poInfo && poInfo.received_at && poInfo.warehouse_id) { const { data: pItems } = await supabase.from("purchase_items").select("product_id,quantity").eq("purchase_id", id); for (const it of (pItems || [])) { if (Number(it.quantity) > 0) { await supabase.from("stock_movements").insert({ product_id: it.product_id, warehouse_id: poInfo.warehouse_id, movement_type: archived ? "in" : "out", quantity: Number(it.quantity), note: (archived ? "Satınalma Geri Alma #" : "Satınalma Silme / İptal #") + poInfo.doc_no }); } } } } toast.success(archived ? "Belge geri alındı ve stok güncellendi" : (kind === "purchase" ? "Satınalma silindi ve depodan düşüldü" : "Belge arşivlendi")); await qc.invalidateQueries(); onDone?.();
 }
 return <Button type="button" size="icon" variant="ghost" title={archived ? "Arşivden geri al" : "Sil / arşivle"} aria-label={archived ? "Arşivden geri al" : "Sil / arşivle"} disabled={busy} onClick={submit}>{archived ? <Undo2 /> : <Trash2 />}</Button>;
}
