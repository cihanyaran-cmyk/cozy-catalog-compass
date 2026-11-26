import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowRightLeft, Pencil, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccountSearch } from "@/components/app/AccountSearch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDateTime } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { validateTransfer, type AccountKind } from "@/lib/business-controls";
export const Route = createFileRoute("/_app/virman")({
 head: () => ({ meta: [
  { title: "Virman — CA MAĞAZA TAKİP" }, { name: "description", content: "Kasa, banka ve cari hesaplar arası virman hareketleri." },
  { property: "og:title", content: "Virman — CA MAĞAZA TAKİP" }, { property: "og:description", content: "Hesaplar arası tutar aktarımı ve virman geçmişi." },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
 ] }), component: Transfers,
});
type Endpoint = { key: string; id: string; kind: AccountKind; name: string; balance: number; active: boolean };
function Transfers() {
 const { hasRole } = useAuth(); const qc = useQueryClient();
 const [source, setSource] = useState(""); const [target, setTarget] = useState(""); const [amount, setAmount] = useState(""); const [description, setDescription] = useState(""); const [busy, setBusy] = useState(false);
 const accounts = useQuery({ queryKey: ["transfer-accounts"], queryFn: async () => {
  const [cash, customers, suppliers] = await Promise.all([supabase.from("cash_accounts").select("id,name,kind,balance,active"), supabase.from("customers").select("id,full_name,balance,active"), supabase.from("suppliers").select("id,name,balance,active")]);
  if (cash.error || customers.error || suppliers.error) throw cash.error ?? customers.error ?? suppliers.error;
  return [ ...(cash.data ?? []).map(a => ({ key: `cash:${a.id}`, id: a.id, kind: "cash" as const, name: `${a.kind === "bank" ? "Banka" : "Kasa"} · ${a.name}`, balance: Number(a.balance), active: a.active })),
   ...(customers.data ?? []).map(a => ({ key: `customer:${a.id}`, id: a.id, kind: "customer" as const, name: `Müşteri · ${a.full_name}`, balance: Number(a.balance), active: a.active })),
   ...(suppliers.data ?? []).map(a => ({ key: `supplier:${a.id}`, id: a.id, kind: "supplier" as const, name: `Tedarikçi · ${a.name}`, balance: Number(a.balance), active: a.active })),
  ] satisfies Endpoint[];
 } });
 const history = useQuery({ queryKey: ["finance-transfers"], queryFn: async () => {
   const { data, error } = await supabase.from("finance_transfers").select("*").is("cancelled_at", null).order("created_at", { ascending: false }).limit(200); if (error) throw error; return data;
 } });
 const names = new Map(accounts.data?.map(a => [a.key, a.name]));
 const label = (kind: string, id: string) => names.get(`${kind}:${id}`) ?? "Hesap";
 async function submit(e: React.FormEvent) {
  e.preventDefault(); const n = Number(amount); const error = validateTransfer(source, target, n, description); if (error) { toast.error(error); return; }
  const from = accounts.data?.find(a => a.key === source); const to = accounts.data?.find(a => a.key === target); if (!from || !to) return;
  setBusy(true);
  const r = await supabase.rpc("post_finance_transfer", { _source_kind: from.kind, _source_id: from.id, _target_kind: to.kind, _target_id: to.id, _amount: n, _description: description });
  setBusy(false); if (r.error) { toast.error(r.error.message); return; }
  toast.success("Virman kaydedildi; hesaplar güncellendi"); setAmount(""); setDescription(""); await qc.invalidateQueries();
 }
 const [edit, setEdit] = useState<{ id: string; amount: string; description: string } | null>(null);
 async function revise(cancel: boolean) {
  if (!edit) return;
  if (cancel && !window.confirm("Bu virman silinsin mi? Hesaplar otomatik geri alınır.")) return;
  setBusy(true);
  const r = await supabase.rpc("revise_transfer", { _id: edit.id, _amount: Number(edit.amount), _description: edit.description, _cancel: cancel });
  setBusy(false); if (r.error) { toast.error(r.error.message); return; }
  toast.success(cancel ? "Virman silindi" : "Virman güncellendi"); setEdit(null); await qc.invalidateQueries();
 }
 function selector(value: string, change: (s: string) => void, title: string, exclude: string) { return <AccountSearch value={value} onChange={change} title={title} options={(accounts.data ?? []).filter(a => a.active && a.key !== exclude).map(a => ({ key: a.key, label: `${a.name} · ${formatTL(a.balance)}` }))} />; }
 return <div className="space-y-6"><PageHeader title="Virman" />
  {accounts.isError || history.isError ? <p role="alert" className="text-destructive">Virman bilgileri yüklenemedi.</p> : null}
  {hasRole("accounting") ? <form onSubmit={submit} className="grid gap-4 border-y py-6 sm:grid-cols-2">
   {selector(source, setSource, "Kaynak hesap", target)}{selector(target, setTarget, "Hedef hesap", source)}
   <div className="space-y-2"><Label htmlFor="transfer-amount">Tutar ₺</Label><Input id="transfer-amount" type="number" min="0.01" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} /></div>
   <div className="space-y-2"><Label htmlFor="transfer-note">Açıklama</Label><Input id="transfer-note" minLength={3} maxLength={500} required value={description} onChange={e => setDescription(e.target.value)} /></div>
   <div className="flex flex-wrap gap-3 sm:col-span-2"><Button type="submit" disabled={busy || accounts.isLoading}><ArrowRightLeft />Virman yap</Button><Button type="button" variant="outline" size="icon" aria-label="Kaynak ve hedefi değiştir" title="Kaynak ve hedefi değiştir" onClick={() => { setSource(target); setTarget(source); }}><ArrowRightLeft /></Button></div>
  </form> : <p className="text-muted-foreground">Virman yapmak için muhasebe yetkisi gerekli.</p>}
  <h2 className="font-display text-xl font-semibold">Virman geçmişi</h2><Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Kaynak</TableHead><TableHead>Hedef</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Tutar</TableHead><TableHead /></TableRow></TableHeader><TableBody>{history.data?.map(h => <TableRow key={h.id}><TableCell>{formatDateTime(h.created_at)}</TableCell><TableCell>{label(h.source_kind,h.source_id)}</TableCell><TableCell>{label(h.target_kind,h.target_id)}</TableCell><TableCell>{h.description}</TableCell><TableCell className="text-right">{formatTL(h.amount)}</TableCell><TableCell>{hasRole("accounting") && <Button variant="ghost" size="icon" aria-label="Düzenle / sil" title="Düzenle / sil" onClick={() => setEdit({ id: h.id, amount: String(h.amount), description: h.description })}><Pencil /></Button>}</TableCell></TableRow>)}{!history.data?.length && <TableRow><TableCell colSpan={6} className="py-6 text-center text-muted-foreground">Virman kaydı yok.</TableCell></TableRow>}</TableBody></Table>
  <Dialog open={!!edit} onOpenChange={v => { if (!v && !busy) setEdit(null); }}><DialogContent className="max-w-sm"><DialogHeader><DialogTitle>Virmanı düzenle</DialogTitle><DialogDescription>Kasa, banka ve cari bakiyeler otomatik düzeltilir.</DialogDescription></DialogHeader>
   {edit && <form onSubmit={e => { e.preventDefault(); void revise(false); }} className="space-y-3"><div className="space-y-1"><Label htmlFor="te-amount">Tutar ₺</Label><Input id="te-amount" type="number" min="0.01" step="0.01" required value={edit.amount} onChange={e => setEdit({ ...edit, amount: e.target.value })} /></div><div className="space-y-1"><Label htmlFor="te-note">Açıklama</Label><Input id="te-note" minLength={3} maxLength={500} required value={edit.description} onChange={e => setEdit({ ...edit, description: e.target.value })} /></div><Button type="submit" className="w-full" disabled={busy}>Kaydet</Button><Button type="button" variant="destructive" className="w-full" disabled={busy} onClick={() => void revise(true)}><Trash2 />Sil</Button></form>}
  </DialogContent></Dialog>
 </div>;
}
