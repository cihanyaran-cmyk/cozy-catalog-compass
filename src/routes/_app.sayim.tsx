import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatTL } from "@/lib/format";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/sayim")({
  head: () => ({ meta: [
    { title: "Depo Sayımı — CA MAĞAZA TAKİP" },
    { name: "description", content: "Depo sayımı ve sayım farkı raporu." },
    { property: "og:title", content: "Depo Sayımı — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Depo sayımı ve fark raporu." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Counts,
});

function Counts() {
  const { hasRole } = useAuth();
  const canWrite = hasRole("warehouse");
  const qc = useQueryClient();
  const [wh, setWh] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const whs = useQuery({ queryKey: ["warehouses"], queryFn: async () => (await supabase.from("warehouses").select("*").order("created_at")).data ?? [] });
  const counts = useQuery({ queryKey: ["counts"], queryFn: async () => (await supabase.from("stock_counts").select("*, warehouses(name)").order("created_at", { ascending: false })).data ?? [] });
  const lines = useQuery({ enabled: !!sel, queryKey: ["count-lines", sel], queryFn: async () => (await supabase.from("stock_count_lines").select("*, products(code,name,purchase_price)").eq("count_id", sel!).order("product_id")).data ?? [] });
  const current = counts.data?.find((c) => c.id === sel);
  const open = current?.status === "open";

  async function start() {
    const { data, error } = await supabase.rpc("start_stock_count", { _warehouse: wh, _note: "" });
    if (error) { toast.error(error.message); return; }
    setSel(data); qc.invalidateQueries({ queryKey: ["counts"] });
  }
  async function setCounted(id: string, v: string) {
    const { error } = await supabase.from("stock_count_lines").update({ counted: v === "" ? null : Number(v) }).eq("id", id);
    if (error) toast.error(error.message); else qc.invalidateQueries({ queryKey: ["count-lines", sel] });
  }
  async function close() {
    if (!window.confirm("Sayım kapatılsın mı? Farklar stoğa işlenecek.")) return;
    const { error } = await supabase.rpc("close_stock_count", { _id: sel! });
    if (error) { toast.error(error.message); return; }
    toast.success("Sayım kapatıldı, farklar stoğa işlendi"); qc.invalidateQueries();
  }
  const diffs = (lines.data ?? []).filter((l) => l.counted !== null && l.counted !== l.expected);
  const diffValue = diffs.reduce((a, l) => a + (l.counted! - l.expected) * Number(l.products?.purchase_price ?? 0), 0);

  return (
    <div>
      <PageHeader title="Depo Sayımı" description="Sayım başlatın, sayılan miktarları girin, kapatınca farklar stoğa işlenir." />
      {canWrite && <div className="mb-6 flex flex-wrap gap-2">
        <div className="w-56"><Select value={wh} onValueChange={setWh}><SelectTrigger><SelectValue placeholder="Depo seçin" /></SelectTrigger>
          <SelectContent>{whs.data?.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent></Select></div>
        <Button disabled={!wh} onClick={start}>Yeni sayım başlat</Button>
      </div>}
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <div className="divide-y rounded-lg border bg-card text-sm">
          {(counts.data ?? []).length === 0 && <p className="p-4 text-muted-foreground">Henüz sayım yok.</p>}
          {counts.data?.map((c) => (
            <button key={c.id} onClick={() => setSel(c.id)} className={`block w-full p-3 text-left hover:bg-muted ${sel === c.id ? "bg-muted" : ""}`}>
              <div className="flex justify-between font-medium">{c.warehouses?.name}<Badge variant={c.status === "open" ? "secondary" : "outline"}>{c.status === "open" ? "Açık" : "Kapalı"}</Badge></div>
              <div className="text-xs text-muted-foreground">{formatDateTime(c.created_at)}</div>
            </button>))}
        </div>
        {sel && <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>{diffs.length} üründe fark · Fark değeri: <b className={diffValue < 0 ? "text-destructive" : ""}>{formatTL(diffValue)}</b></span>
            <div className="flex gap-2"><Button variant="outline" onClick={() => window.print()}>Rapor yazdır</Button>{open && canWrite && <Button onClick={close}>Sayımı kapat</Button>}</div>
          </div>
          <div className="rounded-lg border bg-card"><Table>
            <TableHeader><TableRow><TableHead>Kod</TableHead><TableHead>Ürün</TableHead><TableHead className="text-right">Sistem</TableHead><TableHead className="text-right">Sayılan</TableHead><TableHead className="text-right">Fark</TableHead></TableRow></TableHeader>
            <TableBody>{lines.data?.map((l) => { const d = l.counted === null ? null : l.counted - l.expected; return (
              <TableRow key={l.id}><TableCell className="font-mono text-xs">{l.products?.code}</TableCell><TableCell>{l.products?.name}</TableCell>
                <TableCell className="text-right">{l.expected}</TableCell>
                <TableCell className="text-right">{open && canWrite ? <Input type="number" min="0" className="ml-auto h-8 w-24 text-right" defaultValue={l.counted ?? ""} onBlur={(e) => e.target.value !== String(l.counted ?? "") && setCounted(l.id, e.target.value)} /> : (l.counted ?? "—")}</TableCell>
                <TableCell className={`text-right font-medium ${d ? (d < 0 ? "text-destructive" : "text-success") : ""}`}>{d === null ? "—" : d > 0 ? `+${d}` : d}</TableCell></TableRow>); })}
            </TableBody></Table></div>
        </div>}
      </div>
    </div>
  );
}
