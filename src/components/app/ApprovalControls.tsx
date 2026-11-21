import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { Switch } from "@/components/ui/switch";
export function ApprovalControls({ sale }: { sale: { id: string; customer_approval_required: boolean; supplier_approval_required: boolean; confirmed_at: string | null } }) {
 const qc = useQueryClient(); const { hasRole } = useAuth(); const [busy, setBusy] = useState(false);
 async function change(audience: "customer" | "supplier", required: boolean) {
  setBusy(true); const { error } = await supabase.rpc("set_approval_requirement", { _sale: sale.id, _audience: audience, _required: required });
  if (error) toast.error(error.message); else await qc.invalidateQueries(); setBusy(false);
 }
 return <div className="flex flex-wrap gap-5 print:hidden">{(["customer", "supplier"] as const).map(a => <label key={a} className="flex items-center gap-2 text-sm"><Switch aria-label={a === "customer" ? "Müşteri onayı alınsın" : "Tedarikçi onayı alınsın"} checked={a === "customer" ? sale.customer_approval_required : sale.supplier_approval_required} disabled={busy || !hasRole("sales") || Boolean(sale.confirmed_at)} onCheckedChange={v => change(a, v)} />{a === "customer" ? "Müşteri" : "Tedarikçi"} onayı { (a === "customer" ? sale.customer_approval_required : sale.supplier_approval_required) ? "alınsın" : "alınmasın"}</label>)}</div>;
}
