import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Download, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { PageHeader } from "@/components/app/PageHeader";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { PinnedList } from "@/components/app/PinnedList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cashFlowSummary } from "@/lib/business-controls";
import { downloadCsv } from "@/lib/reports";
import { todayISO } from "@/lib/finance";
import { formatTL, formatDateTime } from "@/lib/format";
export const Route = createFileRoute("/_app/gelir-gider")({ head: () => ({ meta: [
 { title: "Gelir Gider Raporu — CA MAĞAZA TAKİP" }, { name: "description", content: "Tarih aralığına göre kasa ve banka gelir gider raporu." },
 { property: "og:title", content: "Gelir Gider Raporu — CA MAĞAZA TAKİP" }, { property: "og:description", content: "Tahsilat, ödeme ve net nakit akışı." },
 { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
] }), component: CashFlow });
function CashFlow() {
 const [from, setFrom] = useState(todayISO().slice(0,8) + "01"); const [to, setTo] = useState(todayISO()); const [direction,setDirection] = useState("all");
 const valid = Boolean(from && to && from <= to);
 const report = useQuery({ queryKey: ["cash-flow-report", from, to], enabled: valid, queryFn: async () => {
  const next = new Date(`${to}T00:00:00Z`); next.setUTCDate(next.getUTCDate()+1); const end = `${next.toISOString().slice(0,10)}T00:00:00+03:00`;
  const result: (Tables<"cash_movements"> & { cash_accounts: { name: string; kind: string | null } | null })[] = [];
  for (let offset = 0; ; offset += 1000) {
   const { data, error } = await supabase.from("cash_movements").select("*,cash_accounts(name,kind)").is("cancelled_at", null).gte("created_at", `${from}T00:00:00+03:00`).lt("created_at", end).order("created_at", { ascending: false }).order("id").range(offset,offset+999);
   if (error) throw error; result.push(...(data ?? [])); if (!data || data.length < 1000) break;
  }
  return result.filter(r => r.ref_type !== "virman_internal");
 } });
 const rows = (report.data ?? []).filter(r => direction === "all" || r.direction === direction); const summary = cashFlowSummary(report.data ?? []);
 const amount = (value: number) => report.isPending || !valid || report.isError ? "—" : formatTL(value);
 return <PinnedList header={<>
  <PageHeader title="Gelir Gider Raporu" description="Kasa ve banka nakit akışı" actions={<><Button variant="outline" disabled={!report.data || !valid} onClick={() => downloadCsv(`gelir_gider_${from}_${to}.csv`,["Tarih","Hesap","Tür","Kategori","Açıklama","Tutar"],rows.map(r => [formatDateTime(r.created_at),r.cash_accounts?.name,(r.cash_accounts?.kind==="bank"?(r.direction==="in"?"Gelen Havale":"Giden Havale"):(r.direction==="in"?"Gelir":"Gider")),r.category,r.description,Number(r.amount)]))}><Download />Excel</Button><Button variant="outline" onClick={() => window.print()}><Printer />Yazdır</Button></>} />
  <div className="mb-4 flex flex-wrap gap-3 print:hidden"><Input type="date" aria-label="Başlangıç tarihi" className="w-44" value={from} onChange={e => setFrom(e.target.value)} /><Input type="date" aria-label="Bitiş tarihi" className="w-44" value={to} onChange={e => setTo(e.target.value)} /><Select value={direction} onValueChange={setDirection}><SelectTrigger className="w-40" aria-label="Hareket türü"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Tüm hareketler</SelectItem><SelectItem value="in">Gelirler</SelectItem><SelectItem value="out">Giderler</SelectItem></SelectContent></Select></div>
  {!valid && <p role="alert" className="mb-4 text-destructive">Geçerli başlangıç ve bitiş tarihleri seçin.</p>}{report.isError && <p role="alert" className="mb-4 text-destructive">Rapor yüklenemedi.</p>}
  <MoneyTotals values={[["Toplam gelir", amount(summary.income)], ["Toplam gider", amount(summary.expense)], ["Net nakit akışı", amount(summary.net)]]} />
 </>}>
  <div className="rounded-lg border bg-card"><Table fit><TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card"><TableRow><TableHead>Tarih</TableHead><TableHead>Hesap</TableHead><TableHead>Tür</TableHead><TableHead>Kategori</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader><TableBody>{valid && rows.map(r => <TableRow key={r.id}><TableCell>{formatDateTime(r.created_at)}</TableCell><TableCell>{r.cash_accounts?.name}</TableCell><TableCell>{r.direction === "in" ? "Gelir" : "Gider"}</TableCell><TableCell>{r.category}</TableCell><TableCell>{r.description}</TableCell><TableCell className="text-right">{formatTL(r.amount)}</TableCell></TableRow>)}{!rows.length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">{report.isPending ? "Yükleniyor…" : "Bu aralıkta hareket yok."}</TableCell></TableRow>}</TableBody></Table></div>
 </PinnedList>;
}
