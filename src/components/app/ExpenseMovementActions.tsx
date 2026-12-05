import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { FinanceEntryDialog } from "@/components/app/FinanceEntryDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { validCashAmount } from "@/lib/cash-workspace";
import {
  expenseCancelArgs,
  expenseEditCategories,
  expenseEditLocked,
  expenseEditValues,
  expenseReviseArgs,
  isDeferredExpenseRow,
  type EditableExpenseMovement,
} from "@/lib/expense-edit";
import { expenseDate } from "@/lib/expense-report";
import { NO_PARTY, type FinanceEntryValues } from "@/lib/finance-entry";
import { formatTL } from "@/lib/format";
import { PAYROLL_CASH_LOCK_NOTE } from "@/lib/payroll";

/** Düzenleme / silme için okunan kasa hareketi sütunları (yalnızca gerekenler). */
const MOVEMENT_COLUMNS =
  "id,account_id,direction,category,amount,description,created_at,cancelled_at,ref_type,supplier_id,due_date,document_no" as const;

const EMPTY_VALUES: FinanceEntryValues = {
  mode: "out",
  account_id: "",
  direction: "out",
  category: "",
  customer_id: NO_PARTY,
  supplier_id: NO_PARTY,
  out_party_kind: "none",
  source_kind: "account",
  source_id: "",
  target_kind: "account",
  target_id: "",
  party_kind: "customer",
  party_id: "",
  due_date: "",
  document_no: "",
  amount: "",
  description: "",
  date: "",
};

/**
 * Gider fişi satırındaki "Düzenle" / "Sil" düğmeleri.
 *
 * Kasa & Finans ekranındaki (CashWorkspace) gider düzenleme ve silme akışının
 * aynısını kullanır: aynı `FinanceEntryDialog`, aynı role-checked
 * `revise_cash_movement` + `set_cash_movement_date` işlemleri ve aynı bordro
 * kilidi (personel / ortak satırları "Personel ekranından düzenlenir").
 * Kayıt sonrası `expense-report` sorgusu tazelenir; üstteki toplam kartları,
 * kategori dağılımı ve fiş listesi hemen güncellenir.
 */
export function ExpenseMovementActions({
  movementId,
  refType,
}: {
  movementId: string;
  refType?: string | null | undefined;
}) {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const [editor, setEditor] = useState<{
    movement: EditableExpenseMovement;
    values: FinanceEntryValues;
  } | null>(null);
  const [deleting, setDeleting] = useState<EditableExpenseMovement | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = expenseEditLocked(refType);

  const accounts = useQuery({
    queryKey: ["cash_accounts"],
    enabled: Boolean(editor),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cash_accounts")
        .select("id,name,kind,active,balance")
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const customCategories = useQuery({
    queryKey: ["expense-categories"],
    enabled: Boolean(editor),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expense_categories")
        .select("name")
        .order("name");
      if (error) throw error;
      return (data ?? []).map((row) => row.name);
    },
  });

  if (!hasRole("accounting")) return null;

  /**
   * Ödeme yapılmadan cariye işlenen giderin kasa / banka hareketi yoktur:
   * düzenleme ve iptal cari ekranından yapılır (bkz. `isDeferredExpenseRow`).
   */
  if (isDeferredExpenseRow(refType)) return null;

  /** Rapor listesi, toplam kartları ve kategori dağılımı aynı sorgudan beslenir. */
  async function refreshReport() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["expense-report"] }),
      qc.invalidateQueries({ queryKey: ["cash_movements"] }),
      qc.invalidateQueries({ queryKey: ["cash_accounts"] }),
    ]);
  }

  async function fetchMovement(): Promise<EditableExpenseMovement> {
    const { data, error } = await supabase
      .from("cash_movements")
      .select(MOVEMENT_COLUMNS)
      .eq("id", movementId)
      .is("cancelled_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Gider fişi bulunamadı veya daha önce silinmiş.");
    if (expenseEditLocked(data.ref_type)) throw new Error(PAYROLL_CASH_LOCK_NOTE);
    return {
      id: data.id,
      account_id: data.account_id,
      direction: data.direction,
      category: data.category,
      amount: data.amount,
      description: data.description,
      created_at: data.created_at,
      cancelled_at: data.cancelled_at,
      ref_type: data.ref_type,
      supplier_id: data.supplier_id,
      due_date: data.due_date,
      document_no: data.document_no,
    };
  }

  async function openEditor() {
    if (locked) {
      toast.error(PAYROLL_CASH_LOCK_NOTE);
      return;
    }
    setBusy(true);
    try {
      const movement = await fetchMovement();
      setEditor({ movement, values: expenseEditValues(movement) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gider fişi açılamadı.");
    } finally {
      setBusy(false);
    }
  }

  async function openDelete() {
    if (locked) {
      toast.error(PAYROLL_CASH_LOCK_NOTE);
      return;
    }
    setBusy(true);
    try {
      setDeleting(await fetchMovement());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gider fişi açılamadı.");
    } finally {
      setBusy(false);
    }
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor) return;
    const { movement, values } = editor;
    const amount = Number(values.amount);
    if (!validCashAmount(amount)) {
      toast.error("Tutar sıfırdan büyük ve en fazla 2 ondalıklı olmalı.");
      return;
    }
    if (!values.account_id) {
      toast.error("Kasa / banka hesabı seçin.");
      return;
    }
    if (!values.date) {
      toast.error("Tarih girin.");
      return;
    }
    setBusy(true);
    try {
      if (expenseEditLocked(movement.ref_type)) throw new Error(PAYROLL_CASH_LOCK_NOTE);
      const revised = await supabase.rpc(
        "revise_cash_movement",
        expenseReviseArgs(movement, values),
      );
      if (revised.error) throw new Error(revised.error.message);
      if (values.date !== expenseDate(movement.created_at)) {
        const dated = await supabase.rpc("set_cash_movement_date", {
          _id: movement.id,
          _date: values.date,
        });
        if (dated.error)
          toast.error("Kayıt güncellendi ama tarih değiştirilemedi: " + dated.error.message);
      }
      toast.success("Gider fişi güncellendi");
      setEditor(null);
      await refreshReport();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gider fişi güncellenemedi.");
      await refreshReport();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      if (expenseEditLocked(deleting.ref_type)) throw new Error(PAYROLL_CASH_LOCK_NOTE);
      const cancelled = await supabase.rpc("revise_cash_movement", expenseCancelArgs(deleting));
      if (cancelled.error) throw new Error(cancelled.error.message);
      toast.success("Gider fişi silindi");
      setDeleting(null);
      await refreshReport();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gider fişi silinemedi.");
      await refreshReport();
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex shrink-0 items-center gap-1 print:hidden">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Düzenle"
        title={locked ? PAYROLL_CASH_LOCK_NOTE : "Gider fişini düzenle"}
        disabled={busy || locked}
        onClick={() => void openEditor()}
      >
        <Pencil />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Sil"
        title={locked ? PAYROLL_CASH_LOCK_NOTE : "Gider fişini sil"}
        disabled={busy || locked}
        onClick={() => void openDelete()}
      >
        <Trash2 />
      </Button>
      <FinanceEntryDialog
        open={Boolean(editor)}
        onOpenChange={(open) => {
          if (!open && !busy) setEditor(null);
        }}
        title="Gider Fişini Düzenle"
        description="Kasa / banka bakiyesi otomatik düzeltilir; her düzeltme denetim kaydına yazılır. Personel ve ortak satırları bordro ekranından düzeltilir."
        value={editor?.values ?? EMPTY_VALUES}
        onChange={(values) => setEditor((current) => (current ? { ...current, values } : current))}
        accounts={accounts.data ?? []}
        customers={[]}
        suppliers={[]}
        categories={expenseEditCategories(customCategories.data ?? [], editor?.movement.category)}
        modes={[editor?.values.mode ?? "out"]}
        lock={{ mode: true, party: true }}
        busy={busy}
        submitLabel="Güncelle"
        onSubmit={save}
      />
      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gider fişi silinsin mi?</DialogTitle>
            <DialogDescription>
              {deleting ? formatTL(deleting.amount) : ""} tutarındaki gider fişi arşivlenecek, hesap
              bakiyesindeki etkisi geri alınacak ve kayıt denetim günlüğünde kalacak.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setDeleting(null)}>
              Vazgeç
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
              <Trash2 />
              {busy ? "Siliniyor…" : "Sil"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </span>
  );
}
