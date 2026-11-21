import { CashWorkspace } from "@/components/app/CashWorkspace";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDate } from "@/lib/format";
import { dueStatus, DUE_LABELS, todayISO } from "@/lib/finance";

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

function Finance() {
  const accounts = useQuery({ queryKey: ["cash_accounts"], queryFn: async () => {
    const { data, error } = await supabase.from("cash_accounts").select("*").order("name");
    if (error) throw error; return data ?? [];
  } });
  const inst = useQuery({ queryKey: ["installments", "open"], queryFn: async () => (await supabase.from("installments").select("*, customers(full_name, phone), sales(doc_no)").eq("paid", false).order("due_date").limit(100)).data ?? [] });
  const today = todayISO();
  const total = (accounts.data ?? []).filter(a => a.kind === "cash" || a.kind === "bank").reduce((t, a) => t + Number(a.balance), 0);
  const overdue = (inst.data ?? []).filter(i => dueStatus(i.due_date, false, today) === "overdue");
  return <div className="space-y-6">
    <PageHeader title="Kasa & Finans" description={`Toplam nakit/banka: ${accounts.isPending || accounts.isError ? "—" : formatTL(total)}`} actions={<Button asChild variant="outline"><Link to="/virman">Virman</Link></Button>} />
    <CashWorkspace />
    <section className="border-t pt-5">
      <h2 className="mb-3 font-semibold">Vade hatırlatmaları {overdue.length > 0 && <Badge variant="destructive">{overdue.length} gecikmiş</Badge>}</h2>
      <Table><TableHeader><TableRow><TableHead>Vade</TableHead><TableHead>Müşteri</TableHead><TableHead>Belge</TableHead><TableHead>Durum</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>
      {inst.data?.length === 0 && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Bekleyen taksit yok.</TableCell></TableRow>}
      {inst.data?.map(i => { const st = dueStatus(i.due_date, false, today); return <TableRow key={i.id}><TableCell>{formatDate(i.due_date)}</TableCell><TableCell>{i.customers?.full_name} <span className="text-xs text-muted-foreground">{i.customers?.phone}</span></TableCell><TableCell><Link to="/satislar/$id" params={{ id: i.sale_id }} className="hover:underline">#{i.sales?.doc_no}</Link></TableCell><TableCell><Badge variant={st === "overdue" ? "destructive" : "outline"}>{DUE_LABELS[st]}</Badge></TableCell><TableCell className="text-right">{formatTL(i.amount)}</TableCell></TableRow>; })}
      </TableBody></Table>
    </section>
  </div>;
}
