import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
export function PurchaseApproval({ purchase }: { purchase: { id: string; doc_no: number; status: string; archived_at: string | null; supplier_approval_required: boolean; supplier_approved_at: string | null } }) {
 const qc = useQueryClient(); const { hasRole } = useAuth(); const [busy, setBusy] = useState(false);
 const canWrite = hasRole("accounting") || hasRole("warehouse");
 const open = ["draft","ordered"].includes(purchase.status) && !purchase.archived_at;
 async function save(required: boolean, approve = false) {
  if (approve && !window.confirm("Tedarikçi onayını aldığınızı kaydetmek istiyor musunuz?")) return;
  setBusy(true); const { error } = await supabase.rpc("set_purchase_approval", { _purchase: purchase.id, _required: required, _approve: approve });
  if (error) toast.error(error.message); else await qc.invalidateQueries(); setBusy(false);
 }
 return <div className="mt-2 space-y-2 text-xs"><label className="flex items-center gap-2"><Switch aria-label={`Tedarikçi onayı alınsın ${purchase.doc_no}`} checked={purchase.supplier_approval_required} disabled={busy || !open || !canWrite} onCheckedChange={v => save(v)} />Onay {purchase.supplier_approval_required ? "alınsın" : "alınmasın"}</label>{purchase.supplier_approval_required && (purchase.supplier_approved_at ? <span>Onay kaydedildi</span> : open && canWrite ? <Button variant="outline" size="sm" disabled={busy} onClick={() => save(true,true)}>Alınan onayı kaydet</Button> : <span>Onay bekleniyor</span>)}</div>;
}
