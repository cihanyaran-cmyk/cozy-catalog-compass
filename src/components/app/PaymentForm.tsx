import { AccountSearch } from "@/components/app/AccountSearch";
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
  const [entryDate, setEntryDate] = useState(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const a = Number(amount);
    if (!(a > 0)) { toast.error("Tutar girin."); return; }
    const { data: cu } = await supabase.from("customers").select("balance").eq("id", customerId).maybeSingle();
    const debt = Number(cu?.balance ?? 0);
    if (debt <= 0 && !window.confirm("Bu müşterinin borcu yok. Yine de tahsilat girmek istediğinizden emin misiniz?")) return;
    if (debt > 0 && a > debt && !window.confirm(`Müşterinin borcu ${debt.toLocaleString("tr-TR")} ₺. Daha fazla tahsilat girmek istediğinizden emin misiniz?`)) return;
    setBusy(true);
    const { data: ins, error } = await supabase.from("payments").insert({ customer_id: customerId, sale_id: saleId ?? null, method, amount: a, note: note || null, account_id: account === "none" ? null : account }).select("id").single();
    if (!error && ins && entryDate !== new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })) { const d = await supabase.rpc("set_payment_entry_date", { _kind: "payment", _id: ins.id, _date: entryDate }); if (d.error) toast.error("Tahsilat kaydedildi ama tarih değiştirilemedi: " + d.error.message); }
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
      <AccountSearch hideLabel className="w-48" title="Kasa" placeholder="Kasa" value={account} onChange={setAccount} options={[{ key: "none", label: "Kasa seçilmedi" }, ...(accounts.data ?? []).map((a) => ({ key: a.id, label: a.name }))]} />
      <Input className="w-40" type="date" title="Tarih" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
      <Input className="w-36" type="number" min="0" step="0.01" placeholder="Tutar ₺" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <Input className="w-48 flex-1" placeholder="Açıklama" value={note} onChange={(e) => setNote(e.target.value)} />
      <Button type="submit" disabled={busy}>Tahsilat al</Button><Button asChild variant="outline"><Link to="/virman">Virman</Link></Button>
    </form>
  );
}
