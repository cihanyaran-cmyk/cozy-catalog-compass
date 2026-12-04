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
  cleanEntryDescription,
  hasParty,
  resolveCategory,
  type FinanceEntryValues,
} from "@/lib/finance-entry";

const localDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });

type Original = {
  accountId: string;
  direction: "in" | "out";
  supplierId: string;
  customerId: string;
  saleId: string | null;
  method: string;
};

type PaymentRow = {
  customer_id?: string | null;
  supplier_id?: string | null;
  account_id?: string | null;
  amount?: number | null;
  note?: string | null;
  created_at?: string | null;
  sale_id?: string | null;
  method?: string | null;
};

type MovementRow = {
  id?: string | null;
  account_id?: string | null;
  direction?: string | null;
  supplier_id?: string | null;
  description?: string | null;
};

function emptyValues(
  kind: "customer" | "supplier",
  amount: number,
  createdAt: string,
): FinanceEntryValues {
  return {
    mode: kind === "customer" ? "in" : "out",
    account_id: "",
    direction: kind === "customer" ? "in" : "out",
    category: kind === "customer" ? COLLECTION_CATEGORY : SUPPLIER_PAYMENT_CATEGORY,
    amount: String(amount),
    description: "",
    supplier_id: NO_PARTY,
    customer_id: NO_PARTY,
    source_kind: "account",
    source_id: "",
    target_kind: "account",
    target_id: "",
    party_kind: "customer",
    party_id: "",
    due_date: "",
    document_no: "",
    date: localDate(createdAt),
  };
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
  const [movementId, setMovementId] = useState<string | null>(null);
  const [original, setOriginal] = useState<Original>({
    accountId: "",
    direction: kind === "customer" ? "in" : "out",
    supplierId: "",
    customerId: "",
    saleId: null,
    method: kind === "customer" ? "cash" : "transfer",
  });
  const [form, setForm] = useState<FinanceEntryValues>(() => emptyValues(kind, amount, createdAt));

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

  async function openModal() {
    setForm(emptyValues(kind, amount, createdAt));
    setMovementId(null);
    setOpen(true);
    const table = kind === "customer" ? "payments" : "supplier_payments";
    const [rowRes, moveRes] = await Promise.all([
      supabase.from(table).select("*").eq("id", id).maybeSingle(),
      supabase
        .from("cash_movements")
        .select("id,account_id,direction,supplier_id,description")
        .eq("ref_type", kind === "customer" ? "payment" : "supplier_payment")
        .eq("ref_id", id)
        .is("cancelled_at", null)
        .limit(1),
    ]);
    const row = (rowRes.data ?? null) as PaymentRow | null;
    const movement = ((moveRes.data ?? []) as MovementRow[])[0];
    const customerId = kind === "customer" ? (row?.customer_id ?? "") : "";
    const supplierId = kind === "supplier" ? (row?.supplier_id ?? "") : "";
    const next: FinanceEntryValues = {
      ...emptyValues(kind, amount, createdAt),
      account_id: movement?.account_id ?? row?.account_id ?? "",
      amount: String(row?.amount ?? amount),
      description: cleanEntryDescription(row?.note ?? movement?.description ?? ""),
      date: localDate(row?.created_at ?? createdAt),
      customer_id: customerId || NO_PARTY,
      supplier_id: supplierId || NO_PARTY,
    };
    setMovementId((movement?.id as string) ?? null);
    setOriginal({
      accountId: String(movement?.account_id ?? row?.account_id ?? ""),
      direction: movement?.direction === "out" ? "out" : "in",
      supplierId: String(movement?.supplier_id ?? supplierId ?? ""),
      customerId,
      saleId: (row?.sale_id as string) ?? null,
      method: String(row?.method ?? "transfer"),
    });
    setForm({ ...next, category: resolveCategory(next) });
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

  async function reviseAmountOnly(next: number) {
    const res = await supabase.rpc("revise_payment", {
      _kind: kind,
      _id: id,
      _amount: next,
      _date: form.date,
    });
    if (res.error) throw new Error(res.error.message);
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const next = Number(form.amount);
    if (!(next > 0) || !form.date) {
      toast.error("Tarih ve geçerli tutar girin.");
      return;
    }
    setBusy(true);
    try {
      const note = form.description.trim() || category;
      const accountChanged = Boolean(movementId) && form.account_id !== original.accountId;
      const partyChanged =
        kind === "customer"
          ? hasParty(original.customerId) && form.customer_id !== original.customerId
          : (form.supplier_id || NO_PARTY) !== (original.supplierId || NO_PARTY);

      if (!canWrite || !movementId) {
        await reviseAmountOnly(next);
        toast.success(kind === "customer" ? "Tahsilat güncellendi" : "Ödeme güncellendi");
        setOpen(false);
        await qc.invalidateQueries();
        return;
      }

      if (!accountChanged && !partyChanged) {
        const res = await supabase.rpc("revise_cash_movement", {
          _id: movementId,
          _account: original.accountId,
          _direction: original.direction,
          _amount: next,
          _category: category,
          _description: note,
          ...(original.supplierId ? { _supplier: original.supplierId } : {}),
        });
        if (res.error) throw new Error(res.error.message);
        await setDate(id);
        toast.success(kind === "customer" ? "Tahsilat güncellendi" : "Ödeme güncellendi");
        setOpen(false);
        await qc.invalidateQueries();
        return;
      }

      if (!form.account_id) throw new Error("Kasa / banka hesabı seçin.");
      const cancelled = await supabase.rpc("cancel_payment", { _kind: kind, _id: id });
      if (cancelled.error) throw new Error(cancelled.error.message);
      if (kind === "customer") {
        if (!hasParty(form.customer_id)) throw new Error("Müşteri seçin.");
        const ins = await supabase
          .from("payments")
          .insert({
            customer_id: form.customer_id,
            sale_id: original.saleId,
            account_id: form.account_id,
            amount: next,
            method:
              original.method === "cash" || original.method === "card"
                ? original.method
                : "transfer",
            note: form.description.trim() || null,
          })
          .select("id")
          .single();
        if (ins.error) throw new Error(ins.error.message);
        if (ins.data) await setDate(ins.data.id);
      } else {
        const supplierId = hasParty(form.supplier_id) ? form.supplier_id : original.supplierId;
        if (!supplierId) throw new Error("Tedarikçi seçin.");
        const ins = await supabase
          .from("supplier_payments")
          .insert({
            supplier_id: supplierId,
            account_id: form.account_id,
            amount: next,
            note: form.description.trim() || null,
          })
          .select("id")
          .single();
        if (ins.error) throw new Error(ins.error.message);
        if (ins.data) await setDate(ins.data.id);
      }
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
    setBusy(true);
    const { error } = await supabase.rpc("cancel_payment", { _kind: kind, _id: id });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(kind === "customer" ? "Tahsilat silindi" : "Ödeme silindi");
    setOpen(false);
    await qc.invalidateQueries();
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
        lock={{
          mode: true,
          account: !canWrite || !movementId,
          party: !canWrite || !movementId,
          description: !canWrite || !movementId,
        }}
        busy={busy}
        submitLabel="Güncelle"
        onSubmit={save}
        onDelete={() => void remove()}
        hint={
          canWrite && movementId ? undefined : (
            <p className="text-xs text-muted-foreground">
              Hesap, cari ve açıklama düzenlemesi için bağlı kasa kaydı ve muhasebe yetkisi gerekir.
            </p>
          )
        }
      />
    </>
  );
}
