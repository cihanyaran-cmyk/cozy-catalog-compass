import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MessageCircle, Save, RefreshCw, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { getMessagingSettings, saveMessagingPhone } from "@/lib/messaging.functions";
import { businessPhone } from "@/lib/messaging";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_app/bildirimler")({
  head: () => ({ meta: [
    { title: "WhatsApp & Bildirimler — CA MAĞAZA TAKİP" },
    { name: "description", content: "Mağaza WhatsApp işletme numarası ve bağlantı durumu." },
    { property: "og:title", content: "WhatsApp & Bildirimler — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Mağaza bildirim bağlantılarının yönetimi." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: Messaging,
});

function Messaging() {
  const { roles } = useAuth();
  const isAdmin = roles.includes("admin");
  const getSettings = useServerFn(getMessagingSettings);
  const savePhone = useServerFn(saveMessagingPhone);
  const qc = useQueryClient();
  const [edited, setEdited] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const settings = useQuery({ queryKey: ["messaging-settings"], queryFn: () => getSettings(), enabled: isAdmin });
  if (!isAdmin) return <p role="alert" className="text-destructive">Bu alan yalnızca yöneticiler içindir.</p>;
  const phone = edited ?? settings.data?.phone ?? "";
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = businessPhone.safeParse(phone);
    if (!parsed.success) { toast.error("Ülke koduyla geçerli bir cep telefonu girin."); return; }
    setSaving(true);
    try {
      const result = await savePhone({ data: parsed.data });
      setEdited(result.phone);
      await qc.invalidateQueries({ queryKey: ["messaging-settings"] });
      toast.success("İşletme cep telefonu kaydedildi.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Telefon kaydedilemedi."); }
    finally { setSaving(false); }
  }
  const state = settings.data?.state;
  return <div className="max-w-3xl space-y-8">
    <PageHeader title="WhatsApp & Bildirimler" />
    <section className="space-y-5 border-b pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-display text-xl font-semibold"><MessageCircle className="text-primary" />WhatsApp Business</h2><Badge variant={state === "connected" ? "secondary" : "outline"}>{settings.isError ? "Durum okunamadı" : settings.isPending ? "Kontrol ediliyor" : state === "connected" ? "Numara bağlantısı doğrulandı" : state === "error" ? "Bağlantı kontrol edilemedi" : "Bağlantı kurulmadı"}</Badge></div>
      <form onSubmit={save} className="space-y-3"><Label htmlFor="business-phone">İşletme cep telefonu</Label><div className="flex flex-wrap gap-2"><Input id="business-phone" type="tel" autoComplete="tel" placeholder="+90 5xx xxx xx xx" value={phone} onChange={(e) => setEdited(e.target.value)} maxLength={30} className="min-w-0 flex-1" disabled={saving || settings.isPending} /><Button type="submit" disabled={saving || settings.isPending}><Save />Kaydet</Button></div></form>
      {settings.data?.connectedPhone && <p className="text-sm">Bağlı işletme numarası: <strong>{settings.data.connectedPhone}</strong></p>}
      {!settings.isPending && state !== "connected" && <p className="text-sm text-muted-foreground">Telefon kaydı bağlantı kurmaz. Bağlantı Lovable içindeki Bağlantılar → WhatsApp Business bölümünde Meta'nın e-posta ve telefon doğrulamasıyla tamamlanır.</p>}
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={settings.isFetching} onClick={() => settings.refetch()}><RefreshCw />Bağlantıyı kontrol et</Button><Button variant="outline" asChild><a href="https://business.facebook.com/latest/whatsapp_manager" target="_blank" rel="noreferrer"><ExternalLink />WhatsApp Manager</a></Button></div>
      <p className="text-sm text-muted-foreground">Otomatik sipariş bildirimleri henüz etkin değil. WhatsApp bağlantısı, mesaj şablonları ve gelen mesaj hedefi tamamlandıktan sonra etkinleştirilecek.</p>
    </section>
    <section className="space-y-2"><h2 className="font-display text-xl font-semibold">Mağaza e-postası</h2><p className="text-sm">mobiliyum@calitelli.com</p><Badge variant="outline">Gönderici alan adı kurulumu bekleniyor</Badge></section>
  </div>;
}