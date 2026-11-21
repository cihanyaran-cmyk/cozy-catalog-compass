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
  if (!window.confirm(archived ? "Belge arşivden geri alınsın mı?" : "Belge arşivlensin mi? Stok, tahsilat ve cari geçmişi korunur.")) return;
  setBusy(true); const { error } = await supabase.rpc("archive_document", { _kind: kind, _id: id, _archive: !archived }); setBusy(false);
  if (error) { toast.error(error.message); return; }
  toast.success(archived ? "Belge geri alındı" : "Belge arşivlendi"); await qc.invalidateQueries(); onDone?.();
 }
 return <Button type="button" size="icon" variant="ghost" title={archived ? "Arşivden geri al" : "Sil / arşivle"} aria-label={archived ? "Arşivden geri al" : "Sil / arşivle"} disabled={busy} onClick={submit}>{archived ? <Undo2 /> : <Trash2 />}</Button>;
}
