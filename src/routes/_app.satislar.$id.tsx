import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PaymentEditButton } from "@/components/app/PaymentEditButton";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useState } from "react";
import { Pencil, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PaymentForm } from "@/components/app/PaymentForm";
import { OrderTracking } from "@/components/app/OrderTracking";
import { InstallmentPlan } from "@/components/app/InstallmentPlan";
import { ApprovalControls } from "@/components/app/ApprovalControls";
import { ArchiveButton } from "@/components/app/ArchiveButton";
import { ProductionWorkflow } from "@/components/app/ProductionWorkflow";
import { formatTL, formatDate, formatDateTime } from "@/lib/format";
import { DOC_LABELS, METHOD_LABELS } from "@/lib/sales";
import { documentConversionTargets, type DocumentType } from "@/lib/document-conversion";

export const Route = createFileRoute("/_app/satislar/$id")({
  head: () => ({ meta: [
    { title: "Belge Detayı — CA MAĞAZA TAKİP" },
    { name: "description", content: "Satış belgesi, tahsilatlar ve çıktı." },
    { property: "og:title", content: "Belge Detayı — CA MAĞAZA TAKİP" },
    { property: "og:description", content: "Satış belgesi detayı." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: SaleDetailPage,
});

function SaleDetailPage() {
  const { id } = Route.useParams();
  return <SaleDetail saleId={id} />;
}

export function SaleDetail({ saleId, embedded, onEdit }: { saleId: string; embedded?: boolean; onEdit?: () => void }) {
  const id = saleId;
  const qc = useQueryClient();
  const nav = useNavigate();
  const [conversion, setConversion] = useState<DocumentType | null>(null);
  const [converting, setConverting] = useState(false);
  const sale = useQuery({ queryKey: ["sale", id], queryFn: async () => {
    const { data, error } = await supabase.from("sales").select("*, customers(*), warehouses(name)").eq("id", id).single();
    if (error) throw error; return data;
  } });
  const items = useQuery({ queryKey: ["sale-items", id], queryFn: async () => (await supabase.from("sale_items").select("*, products(code,name)").eq("sale_id", id)).data ?? [] });
  const pays = useQuery({ queryKey: ["sale-pays", id], queryFn: async () => (await supabase.from("payments").select("*").is("cancelled_at", null).or(sale.data?.customer_id?`sale_id.eq.${id},and(customer_id.eq.${sale.data.customer_id},sale_id.is.null)`:`sale_id.eq.${id}`).order("created_at",{ascending:false})).data ?? [] });
  const extraPays = useQuery({ queryKey: ["sale-cust-pays", sale.data?.customer_id], enabled: Boolean(sale.data?.customer_id), queryFn: async () => { const [p, sa] = await Promise.all([supabase.from("payments").select("amount,sale_id,cancelled_at").eq("customer_id", sale.data!.customer_id!), supabase.from("sales").select("id,total,paid,doc_type,status,archived_at,created_at").eq("customer_id", sale.data!.customer_id!).is("archived_at", null).neq("status", "cancelled").order("created_at")]); const unlinked = (p.data ?? []).filter((x:any) => !x.cancelled_at && !x.sale_id).reduce((a:number, x:any) => a + Number(x.amount || 0), 0); let pool = unlinked; const map: Record<string, number> = {}; for (const row of (sa.data ?? [])) { if (row.doc_type === "quote") continue; const need = Math.max(0, Number(row.total || 0) - Number(row.paid || 0)); const add = Math.min(need, pool); map[row.id] = add; pool -= add; } return map; } });
  const s = sale.data;
  if (!s) return <p className="text-muted-foreground">{sale.isError ? "Belge bulunamadı." : "Yükleniyor…"}</p>;
  const effectivePaid = Number(s.paid || 0) + Number(extraPays.data?.[s.id] ?? 0);
  const rem = Math.max(0, Number(s.total || 0) - effectivePaid);

  async function confirm(as: DocumentType) {
    setConverting(true);
    try {
      const { error } = await supabase.rpc("confirm_sale", { _id: id, _as: as });
      if (error) throw error;
      toast.success(as === "quote" ? "Teklife dönüştürüldü" : as === "sale" ? "Satışa dönüştürüldü" : "Siparişe dönüştürüldü");
      setConversion(null);
      await qc.invalidateQueries();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (error as { message?: string }).message ?? "Belge dönüştürülemedi");
    } finally {
      setConverting(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        {embedded ? <span /> : <Link to="/satislar" className="text-sm text-muted-foreground hover:text-foreground">← Satışlar</Link>}
        <div className="flex flex-wrap gap-2">
          {documentConversionTargets(s.doc_type, Boolean(s.archived_at), s.status).map(target => (
            <Button key={target} variant={target === "sale" ? "default" : "secondary"} disabled={converting}
              onClick={() => s.confirmed_at ? setConversion(target) : void confirm(target)}>
              {target === "quote" ? "Teklife dönüştür" : target === "order" ? "Siparişe dönüştür" : "Satışa dönüştür"}
            </Button>
          ))}
          {!s.archived_at && s.confirmed_at && !["delivered","cancelled","completed"].includes(s.status) && <Button variant="outline" onClick={() => onEdit ? onEdit() : nav({ to: "/satislar/yeni", search: { edit: id } })}><Pencil />Düzenle</Button>}
          <ArchiveButton kind="sale" id={id} archived={Boolean(s.archived_at)} {...(embedded ? {} : { onDone: () => nav({ to: "/satislar" }) })} />
          <Button variant="outline" onClick={() => window.print()}><Printer />Yazdır</Button>
        </div>
      </div>

      <AlertDialog open={conversion !== null} onOpenChange={open => { if (!open && !converting) setConversion(null); }}>
        <AlertDialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>{conversion === "quote" ? "Teklife dönüştürülsün mü?" : conversion === "order" ? "Siparişe dönüştürülsün mü?" : "Satışa dönüştürülsün mü?"}</AlertDialogTitle>
            <AlertDialogDescription>Belge numarası ve ürünler korunacak. Mevcut tahsilatlar, cari borç, stok, teslimat ve tedarik kayıtları değişmeyecek; yeniden işlenmeyecek.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={converting}>Vazgeç</AlertDialogCancel>
            <AlertDialogAction disabled={converting} onClick={event => { event.preventDefault(); if (conversion) void confirm(conversion); }}>
              {converting ? "Dönüştürülüyor…" : "Dönüştür"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="rounded-lg border bg-card p-6 print:border-0 print:p-0">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
          <div><div className="font-display text-xl font-semibold">CA MAĞAZA TAKİP</div>
            <div className="text-sm text-muted-foreground">{s.sale_kind === "wholesale" ? "Toptan" : "Perakende"} · {s.warehouses?.name}</div></div>
          <div className="text-right"><Badge>{DOC_LABELS[s.doc_type]}</Badge>
            <div className="mt-1 font-mono text-lg">#{s.doc_no}</div><div className="text-sm text-muted-foreground">{formatDateTime(s.created_at)}</div></div>
        </div>
        <div className="grid gap-4 py-4 text-sm sm:grid-cols-2">
          <div><div className="text-muted-foreground">Müşteri</div>
            {s.customer_id && <Link to="/cari/$id" params={{ id: s.customer_id }} className="font-medium hover:underline">{s.customers?.full_name}</Link>}
            <div>{s.customers?.phone}</div><div className="text-muted-foreground">{s.customers?.address}</div></div>
          <div className="sm:text-right">
            {s.delivery_date && <div>Teslim tarihi: <b>{formatDate(s.delivery_date)}</b></div>}
            {s.due_date && <div>Vade: <b>{formatDate(s.due_date)}</b></div>}
          </div>
        </div>
        <Table>
          <TableHeader><TableRow><TableHead>Ürün</TableHead><TableHead className="text-right">Adet</TableHead><TableHead className="text-right">Birim</TableHead><TableHead className="text-right">İnd.</TableHead><TableHead className="text-right">Tutar</TableHead></TableRow></TableHeader>
          <TableBody>{items.data?.map((i) => (
            <TableRow key={i.id}><TableCell><div className="font-medium">{i.products?.name}</div><div className="text-xs text-muted-foreground">{i.products?.code}{i.description ? ` · ${i.description}` : ""}</div></TableCell>
              <TableCell className="text-right">{i.quantity}</TableCell><TableCell className="text-right">{formatTL(i.unit_price)}</TableCell>
              <TableCell className="text-right">{Number(i.discount_pct) ? `%${i.discount_pct}` : "—"}</TableCell><TableCell className="text-right">{formatTL(i.line_total)}</TableCell></TableRow>))}
          </TableBody>
        </Table>
        <div className="ml-auto mt-4 max-w-xs space-y-1 text-sm">
          <Row l="Ara toplam" v={s.subtotal} />
          {Number(s.discount) > 0 && <Row l="İndirim" v={-Number(s.discount)} />}
          {Number(s.shipping_fee) > 0 && <Row l="Nakliye" v={s.shipping_fee} />}
          {Number(s.assembly_fee) > 0 && <Row l="Montaj" v={s.assembly_fee} />}
          <div className="flex justify-between border-t pt-2 text-lg font-semibold"><span>Toplam</span><span>{formatTL(s.total)}</span></div>
          {(s.doc_type !== "quote" || s.confirmed_at) && <><Row l="Ödenen" v={effectivePaid} /><div className={`flex justify-between font-medium ${rem > 0 ? "text-destructive" : ""}`}><span>Kalan</span><span>{formatTL(rem)}</span></div></>}
        </div>
        {s.notes && <p className="mt-6 whitespace-pre-wrap border-t pt-4 text-sm">{s.notes}</p>}
        <div className="mt-12 hidden grid-cols-2 gap-8 text-center text-sm print:grid"><div className="border-t pt-2">Satıcı</div><div className="border-t pt-2">Müşteri</div></div>
      </div>

      {!s.archived_at && <><div className="mt-5"><ApprovalControls sale={s} /></div><ProductionWorkflow sale={s} /></>}
      {s.archived_at && <p className="mt-5 text-muted-foreground">Bu belge arşivde; stok ve cari geçmişi korunuyor.</p>}
      {!s.archived_at && s.confirmed_at && s.status !== "completed" && <OrderTracking sale={s} items={items.data ?? []} />}

      {!s.archived_at && (s.doc_type !== "quote" || s.confirmed_at) && (
        <div className="mt-6 space-y-3 rounded-lg border bg-card p-5 print:hidden">
          <h2 className="font-display text-lg font-semibold">Tahsilatlar</h2>
          {pays.data?.map((p) => <div key={p.id} className="flex justify-between text-sm"><span>{formatDateTime(p.created_at)} · {METHOD_LABELS[p.method]}{p.note ? ` · ${p.note}` : ""}</span><span className="flex items-center gap-1">{formatTL(p.amount)}<PaymentEditButton kind="customer" id={p.id} amount={Number(p.amount)} createdAt={p.created_at} /></span></div>)}
          {rem > 0 && s.customer_id && <PaymentForm customerId={s.customer_id} saleId={id} suggested={rem} />}
        </div>
      )}
      {!s.archived_at && (s.doc_type !== "quote" || s.confirmed_at) && s.customer_id && <InstallmentPlan saleId={id} customerId={s.customer_id} remaining={rem} />}
    </div>
  );
}

function Row({ l, v }: { l: string; v: number | string }) { return <div className="flex justify-between"><span className="text-muted-foreground">{l}</span><span>{formatTL(v)}</span></div>; }
