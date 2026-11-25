import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL } from "@/lib/format";
import { Switch } from "@/components/ui/switch";
import { Select as StatusSelect, SelectContent as StatusContent, SelectItem as StatusItem, SelectTrigger as StatusTrigger, SelectValue as StatusValue } from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { SupplierOrderFilter } from "@/components/app/SupplierOrderFilter";
import { OrderTotal } from "@/components/app/OrderTotal";
import { purchaseMatches, readAllRows, totalsByParty } from "@/lib/order-summary";

export const Route = createFileRoute("/_app/tedarikciler")({
  head: () => ({ meta: [
    { title: "Tedarikçiler — CA MAĞAZA TAKİP" },
    { name: "description", content: "Tedarikçi kartları ve borç durumu." },
    { property: "og:title", content: "Tedarikçiler — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Tedarikçi kartları." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Suppliers,
});

const empty = { name: "", contact_name: "", phone: "", email: "", address: "", tax_no: "", notes: "" };

function Suppliers() {
  const { hasRole } = useAuth();
  const canWrite = hasRole("accounting") || hasRole("warehouse");
  const qc = useQueryClient();
  const [activity, setActivity] = useState("active");
  const [orderFilter, setOrderFilter] = useState("all");
  async function toggleActive(id: string, active: boolean) {
    const { error } = await supabase.from("suppliers").update({ active }).eq("id", id);
    if (error) toast.error(error.message); else { toast.success(active ? "Cari aktif yapıldı" : "Cari pasif yapıldı"); qc.invalidateQueries(); }
  }
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Tables<"suppliers"> | null>(null);
  const [form, setForm] = useState(empty);
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["suppliers"], queryFn: async () => (await supabase.from("suppliers").select("*").order("name")).data ?? [] });
  const orders = useQuery({ queryKey: ["supplier-order-totals"], queryFn: () => readAllRows((from, to) => supabase.from("purchase_orders").select("id,supplier_id,total,status,archived_at,supplier_approval_required,supplier_approved_at,production_orders(state)").is("archived_at", null).order("id").range(from, to)) });
  const filteredOrders = (orders.data ?? []).filter(p => purchaseMatches(p, orderFilter));
  const supplierTotals = totalsByParty(filteredOrders, p => p.supplier_id);
  const save = useMutation({
    mutationFn: async () => {
      const r = editing ? await supabase.from("suppliers").update(form).eq("id", editing.id) : await supabase.from("suppliers").insert(form);
      if (r.error) throw r.error;
    },
    onSuccess: () => { toast.success("Tedarikçi kaydedildi"); setOpen(false); qc.invalidateQueries({ queryKey: ["suppliers"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("suppliers").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["suppliers"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  const f = (k: keyof typeof empty) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });
  const term = q.trim().toLocaleLowerCase("tr");
  const rows = (list.data ?? []).filter((s) =>
    (activity === "all" || s.active === (activity === "active")) &&
    (!term || s.name.toLocaleLowerCase("tr").includes(term) || (s.contact_name ?? "").toLocaleLowerCase("tr").includes(term) ||
      (s.phone ?? "").includes(term) || (s.email ?? "").toLocaleLowerCase("tr").includes(term) || (s.tax_no ?? "").includes(term)) &&
    (orderFilter === "all" || filteredOrders.some(p => p.supplier_id === s.id)));
  return (
    <div>
      <PageHeader title="Tedarikçiler" description={`${rows.length} tedarikçi`} actions={canWrite && <Button onClick={() => { setEditing(null); setForm(empty); setOpen(true); }}><Plus />Yeni Tedarikçi</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <StatusSelect value={activity} onValueChange={setActivity}><StatusTrigger className="w-40"><StatusValue /></StatusTrigger><StatusContent><StatusItem value="active">Aktif cariler</StatusItem><StatusItem value="passive">Pasif cariler</StatusItem><StatusItem value="all">Tüm cariler</StatusItem></StatusContent></StatusSelect>
        <SupplierOrderFilter value={orderFilter} onChange={setOrderFilter} />
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="w-full max-w-xs pl-9" placeholder="Firma, yetkili, telefon, e-posta veya vergi no ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {term && <Button variant="ghost" size="sm" onClick={() => setQ("")}>Aramayı temizle</Button>}
      </div>
      <OrderTotal rows={filteredOrders.filter(p => rows.some(s => s.id === p.supplier_id))} label="Seçili tedarikçi siparişleri toplamı" loading={orders.isPending || list.isPending} error={orders.isError || list.isError} />
      <div className="rounded-lg border bg-card"><Table>
        <TableHeader><TableRow><TableHead>Firma</TableHead><TableHead>Yetkili</TableHead><TableHead>Telefon</TableHead><TableHead className="text-right">Seçili siparişler</TableHead><TableHead className="text-right">Borcumuz</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {rows.length === 0 && <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">{orders.isPending || list.isPending ? "Yükleniyor…" : "Seçiminizle eşleşen tedarikçi bulunamadı."}</TableCell></TableRow>}
          {rows.map((s) => (
            <TableRow key={s.id}><TableCell className="font-medium"><Link to="/tedarikci-cari/$id" params={{ id: s.id }} className="text-primary hover:underline">{s.name}</Link></TableCell><TableCell>{s.contact_name}</TableCell><TableCell>{s.phone}</TableCell>
              <TableCell className="text-right whitespace-nowrap">{orders.isError ? "—" : orders.isPending ? "…" : formatTL(supplierTotals.get(s.id) ?? 0)}</TableCell>
              <TableCell className="text-right">{formatTL(s.balance)}</TableCell>
              <TableCell className="whitespace-nowrap text-right"><Button asChild variant="outline" size="sm" className="mr-2"><Link to="/tedarikci-cari/$id" params={{ id: s.id }}>Siparişler / Cari</Link></Button>{canWrite && <>
                <label className="inline-flex items-center gap-2 mr-2 text-xs"><Switch aria-label={`${s.name} aktif`} checked={s.active} onCheckedChange={v => toggleActive(s.id, v)} />{s.active ? "Aktif" : "Pasif"}</label>
                <Button size="icon" variant="ghost" aria-label="Düzenle" onClick={() => { setEditing(s); setForm({ name: s.name, contact_name: s.contact_name ?? "", phone: s.phone ?? "", email: s.email ?? "", address: s.address ?? "", tax_no: s.tax_no ?? "", notes: s.notes ?? "" }); setOpen(true); }}><Pencil /></Button>
                <Button size="icon" variant="ghost" aria-label="Sil" onClick={() => { if (confirm(`${s.name} silinsin mi?`)) remove.mutate(s.id); }}><Trash2 /></Button></>}</TableCell></TableRow>))}
        </TableBody></Table></div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>{editing ? "Tedarikçiyi düzenle" : "Yeni tedarikçi"}</DialogTitle></DialogHeader>
          <form id="sf" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div className="space-y-2 sm:col-span-2"><Label>Firma adı *</Label><Input required {...f("name")} /></div>
            <div className="space-y-2"><Label>Yetkili</Label><Input {...f("contact_name")} /></div>
            <div className="space-y-2"><Label>Telefon</Label><Input {...f("phone")} /></div>
            <div className="space-y-2"><Label>E-posta</Label><Input type="email" {...f("email")} /></div>
            <div className="space-y-2"><Label>Vergi No</Label><Input {...f("tax_no")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Adres</Label><Textarea rows={2} {...f("address")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Notlar</Label><Textarea rows={2} {...f("notes")} /></div>
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button><Button type="submit" form="sf" disabled={save.isPending}>Kaydet</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
