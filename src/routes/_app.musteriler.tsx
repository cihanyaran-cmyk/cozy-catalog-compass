import { csvCell } from "@/lib/reports";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Download } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatTL, formatDate } from "@/lib/format";
import { Switch } from "@/components/ui/switch";
import { Select as StatusSelect, SelectContent as StatusContent, SelectItem as StatusItem, SelectTrigger as StatusTrigger, SelectValue as StatusValue } from "@/components/ui/select";
import { useAuth } from "@/lib/auth";
import { OrderTotal } from "@/components/app/OrderTotal";
import { readAllRows, totalsByParty } from "@/lib/order-summary";

type Customer = Tables<"customers">;

export const Route = createFileRoute("/_app/musteriler")({
  validateSearch: (s: Record<string, unknown>): { q?: string } => (typeof s["q"] === "string" ? { q: s["q"] } : {}),
  head: () => ({ meta: [
    { title: "Müşteriler — CA MAĞAZA TAKİP" },
    { name: "description", content: "Müşteri kartları, gruplar ve bakiyeler." },
    { property: "og:title", content: "Müşteriler — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Müşteri kartları ve bakiyeler." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Customers,
});

const empty = { full_name: "", phone: "", phone2: "", email: "", address: "", city: "", district: "", country: "", tax_no: "", notes: "", group_id: "" };

function Customers() {
  const { q: initialQ } = Route.useSearch();
  const { hasRole, roles } = useAuth();
  const canWrite = hasRole("sales") || hasRole("accounting");
  const canDelete = roles.includes("admin");
  const qc = useQueryClient();
  const [activity, setActivity] = useState("active");
  async function toggleActive(id: string, active: boolean) {
    const { error } = await supabase.from("customers").update({ active }).eq("id", id);
    if (error) toast.error(error.message); else { toast.success(active ? "Cari aktif yapıldı" : "Cari pasif yapıldı"); qc.invalidateQueries(); }
  }
  const [q, setQ] = useState(initialQ ?? "");
  const [group, setGroup] = useState("all");
  const [editing, setEditing] = useState<Customer | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  useEffect(() => setQ(initialQ ?? ""), [initialQ]);

  const groups = useQuery({ queryKey: ["customer_groups"], queryFn: async () => (await supabase.from("customer_groups").select("*").order("name")).data ?? [] });
  const list = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("customers").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const orders = useQuery({ queryKey: ["customer-order-totals"], queryFn: () => readAllRows((from, to) => supabase.from("sales").select("id,customer_id,total,status").is("archived_at", null).in("doc_type", ["order", "sale"]).order("id").range(from, to)) });
  const customerTotals = totalsByParty(orders.data ?? [], s => s.customer_id);
  const save = useMutation({
    mutationFn: async () => {
      const payload = { ...form, group_id: form.group_id || null };
      const res = editing
        ? await supabase.from("customers").update(payload).eq("id", editing.id)
        : await supabase.from("customers").insert(payload);
      if (res.error) throw res.error;
    },
    onSuccess: () => { toast.success("Müşteri kaydedildi"); setOpen(false); qc.invalidateQueries({ queryKey: ["customers"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("customers").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { toast.success("Müşteri silindi"); qc.invalidateQueries({ queryKey: ["customers"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const groupName = (id: string | null) => groups.data?.find((g) => g.id === id)?.name ?? "—";
  const term = q.trim().toLocaleLowerCase("tr");
  const rows = (list.data ?? []).filter((c) =>
    (activity === "all" || c.active === (activity === "active")) && (group === "all" || c.group_id === group) &&
    (!term || c.full_name.toLocaleLowerCase("tr").includes(term) || (c.phone ?? "").includes(term)));

  function openNew() { setEditing(null); setForm(empty); setOpen(true); }
  function openEdit(c: Customer) {
    setEditing(c);
    setForm({ full_name: c.full_name, phone: c.phone ?? "", phone2: c.phone2 ?? "", email: c.email ?? "", address: c.address ?? "", city: c.city ?? "", district: c.district ?? "", country: c.country ?? "", tax_no: c.tax_no ?? "", notes: c.notes ?? "", group_id: c.group_id ?? "" });
    setOpen(true);
  }
  function exportCsv() {
    const head = ["Ad Soyad", "Telefon", "E-posta", "Şehir", "Grup", "Bakiye"];
    const lines = rows.map((c) => [c.full_name, c.phone, c.email, c.city, groupName(c.group_id), c.balance].map(csvCell).join(";"));
    const blob = new Blob(["\uFEFF" + [head.join(";"), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "musteriler.csv"; a.click();
  }
  const f = (k: keyof typeof empty) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <div>
      <PageHeader title="Müşteriler" description={`${rows.length} kayıt`} actions={<>
        <Button variant="outline" onClick={exportCsv}><Download />Excel</Button>
        {canWrite && <Button onClick={openNew}><Plus />Yeni Müşteri</Button>}
      </>} />
      <div className="mb-4 flex flex-wrap gap-3">
        <StatusSelect value={activity} onValueChange={setActivity}><StatusTrigger className="w-40"><StatusValue /></StatusTrigger><StatusContent><StatusItem value="active">Aktif cariler</StatusItem><StatusItem value="passive">Pasif cariler</StatusItem><StatusItem value="all">Tüm cariler</StatusItem></StatusContent></StatusSelect>
        <Input className="max-w-xs" placeholder="Ad veya telefon ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={group} onValueChange={setGroup}>
          <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tüm gruplar</SelectItem>
            {groups.data?.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <OrderTotal rows={(orders.data ?? []).filter(s => rows.some(c => c.id === s.customer_id))} label="Seçili müşterilerin sipariş / satış toplamı" loading={orders.isPending || list.isPending} error={orders.isError || list.isError} />
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Ad Soyad</TableHead><TableHead>Telefon</TableHead><TableHead className="hidden md:table-cell">Şehir</TableHead>
            <TableHead className="hidden md:table-cell">Grup</TableHead><TableHead className="text-right">Sipariş / satış</TableHead><TableHead className="text-right">Bakiye</TableHead>
            <TableHead className="hidden lg:table-cell">Kayıt</TableHead><TableHead />
          </TableRow></TableHeader>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={8} className="py-10 text-center text-muted-foreground">{list.isLoading ? "Yükleniyor…" : "Kayıt bulunamadı."}</TableCell></TableRow>}
            {rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-medium"><Link to="/cari/$id" params={{ id: c.id }} className="hover:underline">{c.full_name}</Link></TableCell>
                <TableCell>{c.phone}</TableCell>
                <TableCell className="hidden md:table-cell">{c.city}</TableCell>
                <TableCell className="hidden md:table-cell">{groupName(c.group_id)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{orders.isError ? "—" : orders.isPending ? "…" : formatTL(customerTotals.get(c.id) ?? 0)}</TableCell>
                <TableCell className={`text-right ${Number(c.balance) > 0 ? "text-destructive" : ""}`}>{formatTL(c.balance)}</TableCell>
                <TableCell className="hidden lg:table-cell text-muted-foreground">{formatDate(c.created_at)}</TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {canWrite && <label className="inline-flex items-center gap-2 mr-2 text-xs"><Switch aria-label={`${c.full_name} aktif`} checked={c.active} onCheckedChange={v => toggleActive(c.id, v)} />{c.active ? "Aktif" : "Pasif"}</label>}
                  {canWrite && <Button size="icon" variant="ghost" aria-label="Düzenle" onClick={() => openEdit(c)}><Pencil /></Button>}
                  {canDelete && <Button size="icon" variant="ghost" aria-label="Sil" onClick={() => { if (confirm(`${c.full_name} silinsin mi?`)) remove.mutate(c.id); }}><Trash2 /></Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader><DialogTitle>{editing ? "Müşteriyi düzenle" : "Yeni müşteri"}</DialogTitle></DialogHeader>
          <form id="cf" className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div className="space-y-2 sm:col-span-2"><Label>Ad Soyad *</Label><Input required {...f("full_name")} /></div>
            <div className="space-y-2"><Label>Telefon</Label><Input {...f("phone")} /></div>
            <div className="space-y-2"><Label>Telefon 2</Label><Input {...f("phone2")} /></div>
            <div className="space-y-2"><Label>E-posta</Label><Input type="email" {...f("email")} /></div>
            <div className="space-y-2"><Label>Şehir</Label><Input {...f("city")} /></div>
            <div className="space-y-2"><Label>İlçe</Label><Input {...f("district")} /></div>
            <div className="space-y-2"><Label>Ülke</Label><Input {...f("country")} /></div>
            <div className="space-y-2"><Label>Vergi / TC No</Label><Input {...f("tax_no")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Grup</Label>
              <Select value={form.group_id || "none"} onValueChange={(v) => setForm({ ...form, group_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="none">Grupsuz</SelectItem>{groups.data?.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}</SelectContent>
              </Select></div>
            <div className="space-y-2 sm:col-span-2"><Label>Adres</Label><Textarea rows={2} {...f("address")} /></div>
            <div className="space-y-2 sm:col-span-2"><Label>Özel notlar</Label><Textarea rows={2} {...f("notes")} /></div>
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Vazgeç</Button><Button type="submit" form="cf" disabled={save.isPending}>Kaydet</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
