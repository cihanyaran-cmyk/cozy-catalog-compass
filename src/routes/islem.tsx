import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, X, PackageCheck, Send, Star, Armchair } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { portalData, PRODUCTION_LABELS, type PortalData } from "@/lib/production";
import { STATUS_LABELS } from "@/lib/orders";
import { formatDate, formatTL, formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/islem")({
  head: () => ({ meta: [
    { title: "Sipariş İşlemleri — CA MAĞAZA TAKİP" },
    { name: "description", content: "Size özel teklif, üretim ve teslimat işlemleri." },
    { property: "og:title", content: "Sipariş İşlemleri — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Teklif ve sipariş işlemleri." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex,nofollow" }, { name: "referrer", content: "no-referrer" },
  ] }), component: Portal,
});

function Portal() {
  const [token, setToken] = useState("");
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState("");
  const [rating, setRating] = useState(0);
  async function load(t: string, action = "view") {
    setBusy(true);
    try {
      const response = await fetch("/api/public/workflow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: t, action, body, rating: rating || null }) });
      const result: unknown = await response.json();
      if (!response.ok) {
        const message = result && typeof result === "object" && "error" in result ? String(result.error) : "İşlem yapılamadı";
        throw new Error(message);
      }
      setData(portalData.parse(result)); setError("");
      if (action !== "view") { toast.success("Kaydedildi"); setBody(""); }
    } catch (e) { const message = e instanceof Error ? e.message : "Sayfa açılamadı"; if (action === "view") setError(message); else toast.error(message); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    const t = window.location.hash.slice(1);
    if (!/^[a-f0-9]{64}$/.test(t)) { setError("Bağlantı geçersiz. Mağazadan yeni bağlantı isteyin."); return; }
    setToken(t); void load(t);
    // Initial load reads only the URL capability; subsequent actions use current form state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const supplier = data?.audience === "supplier";
  return <main className="mx-auto min-h-screen max-w-3xl px-4 py-8 sm:px-8">
    <header className="mb-8 flex items-center gap-3 border-b pb-5"><Armchair className="text-primary" /><h1 className="font-display text-2xl font-semibold">CA MAĞAZA TAKİP</h1></header>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!data && !error && <p className="text-muted-foreground">Yükleniyor…</p>}
    {data && <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-display text-xl font-semibold">{supplier ? "Üretim siparişi" : data.doc_type === "quote" ? "Teklif" : "Sipariş"} #{data.number}</h2><p className="mt-2 text-sm text-muted-foreground">{supplier ? "Termin" : "Teslim tarihi"}: {data.deadline ? formatDate(data.deadline) : "Belirlenmedi"}</p></div><Badge>{supplier ? PRODUCTION_LABELS[data.state] : STATUS_LABELS[data.state] ?? data.state}</Badge></div>
      <div className="divide-y border-y">{data.items.map((i, n) => <section key={n} className="py-4"><div className="flex justify-between gap-4"><h3 className="font-medium">{i.name}</h3><span className="shrink-0">{i.quantity} adet</span></div><p className="text-sm text-muted-foreground">{i.code} · {[i.color, i.fabric, i.dimensions].filter(Boolean).join(" · ")}</p>{i.specifications && <p className="mt-2 whitespace-pre-wrap text-sm">{i.specifications}</p>}<div className="mt-2 flex flex-wrap justify-between gap-2 text-sm"><span>{supplier ? "Birim alış" : "Birim fiyat"}: {formatTL(i.unit_cost)}{supplier && i.vat_rate !== undefined ? ` · KDV %${i.vat_rate}` : ""}</span>{i.deadline && <span>Termin: {formatDate(i.deadline)}</span>}</div></section>)}</div>
      <div className="flex justify-between text-lg font-semibold"><span>Toplam</span><span>{formatTL(data.total)}</span></div>
      {supplier ? <section className="space-y-3">
        {data.note && <p className="whitespace-pre-wrap text-sm">{data.note}</p>}
        {["requested", "accepted"].includes(data.state) && <Textarea aria-label="Tedarikçi notu" placeholder="Üretim notu / ret nedeni" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} />}
        <div className="flex flex-wrap gap-2">{data.state === "requested" && <><Button disabled={busy} onClick={() => load(token, "accept")}><Check />Üretimi onayla</Button><Button variant="destructive" disabled={busy || !body.trim()} onClick={() => load(token, "reject")}><X />Reddet</Button></>}{data.state === "accepted" && <Button disabled={busy} onClick={() => load(token, "ready")}><PackageCheck />Ürün hazır</Button>}</div>
      </section> : <>
        {data.doc_type === "quote" && (data.approved ? <Badge variant="secondary">Teklifiniz onaylandı</Badge> : <Button disabled={busy} onClick={() => load(token, "approve")}><Check />Teklifi onayla</Button>)}
        {data.shipment_approved && <Badge variant="secondary">Sevkiyat mağaza tarafından onaylandı</Badge>}
        <section className="space-y-3 border-t pt-5"><h3 className="font-semibold">Mağaza ile mesajlaşma</h3>
          {data.messages?.map((m, n) => <div key={n} className="border-l-2 border-primary pl-3"><div className="text-xs text-muted-foreground">{m.author === "store" ? "Mağaza" : "Siz"} · {formatDateTime(m.created_at)}</div><p className="whitespace-pre-wrap text-sm">{m.body}</p></div>)}
          <Textarea aria-label="Mesajınız" placeholder="Mesajınız" maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} /><Button disabled={busy || !body.trim()} onClick={() => load(token, "message")}><Send />Gönder</Button>
        </section>
        {data.survey_due && <section className="space-y-3 border-t pt-5"><h3 className="font-semibold">Teslimat memnuniyeti</h3>{data.feedback ? <p>Değerlendirmeniz: {data.feedback} / 5. Teşekkür ederiz.</p> : <><div className="flex gap-2" role="group" aria-label="Memnuniyet puanı">{[1, 2, 3, 4, 5].map((n) => <Button key={n} size="icon" variant={n <= rating ? "default" : "outline"} aria-label={`${n} puan`} aria-pressed={rating === n} onClick={() => setRating(n)}><Star /></Button>)}</div><Button disabled={busy || !rating} onClick={() => load(token, "survey")}>Değerlendirmeyi gönder</Button></>}</section>}
      </>}
      <Button variant="outline" disabled={busy} onClick={() => load(token)}>Güncelle</Button>
    </div>}
  </main>;
}