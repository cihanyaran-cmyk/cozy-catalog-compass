import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Landmark, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDate, formatDateTime } from "@/lib/format";
import { dueStatus, DUE_LABELS, todayISO } from "@/lib/finance";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/kasa")({
  head: () => ({ meta: [
    { title: "Kasa & Finans — CA MAĞAZA TAKİP" },
    { name: "description", content: "Kasa ve banka hesapları, gelir-gider ve vade takibi." },
    { property: "og:title", content: "Kasa & Finans — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Kasa, banka, gider ve vade hatırlatmaları." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Finance,
});

const EXPENSE_CATS = ["Kira", "Elektrik/Su", "Personel maaşı", "Nakliye", "Yakıt", "Vergi", "Reklam", "Diğer"];

function Finance() {
  const { hasRole } = useAuth();
  const canWrite = hasRole("accounting");
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ["cash_accounts"], queryFn: async () => (await supabase.from("cash_accounts").select("*").order("name")).data ?? [] });
  const moves = useQuery({ queryKey: ["cash_movements"], queryFn: async () => (await supabase.from("cash_movements").select("*, cash_accounts(name)").order("created_at", { ascending: false }).limit(200)).data ?? [] });
  const inst = useQuery({ queryKey: ["installments", "open"], queryFn: async () => (await supabase.from("installments").select("*, customers(full_name, phone), sales(doc_no)").eq("paid", false).order("due_date").limit(100)).data ?? [] });
  const today = todayISO();

  const [acc, setAcc] = useState({ name: "", kind: "cash" });
  const [mv, setMv] = useState({ account_id: "", direction: "out", category: "Diğer", amount: "", description: "" });

  async function addAccount(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("cash_accounts").insert({ name: acc.name, kind: acc.kind });
    if (error) { toast.error(error.message); return; }
    setAcc({ name: "", kind: "cash" }); qc.invalidateQueries({ queryKey: ["cash_accounts"] });
  }
  async function addMove(e: React.FormEvent) {
    e.preventDefault();
    const a = Number(mv.amount);
    if (!mv.account_id || !(a > 0)) { toast.error("Hesap ve tutar seçin."); return; }
    const { error } = await supabase.from("cash_movements").insert({ account_id: mv.account_id, direction: mv.direction, category: mv.category, amount: a, description: mv.description || null });
    if (error) { toast.error(error.message); return; }
    toast.success(mv.direction === "in" ? "Gelir kaydedildi" : "Gider kaydedildi");
    setMv({ ...mv, amount: "", description: "" }); qc.invalidateQueries({ queryKey: ["cash_accounts"] }); qc.invalidateQueries({ queryKey: ["cash_movements"] });
  }
  const total = (accounts.data ?? []).reduce((t, a) => t + Number(a.balance), 0);
  const overdue = (inst.data ?? []).filter((i) => dueStatus(i.due_date, false, today) === "overdue");

  return (
    <div className="space-y-6">
      <PageHeader title="Kasa & Finans" description={`Toplam nakit/banka: ${formatTL(total)}`} actions={<Button asChild variant="outline"><Link to="/virman">Virman</Link></Button>} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {accounts.data?.map((a) => (
          <div key={a.id} className="rounded-lg border bg-card p-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">{a.kind === "bank" ? <Landmark className="h-4 w-4" /> : <Wallet className="h-4 w-4" />}{a.name}</div>
            <div className="mt-1 font-display text-2xl font-semibold">{formatTL(a.balance)}</div>
          </div>))}
        {accounts.data?.length === 0 && <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Henüz kasa/banka hesabı yok.</div>}
      </div>

      {canWrite && <div className="grid gap-4 lg:grid-cols-3">
        <form onSubmit={addAccount} className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">Yeni hesap</h2>
          <Input required placeholder="Örn. Merkez Kasa, Ziraat Bankası" value={acc.name} onChange={(e) => setAcc({ ...acc, name: e.target.value })} />
          <Select value={acc.kind} onValueChange={(v) => setAcc({ ...acc, kind: v })}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="cash">Kasa (nakit)</SelectItem><SelectItem value="bank">Banka</SelectItem></SelectContent></Select>
          <Button type="submit"><Plus />Hesap ekle</Button>
        </form>
        <form onSubmit={addMove} className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:col-span-2">
          <h2 className="font-semibold sm:col-span-2">Gelir / Gider kaydı</h2>
          <Select value={mv.direction} onValueChange={(v) => setMv({ ...mv, direction: v })}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="out">Gider (çıkış)</SelectItem><SelectItem value="in">Gelir (giriş)</SelectItem></SelectContent></Select>
          <Select value={mv.account_id} onValueChange={(v) => setMv({ ...mv, account_id: v })}><SelectTrigger><SelectValue placeholder="Hesap seçin" /></SelectTrigger>
            <SelectContent>{accounts.data?.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select>
          <Select value={mv.category} onValueChange={(v) => setMv({ ...mv, category: v })}><SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{EXPENSE_CATS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
          <Input type="number" min="0" step="0.01" placeholder="Tutar ₺" value={mv.amount} onChange={(e) => setMv({ ...mv, amount: e.target.value })} />
          <Input className="sm:col-span-2" placeholder="Açıklama" value={mv.description} onChange={(e) => setMv({ ...mv, description: e.target.value })} />
          <Button type="submit" className="sm:col-span-2">Kaydet</Button>
        </form>
      </div>}

      <div className="rounded-lg border bg-card p-4">
        <h2 className="mb-3 font-semibold">Vade hatırlatmaları {overdue.length > 0 && <Badge variant="destructive">{overdue.length} gecikmiş</Badge>}</h2>
        <Table><TableHeader><TableRow><TableHead>Vade</TableHead><TableHead>Müşteri</TableHead><TableHead>Belge</TableHead><TableHead>Durum</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader>
          <TableBody>
            {inst.data?.length === 0 && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Bekleyen taksit yok.</TableCell></TableRow>}
            {inst.data?.map((i) => { const st = dueStatus(i.due_date, false, today); return (
              <TableRow key={i.id}><TableCell>{formatDate(i.due_date)}</TableCell><TableCell>{i.customers?.full_name} <span className="text-xs text-muted-foreground">{i.customers?.phone}</span></TableCell>
                <TableCell><Link to="/satislar/$id" params={{ id: i.sale_id }} className="hover:underline">#{i.sales?.doc_no}</Link></TableCell>
                <TableCell><Badge variant={st === "overdue" ? "destructive" : "outline"}>{DUE_LABELS[st]}</Badge></TableCell>
                <TableCell className="text-right">{formatTL(i.amount)}</TableCell></TableRow>); })}
          </TableBody></Table>
      </div>

      <div className="rounded-lg border bg-card">
        <Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Hesap</TableHead><TableHead>Kategori</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader>
          <TableBody>
            {moves.data?.length === 0 && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Henüz hareket yok.</TableCell></TableRow>}
            {moves.data?.map((m) => (
              <TableRow key={m.id}><TableCell>{formatDateTime(m.created_at)}</TableCell><TableCell>{m.cash_accounts?.name}</TableCell><TableCell>{m.category}</TableCell><TableCell>{m.description}</TableCell>
                <TableCell className={`text-right font-medium ${m.direction === "in" ? "text-primary" : "text-destructive"}`}>{m.direction === "in" ? "+" : "−"}{formatTL(m.amount)}</TableCell></TableRow>))}
          </TableBody></Table>
      </div>
    </div>
  );
}
