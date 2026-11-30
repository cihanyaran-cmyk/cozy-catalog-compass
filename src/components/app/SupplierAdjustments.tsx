import { useState } from "react"; import { Pencil, Trash2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { formatTL, formatDate } from "@/lib/format";
import { explainSupplierBalance } from "@/lib/supplier-audit.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TransferEditButton, usePartyTransfers } from "./TransferEditButton";
import { isRemovedLedgerEntry, transferForEntry } from "@/lib/transfer-history";
import { isDocumentCorrection } from "@/lib/sales";

export function SupplierAdjustments({ supplierId }: { supplierId: string }) {
  const { hasRole, session } = useAuth();
  const canEdit = hasRole("accounting");
  const transfers = usePartyTransfers("supplier", supplierId);
  const qc = useQueryClient();
  const explain = useServerFn(explainSupplierBalance);
  const [direction, setDirection] = useState<"increase" | "decrease">("increase");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [analysis, setAnalysis] = useState<{ text: string; expected: number; recorded: number } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const list = useQuery({ queryKey: ["supplier-adjustments", supplierId], queryFn: async () => {
    const { data, error } = await supabase.from("supplier_balance_adjustments").select("*").eq("supplier_id", supplierId).order("created_at", { ascending: false });
    if (error) throw error; return data ?? [];
  } });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount.replace(",", "."));
    if (!(value > 0) || description.trim().length < 3) { toast.error("Geçerli tutar ve en az 3 karakter açıklama girin."); return; }
    setSaving(true);
    const { error } = await supabase.from("supplier_balance_adjustments").insert({ supplier_id: supplierId, direction, amount: value, description: description.trim(), created_by: session!.user.id });
    setSaving(false);
    if (error) { toast.error("Hareket kaydedilemedi."); return; }
    toast.success("Bakiye hareketi işlendi.");
    setAmount(""); setDescription("");
    qc.invalidateQueries({ queryKey: ["supplier-adjustments", supplierId] });
    qc.invalidateQueries({ queryKey: ["supplier", supplierId] });
  }
  async function analyze() {
    setAnalyzing(true);
    try { setAnalysis(await explain({ data: { supplierId } })); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Analiz yapılamadı."); }
    finally { setAnalyzing(false); }
  }

  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-xl font-semibold">Bakiye hareketleri</h2>
      {canEdit && <Button variant="outline" onClick={analyze} disabled={analyzing}>{analyzing ? "İnceleniyor…" : "Yapay zekâ ile tutarsızlık ara"}</Button>}</div>
    {analysis && <div className="rounded-md border bg-muted/40 p-4 text-sm"><p className="mb-2 text-muted-foreground">Kayıtlı bakiye {formatTL(analysis.recorded)} · Hareketlerden hesaplanan {formatTL(analysis.expected)}</p><p className="whitespace-pre-wrap">{analysis.text}</p></div>}
    {canEdit && <form onSubmit={save} className="grid gap-3 sm:grid-cols-[180px_160px_1fr_auto] sm:items-start">
      <select aria-label="Yön" value={direction} onChange={(e) => setDirection(e.target.value as "increase" | "decrease")} className="h-9 rounded-md border bg-background px-2 text-sm"><option value="increase">Borç artışı</option><option value="decrease">Borç azalışı</option></select>
      <Input aria-label="Tutar" inputMode="decimal" placeholder="Tutar (₺)" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <Textarea aria-label="Açıklama" placeholder="Açıklama (ör. fiyat farkı faturası)" rows={1} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      <Button type="submit" disabled={saving}>{saving ? "Kaydediliyor…" : "Hareketi işle"}</Button></form>}
    <Table><TableHeader><TableRow><TableHead>Tarih</TableHead><TableHead>Açıklama</TableHead><TableHead className="text-right">Tutar</TableHead>{canEdit&&<TableHead className="text-right no-print">İşlem</TableHead>}</TableRow></TableHeader><TableBody>
      {list.data?.filter(a => !(a.description ?? "").includes("Virman")).filter(a => !isDocumentCorrection(a.description) && !isRemovedLedgerEntry(a.description, false, transfers.data ?? [])).map((a) => <TableRow key={a.id}><TableCell>{formatDate(a.created_at)}</TableCell><TableCell>{a.description}</TableCell><TableCell className="text-right no-print">{a.direction === "increase" ? "+" : "−"}{formatTL(a.amount)}</TableCell>{canEdit&&<TableCell className="text-right no-print">{(() => { const tr = transferForEntry(transfers.data ?? [], a.description); return tr ? <TransferEditButton transfer={tr} /> : <div className="inline-flex items-center gap-1"><Button type="button" variant="ghost" size="icon" title="Düzenle" onClick={async()=>{const v=window.prompt("Yeni tutar (₺):",String(a.amount));if(v===null)return;const d=window.prompt("Açıklama:",a.description);if(d===null)return;const n=Number(v.replace(",","."));if(!(n>0)||d.trim().length<3){toast.error("Geçersiz tutar/açıklama");return;}const{error,count}=await supabase.from("supplier_balance_adjustments").update({amount:n,description:d.trim()},{count:"exact"}).eq("id",a.id);if(error){toast.error(error.message);return;}if(!count){toast.error("Veritabanı düzenleme yetkisi (RLS) kapalı - SQL izni gerekli");return;}else{toast.success("Güncellendi");qc.invalidateQueries({ queryKey: ["supplier-adjustments", supplierId] });qc.invalidateQueries();}}}><Pencil className="h-4 w-4" /></Button><Button type="button" variant="ghost" size="icon" className="text-destructive" title="Sil" onClick={async()=>{if(!window.confirm("Bu hareket silinsin mi?"))return;const{error,count}=await supabase.from("supplier_balance_adjustments").delete({count:"exact"}).eq("id",a.id);if(error){toast.error(error.message);return;}if(!count){toast.error("Veritabanı silme yetkisi (RLS) kapalı - SQL izni gerekli");return;}else{toast.success("Silindi");qc.invalidateQueries({ queryKey: ["supplier-adjustments", supplierId] });qc.invalidateQueries();}}}><Trash2 className="h-4 w-4" /></Button></div>; })()}</TableCell>}</TableRow>)}
      {!list.data?.filter(a => !isDocumentCorrection(a.description) && !isRemovedLedgerEntry(a.description, false, transfers.data ?? [])).length && <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">Elle girilmiş hareket yok.</TableCell></TableRow>}
    </TableBody></Table>
  </section>;
}
