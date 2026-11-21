import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/_app/subeler")({
  head: () => ({ meta: [
    { title: "Şubeler — CA MAĞAZA TAKİP" },
    { name: "description", content: "Mağaza ve şube tanımları." },
    { property: "og:title", content: "Şubeler — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Mağaza ve şube tanımları." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Branches,
});

function Branches() {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: "", phone: "", address: "" });
  const list = useQuery({ queryKey: ["branches"], queryFn: async () => (await supabase.from("branches").select("*").order("created_at")).data ?? [] });
  const add = useMutation({
    mutationFn: async () => { const { error } = await supabase.from("branches").insert(form); if (error) throw error; },
    onSuccess: () => { toast.success("Şube eklendi"); setForm({ name: "", phone: "", address: "" }); qc.invalidateQueries({ queryKey: ["branches"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("branches").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["branches"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div>
      <PageHeader title="Şubeler" description="Birden fazla mağaza yönetimi için şubelerinizi tanımlayın." />
      <form className="mb-6 grid gap-3 rounded-lg border bg-card p-4 md:grid-cols-[1fr_1fr_2fr_auto]" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <Input required placeholder="Şube adı" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <Input placeholder="Telefon" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <Input placeholder="Adres" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        <Button type="submit" disabled={add.isPending}>Ekle</Button>
      </form>
      <div className="divide-y rounded-lg border bg-card">
        {list.data?.map((b) => (
          <div key={b.id} className="flex items-center justify-between p-4">
            <div><div className="font-medium">{b.name}</div><div className="text-sm text-muted-foreground">{[b.phone, b.address].filter(Boolean).join(" · ")}</div></div>
            <Button size="icon" variant="ghost" aria-label="Sil" onClick={() => { if (confirm(`${b.name} silinsin mi?`)) del.mutate(b.id); }}><Trash2 /></Button>
          </div>
        ))}
      </div>
    </div>
  );
}
