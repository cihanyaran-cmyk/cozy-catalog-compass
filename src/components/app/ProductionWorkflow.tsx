import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Link2, Save, Send, Truck, Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { makeWorkflowLink } from "@/lib/workflow.functions";
import { PRODUCTION_LABELS, canShipProcurement, reminderDate, surveyDate } from "@/lib/production";
import { useAuth } from "@/lib/auth";
import { formatDate, formatTL, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Sale = { manual_procurement: boolean; customer_approval_required: boolean; supplier_approval_required: boolean; id: string; doc_type: string; confirmed_at: string | null; status: string; delivery_date: string | null; actual_delivery_date: string | null };
type Line = { sale_item_id: string; supplier_id: string; unit_cost: string; deadline: string; specifications: string };

export function ProductionWorkflow({ sale }: { sale: Sale }) {
  const qc = useQueryClient();
  const { hasRole } = useAuth();
  const canWrite = hasRole("sales");
  const makeLink = useServerFn(makeWorkflowLink);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [body, setBody] = useState("");
  const [edits, setEdits] = useState<Record<string, Partial<Line>>>({});
  const workflow = useQuery({ queryKey: ["workflow", sale.id], queryFn: async () => {
    const { data, error } = await supabase.from("sale_workflows").select("*").eq("sale_id", sale.id).maybeSingle(); if (error) throw error; return data;
  } });
  const items = useQuery({ queryKey: ["production-items", sale.id], queryFn: async () => {
    const { data, error } = await supabase.from("sale_items").select("id,description,quantity,products(name,supplier_id,purchase_price,color,fabric,dimensions),production_lines(*)").eq("sale_id", sale.id); if (error) throw error; return data ?? [];
  } });
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: async () => {
    const { data, error } = await supabase.from("suppliers").select("*").order("name"); if (error) throw error; return data ?? [];
  } });
  const orders = useQuery({ queryKey: ["production", sale.id], queryFn: async () => {
    const { data, error } = await supabase.from("production_orders").select("*,suppliers(name),purchase_orders(doc_no,total,expected_date)").eq("sale_id", sale.id); if (error) throw error; return data ?? [];
  } });
  const messages = useQuery({ queryKey: ["workflow-messages", sale.id], queryFn: async () => {
    const { data, error } = await supabase.from("workflow_messages").select("*").eq("sale_id", sale.id).order("created_at"); if (error) throw error; return data ?? [];
  } });
  const feedback = useQuery({ queryKey: ["feedback", sale.id], queryFn: async () => {
    const { data, error } = await supabase.from("delivery_feedback").select("*").eq("sale_id", sale.id).maybeSingle(); if (error) throw error; return data;
  } });
  const editableItems = (items.data ?? []).filter(i => {
    if (!i.production_lines) return !orders.data?.length;
    const order = orders.data?.find(o => o.id === i.production_lines?.production_id);
    return !order || (["requested", "accepted"].includes(order.state) && !order.accepted_at);
  });
  const lines: Line[] = editableItems.map((i) => {
    const saved = i.production_lines;
    return { sale_item_id: i.id, supplier_id: saved?.supplier_id ?? i.products?.supplier_id ?? "", unit_cost: String(saved?.unit_cost ?? i.products?.purchase_price ?? 0), deadline: saved?.deadline ?? sale.delivery_date ?? "", specifications: saved?.specifications ?? [i.description, i.products?.color, i.products?.fabric, i.products?.dimensions].filter(Boolean).join(" · "), ...edits[i.id] };
  });
  async function run(work: () => Promise<void>, success: string) {
    setBusy(true); try { await work(); toast.success(success); await qc.invalidateQueries(); } catch (e) { toast.error(e instanceof Error ? e.message : "İşlem yapılamadı"); } finally { setBusy(false); }
  }
  async function link(productionId: string | null) {
    await run(async () => { const result = await makeLink({ data: { saleId: sale.id, productionId } }); setUrl(`${window.location.origin}/islem#${result.token}`); }, "Yeni bağlantı oluşturuldu; önceki bağlantı kapatıldı");
  }
  async function prepare(convert = false) {
    if (lines.some((l) => !l.supplier_id || !l.deadline || !Number.isFinite(Number(l.unit_cost)) || Number(l.unit_cost) < 0)) { toast.error("Her ürün için tedarikçi, alış fiyatı ve termin gerekli"); return; }
    await run(async () => {
      const { error } = await supabase.rpc("prepare_production", { _sale: sale.id, _lines: lines.map((l) => ({ ...l, unit_cost: Number(l.unit_cost) })) }); if (error) throw error;
      if (convert) { const result = await supabase.rpc("convert_production", { _sale: sale.id }); if (result.error) throw result.error; }
      setEdits({});
    }, convert ? "Tedarikçi üretim siparişleri oluşturuldu" : "Tedarik ve termin bilgileri kaydedildi");
  }
  const approved = Boolean(workflow.data?.customer_approved_at);
  const canPrepare = !["shipped", "delivered", "cancelled"].includes(sale.status);
  return <section className="mt-6 space-y-5 border-t pt-6 print:hidden">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-semibold">Tedarik & üretim</h2><div className="flex flex-wrap gap-2"><Badge variant={approved ? "secondary" : "outline"}>{approved ? "Müşteri onayladı" : sale.customer_approval_required ? "Müşteri onayı bekleniyor" : "Müşteri onayı istenmiyor"}</Badge>{canWrite && <Button variant="outline" size="sm" disabled={busy} onClick={() => link(null)}><Link2 />Müşteri bağlantısı</Button>}<Button variant="ghost" size="sm" onClick={() => qc.invalidateQueries()}>Güncelle</Button></div></div>
    {workflow.isError || orders.isError || items.isError ? <p role="alert" className="text-destructive">Üretim bilgileri yüklenemedi.</p> : null}
    {url && <div className="flex flex-wrap items-center gap-2"><Input readOnly aria-label="Paylaşım bağlantısı" value={url} className="min-w-0 flex-1" /><Button variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(url); toast.success("Bağlantı kopyalandı"); } catch { toast.error("Bağlantıyı seçerek kopyalayabilirsiniz"); } }}>Kopyala</Button><a href={url} target="_blank" rel="noreferrer" className="text-sm text-primary underline">Aç</a></div>}
    {canPrepare && <div className="space-y-4">
      {lines.map((l) => { const item = items.data?.find((i) => i.id === l.sale_item_id); const update = (patch: Partial<Line>) => setEdits({ ...edits, [l.sale_item_id]: { ...edits[l.sale_item_id], ...patch } }); return <div key={l.sale_item_id} className="space-y-3 border-b pb-4"><h3 className="font-medium">{item?.products?.name} · {item?.quantity} adet</h3><div className="grid gap-3 sm:grid-cols-3"><div className="space-y-1"><Label>Tedarikçi</Label><Select disabled={!canWrite || busy} value={l.supplier_id} onValueChange={(v) => update({ supplier_id: v })}><SelectTrigger aria-label={`Tedarikçi ${item?.products?.name}`}><SelectValue placeholder="Tedarikçi seçin" /></SelectTrigger><SelectContent>{suppliers.data?.filter(s => s.active).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div><div className="space-y-1"><Label>Birim alış ₺</Label><Input disabled={!canWrite || busy} type="number" min="0" step="0.01" aria-label="Birim alış fiyatı" value={l.unit_cost} onChange={(e) => update({ unit_cost: e.target.value })} /></div><div className="space-y-1"><Label>Üretim termin tarihi</Label><Input disabled={!canWrite || busy} type="date" aria-label="Üretim termin tarihi" value={l.deadline} onChange={(e) => update({ deadline: e.target.value })} /></div></div><Textarea disabled={!canWrite || busy} aria-label="Üretim özellikleri" placeholder="Renk, kumaş, ölçü, ambalaj ve üretim notları" maxLength={4000} value={l.specifications} onChange={(e) => update({ specifications: e.target.value })} />{canWrite && item?.production_lines && !item.production_lines.production_id && <Button size="sm" disabled={busy} onClick={() => { const lineId = item.production_lines?.id; if (lineId) void run(async () => { const { error } = await supabase.rpc("order_production_line", { _line: lineId }); if (error) throw error; }, "Ürün tedarikçiye sipariş edildi"); }}><Check />Bu ürünü onayla ve sipariş et</Button>}</div>; })}
      {canWrite && !orders.data?.length && <label className="flex items-center gap-2 text-sm"><Switch checked={sale.manual_procurement} disabled={busy} onCheckedChange={(v) => run(async () => { const { error } = await supabase.rpc("set_manual_procurement", { _sale: sale.id, _manual: v }); if (error) throw error; }, v ? "Tedarikçi siparişleri tek tek onaylanacak" : "Tedarikçi siparişleri açıldı")} aria-label="Tedarikçi siparişlerini tek tek onayla" />Tedarikçi siparişlerini tek tek onayla</label>}
      {canWrite && <div className="flex flex-wrap gap-2">{lines.length > 0 && <Button variant="outline" disabled={busy} onClick={() => prepare()}><Save />Tedarik bilgilerini kaydet</Button>}{sale.manual_procurement && lines.some(l => items.data?.find(i => i.id === l.sale_item_id)?.production_lines) && <Button variant="secondary" disabled={busy} onClick={() => prepare(true)}>Kalanların hepsini sipariş et</Button>}{!orders.data?.length && !lines.some(l => items.data?.find(i => i.id === l.sale_item_id)?.production_lines) && <Button disabled={busy || items.isPending} onClick={() => run(async () => { const { error } = await supabase.rpc("ensure_sale_procurement", { _sale: sale.id }); if (error) throw error; }, "Eksik stok kontrol edildi; gerekli tedarikçi siparişleri açıldı")}><Check />Eksik stok için sipariş aç</Button>}</div>}
    </div>}
    {orders.data?.map((o) => <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3"><div><h3 className="font-medium">{o.suppliers?.name} · Alış #{o.purchase_orders?.doc_no}</h3><p className="text-sm text-muted-foreground">{formatTL(o.purchase_orders?.total ?? 0)} · Termin: {o.purchase_orders?.expected_date ? formatDate(o.purchase_orders.expected_date) : "—"}{o.purchase_orders?.expected_date && ` · Hatırlatma: ${formatDate(reminderDate(o.purchase_orders.expected_date))}`}</p>{o.response_note && <p className="text-sm">{o.response_note}</p>}</div><div className="flex flex-wrap items-center gap-2"><Badge variant={o.state === "rejected" ? "destructive" : "secondary"}>{!o.accepted_at && o.state === "accepted" ? "Onay istenmeden üretimde" : PRODUCTION_LABELS[o.state]}</Badge>{(hasRole("sales") || hasRole("accounting") || hasRole("warehouse")) && (o.state === "requested" || (o.state === "accepted" && !o.accepted_at)) && <label className="flex items-center gap-2 text-sm"><Switch aria-label={`Tedarikçi onayı ${o.suppliers?.name}`} checked={o.state === "requested"} disabled={busy} onCheckedChange={v => run(async () => { const { error } = await supabase.rpc("set_supplier_order_approval", { _production: o.id, _required: v }); if (error) throw error; }, "Onay tercihi güncellendi")} />Onay {o.state === "requested" ? "alınsın" : "alınmasın"}</label>}{canWrite && <Button size="sm" variant="outline" disabled={busy} onClick={() => link(o.id)}><Link2 />Tedarikçi bağlantısı</Button>}</div></div>)}
    {orders.data?.length ? <div className="flex flex-wrap items-center gap-3">{workflow.data?.shipment_approved_at ? <Badge>Sevkiyat onaylandı</Badge> : (hasRole("sales") || hasRole("warehouse")) && <Button disabled={busy || !canShipProcurement(Boolean(sale.confirmed_at), orders.data.map(o => o.state))} onClick={() => run(async () => { const { error } = await supabase.rpc("set_order_status", { _id: sale.id, _status: "shipped" }); if (error) throw error; }, "Sevk edildi; ilgili tedarikçi alışları teslim alındı ve cariye işlendi")}><Truck />Sevk et</Button>}</div> : null}
    {(approved || Boolean(messages.data?.length)) && <section className="space-y-3 border-t pt-4"><h3 className="font-semibold">Müşteri mesajları</h3>{messages.data?.map((m) => <div key={m.id} className="border-l-2 border-primary pl-3"><span className="text-xs text-muted-foreground">{m.author === "customer" ? "Müşteri" : "Mağaza"} · {formatDateTime(m.created_at)}</span><p className="whitespace-pre-wrap text-sm">{m.body}</p></div>)}{canWrite && <><Textarea maxLength={2000} aria-label="Müşteriye yanıt" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Müşteriye yanıt" /><Button disabled={busy || !body.trim()} onClick={() => run(async () => { const { error } = await supabase.rpc("store_workflow_action", { _sale: sale.id, _action: "message", _body: body }); if (error) throw error; setBody(""); }, "Yanıt kaydedildi")}><Send />Yanıtla</Button></>}</section>}
    {sale.actual_delivery_date && <p className="text-sm text-muted-foreground">Memnuniyet anketi tarihi: {formatDate(surveyDate(sale.actual_delivery_date))}{feedback.data && ` · ${feedback.data.rating} / 5`}</p>}
  </section>;
}