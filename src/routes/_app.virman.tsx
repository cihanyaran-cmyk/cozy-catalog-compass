import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowRightLeft, Search } from "lucide-react"; import { inDayRange } from "@/lib/customer-collections"; import { MoneyTotals } from "@/components/app/MoneyTotals";
import { TransferEditButton } from "@/components/app/TransferEditButton";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AccountSearch } from "@/components/app/AccountSearch";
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
 const [entryDate, setEntryDate] = useState(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })); const [q, setQ] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
 async function submit(e: React.FormEvent) {
  e.preventDefault(); const n = Number(amount); const error = validateTransfer(source, target, n, description); if (error) { toast.error(error); return; }
  const from = accounts.data?.find(a => a.key === source); const to = accounts.data?.find(a => a.key === target); if (!from || !to) return;
  setBusy(true);
  const r = await supabase.rpc("post_finance_transfer", { _source_kind: from.kind, _source_id: from.id, _target_kind: to.kind, _target_id: to.id, _amount: n, _description: description });
  if (!r.error && r.data && entryDate !== new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })) { const d = await supabase.rpc("set_transfer_date", { _id: r.data, _date: entryDate }); if (d.error) toast.error("Virman kaydedildi ama tarih değiştirilemedi: " + d.error.message); }
  setBusy(false); if (r.error) { toast.error(r.error.message); return; }
  toast.success("Virman kaydedildi; hesaplar güncellendi"); setAmount(""); setDescription(""); await qc.invalidateQueries();
 }
 function selector(value: string, change: (s: string) => void, title: string, exclude: string) { return <AccountSearch value={value} onChange={change} title={title} options={(accounts.data ?? []).filter(a => a.active && a.key !== exclude).map(a => ({ key: a.key, label: `${a.name} · ${formatTL(a.balance)}` }))} />; }
 return <div className="space-y-6"><PageHeader title="Virman" />
  {accounts.isError || history.isError ? <p role="alert" className="text-destructive">Virman bilgileri yüklenemedi.</p> : null}
  {hasRole("accounting") ? <form onSubmit={submit} className="grid gap-4 border-y py-6 sm:grid-cols-2">
   {selector(source, setSource, "Kaynak hesap", target)}{selector(target, setTarget, "Hedef hesap", source)}
   <div className="space-y-2"><Label htmlFor="transfer-date">Tarih</Label><Input id="transfer-date" type="date" required value={entryDate} onChange={e => setEntryDate(e.target.value)} /></div>
   <div className="space-y-2"><Label htmlFor="transfer-amount">Tutar ₺</Label><Input id="transfer-amount" type="number" min="0.01" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} /></div>
   <div className="space-y-2"><Label htmlFor="transfer-note">Açıklama</Label><Input id="transfer-note" minLength={3} maxLength={500} required value={description} onChange={e => setDescription(e.target.value)} /></div>
   <div className="flex flex-wrap gap-3 sm:col-span-2"><Button type="submit" disabled={busy || accounts.isLoading}><ArrowRightLeft />Virman yap</Button><Button type="button" variant="outline" size="icon" aria-label="Kaynak ve hedefi değiştir" title="Kaynak ve hedefi değiştir" onClick={() => { setSource(target); setTarget(source); }}><ArrowRightLeft /></Button></div>
  </form> : <p className="text-muted-foreground">Virman yapmak için muhasebe yetkisi gerekli.</p>}
  {(() => { const term = q.trim().toLocaleLowerCase("tr"); const visibleHistory = (history.data ?? []).filter(h => inDayRange(h.created_at, from, to) && (!term || label(h.source_kind, h.source_id).toLocaleLowerCase("tr").includes(term) || label(h.target_kind, h.target_id).toLocaleLowerCase("tr").includes(term) || (h.description ?? "").toLocaleLowerCase("tr").includes(term))); const totalSum = visibleHistory.reduce((acc, h) => acc + Number(h.amount), 0); return (<div className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-semibold">Virman geçmişi <span className="text-sm font-normal text-muted-foreground">({visibleHistory.length} kayıt)</span></h2><div className="flex flex-wrap items-center gap-2"><div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="w-64 pl-9" placeholder="Kaynak, hedef veya açıklama ara…" value={q} onChange={e => setQ(e.target.value)} /></div><Input className="w-40" type="date" aria-label="Başlangıç" value={from} onChange={e => setFrom(e.target.value)} /><Input className="w-40" type="date" aria-label="Bitiş" value={to} onChange={e => setTo(e.target.value)} />{(q || from || to) && <Button variant="ghost" size="sm" onClick={() => { setQ(""); setFrom(""); setTo(""); }}>Temizle</Button>}</div></div><MoneyTotals values={[["Seçili virmanlar toplamı", formatTL(totalSum)]]} /><div className="rounded-lg border bg-card"><Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Kaynak</TableHead><TableHead>Hedef</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Tutar</TableHead><TableHead className="sticky right-0 bg-background text-right">İşlemler</TableHead></TableRow></TableHeader><TableBody>{visibleHistory.map(h => <TableRow key={h.id}><TableCell>{formatDateTime(h.created_at)}</TableCell><TableCell>{label(h.source_kind,h.source_id)}</TableCell><TableCell>{label(h.target_kind,h.target_id)}</TableCell><TableCell><span className="font-medium">{label(h.source_kind,h.source_id)} → {label(h.target_kind,h.target_id)}</span> · {h.description}</TableCell><TableCell className="text-right">{formatTL(h.amount)}</TableCell><TableCell className="sticky right-0 bg-background text-right"><TransferEditButton transfer={h} /></TableCell></TableRow>)}{!visibleHistory.length && <TableRow><TableCell colSpan={6} className="py-6 text-center text-muted-foreground">Virman kaydı yok.</TableCell></TableRow>}</TableBody></Table></div></div>); })()}
 </div>;
}
