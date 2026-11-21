import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatTL, formatDate } from "@/lib/format";
import { dueStatus, DUE_LABELS, splitInstallments, todayISO } from "@/lib/finance";

export function InstallmentPlan({ saleId, customerId, remaining }: { saleId: string; customerId: string; remaining: number }) {
  const qc = useQueryClient();
  const [count, setCount] = useState("3");
  const [first, setFirst] = useState(todayISO());
  const list = useQuery({ queryKey: ["installments", saleId], queryFn: async () => (await supabase.from("installments").select("*").eq("sale_id", saleId).order("due_date")).data ?? [] });
  const today = todayISO();
  async function create() {
    const n = Number(count);
    if (!(n >= 1 && n <= 36) || remaining <= 0) { toast.error("Geçerli taksit sayısı girin (kalan borç olmalı)."); return; }
    const rows = splitInstallments(remaining, n, first).map((r) => ({ ...r, sale_id: saleId, customer_id: customerId }));
    const { error } = await supabase.from("installments").insert(rows);
    if (error) { toast.error(error.message); return; }
    toast.success("Taksit planı oluşturuldu"); qc.invalidateQueries({ queryKey: ["installments"] });
  }
  async function toggle(id: string, paid: boolean) {
    const { error } = await supabase.from("installments").update({ paid }).eq("id", id);
    if (error) toast.error(error.message); else qc.invalidateQueries({ queryKey: ["installments"] });
  }
  return (
    <div className="mt-6 space-y-3 rounded-lg border bg-card p-5 print:hidden">
      <h2 className="font-display text-lg font-semibold">Taksit / Vade Planı</h2>
      {list.data?.map((i) => { const st = dueStatus(i.due_date, i.paid, today); return (
        <div key={i.id} className="flex items-center justify-between gap-2 text-sm">
          <span>{formatDate(i.due_date)} <Badge variant={st === "overdue" ? "destructive" : st === "paid" ? "secondary" : "outline"}>{DUE_LABELS[st]}</Badge></span>
          <span className="flex items-center gap-3">{formatTL(i.amount)}<Button size="sm" variant="outline" onClick={() => toggle(i.id, !i.paid)}>{i.paid ? "Geri al" : "Ödendi işaretle"}</Button></span>
        </div>); })}
      {(list.data?.length ?? 0) === 0 && remaining > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Input className="w-24" type="number" min="1" max="36" value={count} onChange={(e) => setCount(e.target.value)} aria-label="Taksit sayısı" />
          <span className="text-sm text-muted-foreground">taksit, ilk vade</span>
          <Input className="w-44" type="date" value={first} onChange={(e) => setFirst(e.target.value)} />
          <Button onClick={create}>Kalan {formatTL(remaining)} için plan oluştur</Button>
        </div>)}
      <p className="text-xs text-muted-foreground">Not: Taksit ödemesini almak için yukarıdan tahsilat girin; buradaki işaret yalnızca vade takibi içindir.</p>
    </div>
  );
}
