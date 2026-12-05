import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { FinanceEntryDialog } from "@/components/app/FinanceEntryDialog";
import { Button } from "@/components/ui/button";
import {
  COLLECTION_CATEGORY,
  NO_PARTY,
  SUPPLIER_PAYMENT_CATEGORY,
  hasParty,
  paymentAutoDescription,
  type FinanceEntryValues,
} from "@/lib/finance-entry";
import {
  isLegacyPaymentCashRow,
  legacyCashCancelArgs,
  paymentDateChanged,
  paymentEditBlocker,
  paymentEditDecision,
  paymentEditOrigin,
  paymentEditValues,
  paymentPartyMissing,
  paymentRepostMethod,
  type EditablePayment,
  type PaymentCashRow,
  type PaymentEditOrigin,
  type PaymentEditSources,
} from "@/lib/payment-edit";

/** Kasa hareketinden okunacak düzeltme alanları (tutar / başlık / açıklama dahil). */
const MOVEMENT_FIELDS =
  "id,account_id,direction,category,amount,description,created_at,cancelled_at,ref_type,supplier_id,due_date,document_no";

/**
 * Eski “Finansal İşlem Ekle” akışının cari kaydına bağlamadan yazdığı kasa
 * satırını bulur: aynı tutar, aynı zaman damgası, `ref_type` boş ve yön giriş.
 * Hesap alanı bu satırdan dolar; düzeltmede satır iptal edilir.
 */
async function findLegacyCashRow(payment: EditablePayment | null) {
  const paid = Number(payment?.amount ?? 0);
  const createdAt = String(payment?.created_at ?? "").trim();
  if (!(paid > 0) || !createdAt) return null;
  const res = await supabase
    .from("cash_movements")
    .select(MOVEMENT_FIELDS)
    .is("ref_type", null)
    .eq("direction", "in")
    .eq("amount", paid)
    .eq("created_at", createdAt)
    .is("cancelled_at", null)
    .limit(5);
  const rows = (res.data ?? []) as unknown as PaymentCashRow[];
  return rows.find((row) => isLegacyPaymentCashRow(row, payment)) ?? null;
}

export function PaymentEditButton({
  kind,
  id,
  amount,
  createdAt,
}: {
  kind: "customer" | "supplier";
  id: string;
  amount: number;
  createdAt: string;
}) {
  const qc = useQueryClient();
  const canWrite = useAuth().hasRole("accounting");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState<PaymentEditOrigin>(() =>
    paymentEditOrigin({ kind, amount, createdAt }),
  );
  const [form, setForm] = useState<FinanceEntryValues>(() =>
    paymentEditValues({ kind, amount, createdAt }),
  );

  const accounts = useQuery({
    queryKey: ["cash_accounts"],
    enabled: open,
    queryFn: async () =>
      (await supabase.from("cash_accounts").select("*").order("name")).data ?? [],
  });
  const customers = useQuery({
    queryKey: ["finance-customers"],
    enabled: open,
    queryFn: async () =>
      (await supabase.from("customers").select("id,full_name,active").order("full_name")).data ??
      [],
  });
  const suppliers = useQuery({
    queryKey: ["finance-suppliers"],
    enabled: open,
    queryFn: async () =>
      (await supabase.from("suppliers").select("id,name,active").order("name")).data ?? [],
  });

  const category = kind === "customer" ? COLLECTION_CATEGORY : SUPPLIER_PAYMENT_CATEGORY;

  /** Seçili carinin adı: boş açıklamada standart metin (`Müşteri tahsilatı — X`) yazılır. */
  function partyLabel() {
    if (kind === "customer") {
      return (customers.data ?? []).find((c) => c.id === form.customer_id)?.full_name ?? "";
    }
    return (suppliers.data ?? []).find((s) => s.id === form.supplier_id)?.name ?? "";
  }

  async function openModal() {
    const base: PaymentEditSources = { kind, amount, createdAt };
    setForm(paymentEditValues(base));
    setOrigin(paymentEditOrigin(base));
    setOpen(true);
    const table = kind === "customer" ? "payments" : "supplier_payments";
    const [rowRes, moveRes] = await Promise.all([
      supabase.from(table).select("*").eq("id", id).maybeSingle(),
      supabase
        .from("cash_movements")
        .select(MOVEMENT_FIELDS)
        .eq("ref_type", kind === "customer" ? "payment" : "supplier_payment")
        .eq("ref_id", id)
        .is("cancelled_at", null)
        .limit(1),
    ]);
    const payment = (rowRes.data ?? null) as EditablePayment | null;
    const movement = ((moveRes.data ?? []) as unknown as PaymentCashRow[])[0] ?? null;
    // Eski akış cari kaydına hesap yazmıyordu: hesabı (ve gerekirse tutarı) aynı
    // anda yazılmış bağlantısız kasa satırından okuyoruz (yalnızca tahsilatta).
    const legacyCash = kind === "customer" && !movement ? await findLegacyCashRow(payment) : null;
    const sources: PaymentEditSources = { kind, amount, createdAt, payment, movement, legacyCash };
    setOrigin(paymentEditOrigin(sources));
    setForm(paymentEditValues(sources));
  }

  async function setDate(entryId: string) {
    if (!form.date) return;
    const entryKind = kind === "customer" ? "payment" : "supplier_payment";
    const res = await supabase.rpc("set_payment_entry_date", {
      _kind: entryKind,
      _id: entryId,
      _date: form.date,
    });
    if (res.error) toast.error("Kayıt yapıldı ama tarih değiştirilemedi: " + res.error.message);
  }

  /**
   * Var olan kaydın tutarını ve gününü tek işlemde yazar (`revise_payment`):
   * cari hareketi ve bağlı kasa satırı da aynı güne taşınır. Tarih için
   * `set_payment_entry_date` kullanılmaz; o fonksiyon yalnızca kaydı kendi
   * oluşturan kullanıcıya izin verir.
   */
  async function reviseAmountAndDate(next: number) {
    const res = await supabase.rpc("revise_payment", {
      _kind: kind,
      _id: id,
      _amount: next,
      _date: form.date,
    });
    if (res.error) throw new Error(res.error.message);
  }

  /**
   * Hesap / cari değişiyor ya da kayıt kasa hareketine bağlı değil: eski kayıt
   * `cancel_payment` ile iptal edilir (cari hareketi, varsa bağlı kasa satırı ve
   * hesap bakiyesi geri alınır), yenisi `payments` / `supplier_payments`
   * insert'i ile yazılır; hesap bakiyesini trigger işler.
   */
  async function repost(next: number, note: string) {
    if (kind === "customer") {
      const missing = paymentPartyMissing(kind, form);
      if (missing) throw new Error(missing);
    }
    if (!form.account_id) throw new Error("Kasa / banka hesabı seçin.");
    // Bağlantısız eski kasa satırı iptal edilmezse aynı tahsilat bakiyede iki kez kalır.
    if (origin.legacyCash) {
      const legacy = await supabase.rpc(
        "revise_cash_movement",
        legacyCashCancelArgs(origin.legacyCash),
      );
      if (legacy.error) throw new Error(legacy.error.message);
    }
    const cancelled = await supabase.rpc("cancel_payment", { _kind: kind, _id: id });
    if (cancelled.error) throw new Error(cancelled.error.message);
    const accountKind = (accounts.data ?? []).find((a) => a.id === form.account_id)?.kind ?? "";
    if (kind === "customer") {
      const ins = await supabase
        .from("payments")
        .insert({
          customer_id: form.customer_id,
          sale_id: origin.saleId,
          account_id: form.account_id,
          amount: next,
          method: paymentRepostMethod(accountKind, origin.method),
          note,
        })
        .select("id")
        .single();
      if (ins.error) throw new Error(ins.error.message);
      if (ins.data) await setDate(ins.data.id);
      return;
    }
    const supplierId = hasParty(form.supplier_id) ? form.supplier_id : origin.supplierId;
    if (!supplierId) throw new Error("Tedarikçi seçin.");
    const ins = await supabase
      .from("supplier_payments")
      .insert({
        supplier_id: supplierId,
        account_id: form.account_id,
        amount: next,
        note,
      })
      .select("id")
      .single();
    if (ins.error) throw new Error(ins.error.message);
    if (ins.data) await setDate(ins.data.id);
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next = Number(form.amount);
    if (!(next > 0) || !form.date) {
      toast.error("Tarih ve geçerli tutar girin.");
      return;
    }
    const blocker = paymentEditBlocker({
      canWrite,
      hasLegacyCash: Boolean(origin.legacyCash),
    });
    if (blocker) {
      toast.error(blocker);
      return;
    }
    setBusy(true);
    try {
      const note =
        form.description.trim() || paymentAutoDescription(category, partyLabel()) || category;
      const accountChanged = Boolean(origin.accountId) && form.account_id !== origin.accountId;
      const partyChanged =
        kind === "customer"
          ? hasParty(origin.customerId) && form.customer_id !== origin.customerId
          : (form.supplier_id || NO_PARTY) !== (origin.supplierId || NO_PARTY);
      const decision = paymentEditDecision({
        canWrite,
        movementId: origin.movementId,
        accountChanged,
        partyChanged,
      });

      if (decision === "amount") {
        await reviseAmountAndDate(next);
        toast.success(kind === "customer" ? "Tahsilat güncellendi" : "Ödeme güncellendi");
        setOpen(false);
        await qc.invalidateQueries();
        return;
      }

      if (decision === "revise" && origin.movementId && origin.accountId) {
        const res = await supabase.rpc("revise_cash_movement", {
          _id: origin.movementId,
          _account: origin.accountId,
          _direction: origin.direction,
          _amount: next,
          _category: category,
          _description: note,
          ...(origin.supplierId ? { _supplier: origin.supplierId } : {}),
        });
        if (res.error) throw new Error(res.error.message);
        // Gün değiştiyse tarihi tutarla birlikte taşı (`revise_payment`).
        if (paymentDateChanged(origin.date, form.date)) await reviseAmountAndDate(next);
        toast.success(kind === "customer" ? "Tahsilat güncellendi" : "Ödeme güncellendi");
        setOpen(false);
        await qc.invalidateQueries();
        return;
      }

      await repost(next, note);
      toast.success("Kayıt güncellendi; eski kayıt iptal edilip yenisi işlendi");
      setOpen(false);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Kayıt güncellenemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const message = kind === "customer" ? "Bu tahsilat silinsin mi?" : "Bu ödeme silinsin mi?";
    if (!window.confirm(message)) return;
    const blocker = paymentEditBlocker({
      canWrite,
      hasLegacyCash: Boolean(origin.legacyCash),
    });
    if (blocker) {
      toast.error(blocker);
      return;
    }
    setBusy(true);
    try {
      // Bağlantısız eski kasa satırı aynı işlemde iptal edilmezse silinen
      // tahsilatın parası kasa bakiyesinde kalır.
      if (origin.legacyCash) {
        const legacy = await supabase.rpc(
          "revise_cash_movement",
          legacyCashCancelArgs(origin.legacyCash),
        );
        if (legacy.error) throw new Error(legacy.error.message);
      }
      const { error } = await supabase.rpc("cancel_payment", { _kind: kind, _id: id });
      if (error) throw new Error(error.message);
      toast.success(kind === "customer" ? "Tahsilat silindi" : "Ödeme silindi");
      setOpen(false);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Kayıt silinemedi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="print:hidden"
        aria-label="Düzenle / sil"
        title="Düzenle / sil"
        onClick={() => void openModal()}
      >
        <Pencil />
      </Button>
      <FinanceEntryDialog
        open={open}
        onOpenChange={setOpen}
        title={kind === "customer" ? "Tahsilatı Düzenle" : "Tedarikçi Ödemesini Düzenle"}
        description="Kasa, banka ve cari bakiyeler otomatik düzeltilir."
        value={form}
        onChange={setForm}
        accounts={accounts.data ?? []}
        customers={(customers.data ?? []).map((c) => ({
          id: c.id,
          name: c.full_name,
          active: c.active,
        }))}
        suppliers={(suppliers.data ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          active: s.active,
        }))}
        categories={[COLLECTION_CATEGORY, SUPPLIER_PAYMENT_CATEGORY]}
        modes={[kind === "customer" ? "in" : "out"]}
        lock={{ mode: true, account: !canWrite, party: !canWrite, description: !canWrite }}
        busy={busy}
        submitLabel="Güncelle"
        onSubmit={save}
        onDelete={() => void remove()}
        hint={
          canWrite ? (
            <p className="text-xs text-muted-foreground">
              Hesap, cari ya da açıklama değişirse eski kayıt iptal edilip yenisi işlenir; kasa ve
              cari bakiyesi otomatik düzeltilir.
              {origin.legacyCash
                ? " Bu tahsilat eski akışla kaydedilmiş: bağlantısız kasa satırı da aynı işlemde iptal edilip yeniden yazılır."
                : ""}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Hesap, cari ve açıklama düzenlemesi için muhasebe yetkisi gerekir.
            </p>
          )
        }
      />
    </>
  );
}
