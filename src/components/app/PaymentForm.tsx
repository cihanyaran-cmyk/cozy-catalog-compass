import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { METHOD_LABELS } from "@/lib/sales";

export function PaymentForm({ customerId, saleId, suggested }: { customerId: string; saleId?: string; suggested?: number }) {
  const qc = useQueryClient();
  const [method, setMethod] = useState<"cash" | "card" | "transfer">("cash");
  const [amount, setAmount] = useState(suggested ? String(suggested) : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState("none");
  const accounts = useQuery({ queryKey: ["cash_accounts"], queryFn: async () => (await supabase.from("cash_accounts").select("id,name,kind").eq("active", true).order("name")).data ?? [] });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const a = Number(amount);
    if (!(a > 0)) { toast.error("Tutar girin."); return; }
    setBusy(true);
    const { error } = await supabase.from("payments").insert({ customer_id: customerId, sale_id: saleId ?? null, method, amount: a, note: note || null, account_id: account === "none" ? null : account });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Tahsilat kaydedildi");
    setAmount(""); setNote("");
    qc.invalidateQueries();
  }
  return (
    <form onSubmit={submit} className="flex flex-wrap gap-2 print:hidden">
      <Select value={method} onValueChange={(v) => setMethod(v as typeof method)}><SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
        <SelectContent>{Object.entries(METHOD_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
      <Select value={account} onValueChange={setAccount}><SelectTrigger className="w-40"><SelectValue placeholder="Kasa" /></SelectTrigger>
        <SelectContent><SelectItem value="none">Kasa seçilmedi</SelectItem>{accounts.data?.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select>
      <Input className="w-36" type="number" min="0" step="0.01" placeholder="Tutar ₺" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <Input className="w-48 flex-1" placeholder="Açıklama" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button type="submit" disabled={busy}>Tahsilat al</Button><Button asChild variant="outline"><Link to="/virman">Virman</Link></Button>
    </form>
  );
}
