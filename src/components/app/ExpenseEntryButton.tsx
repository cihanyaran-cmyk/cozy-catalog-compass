import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { FinanceEntryDialog } from "@/components/app/FinanceEntryDialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { expenseCategoryNames } from "@/lib/cash-workspace";
import { expensePostMessage, expensePostPlan, runExpensePost } from "@/lib/expense-post";
import {
  FALLBACK_CATEGORY,
  NO_PARTY,
  expenseEntryError,
  partyKind,
  type FinanceEntryValues,
} from "@/lib/finance-entry";
import { todayISO } from "@/lib/finance";

/** Gider raporundan açılan pencere: yalnızca gider (Masraf) modu kullanılır. */
const emptyExpenseEntry = (): FinanceEntryValues => ({
  mode: "expense",
  account_id: "",
  direction: "out",
  category: FALLBACK_CATEGORY,
  customer_id: NO_PARTY,
  supplier_id: NO_PARTY,
  out_party_kind: "none",
  source_kind: "account",
  source_id: "",
  target_kind: "account",
  target_id: "",
  party_kind: "customer",
  party_id: "",
  expense_settlement: "account",
  due_date: "",
  document_no: "",
  amount: "",
  description: "",
  date: todayISO(),
});

/**
 * Gider raporunun araç çubuğundaki “+ Yeni Gider Ekle” düğmesi.
 *
 * Kasa & Finans ekranındaki `saveExpense` ile aynı kayıt yolunu kullanır
 * (`expensePostPlan` + `runExpensePost`): carisiz gider yalnızca kasa / banka
 * çıkışı yazar, cari seçilen gider ise cari ekstresine tahakkuk + ödeme olarak
 * işlenir ve gider raporunda bir kez sayılır (mahsuplaşma başlıkları gider
 * sayılmaz). Kayıt sonrası tüm finans sorguları tazelenir; toplam kartları,
 * kategori dağılımı ve fiş listesi hemen güncellenir.
 */
export function ExpenseEntryButton() {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const canWrite = hasRole("accounting");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FinanceEntryValues>(emptyExpenseEntry);

  const accounts = useQuery({
    queryKey: ["cash_accounts"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cash_accounts")
        .select("id,name,kind,active,balance")
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const customers = useQuery({
    queryKey: ["finance-customers"],
    enabled: open,
    queryFn: async () =>
      (await supabase.from("customers").select("id,full_name,balance,active").order("full_name"))
        .data ?? [],
  });

  const suppliers = useQuery({
    queryKey: ["finance-suppliers"],
    enabled: open,
    queryFn: async () =>
      (await supabase.from("suppliers").select("id,name,active").order("name")).data ?? [],
  });

  const categories = useQuery({
    queryKey: ["expense-categories"],
    enabled: open,
    queryFn: async () =>
      (await supabase.from("expense_categories").select("name").order("name")).data ?? [],
  });

  if (!canWrite) return null;

  const catNames = expenseCategoryNames((categories.data ?? []).map((row) => row.name));

  function start() {
    setForm(emptyExpenseEntry());
    setOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(form.amount);
    const problem = expenseEntryError(form, amount, accounts.data ?? []);
    if (problem) {
      toast.error(problem);
      return;
    }
    const kind = partyKind(form);
    const account = (accounts.data ?? []).find((row) => row.id === form.account_id);
    const steps = expensePostPlan(form, {
      accountName: account?.name ?? "",
      customerName:
        kind === "customer"
          ? ((customers.data ?? []).find((c) => c.id === form.customer_id)?.full_name ?? "")
          : "",
      supplierName:
        kind === "supplier"
          ? ((suppliers.data ?? []).find((s) => s.id === form.supplier_id)?.name ?? "")
          : "",
    });
    setBusy(true);
    try {
      const warnings = await runExpensePost(steps, {
        amount,
        accountId: form.account_id,
        partyId: kind === "customer" ? form.customer_id : form.supplier_id,
        date: form.date,
        accountKind: account?.kind ?? null,
      });
      for (const warning of warnings) toast.error(warning);
      toast.success(expensePostMessage(steps, account?.kind));
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gider kaydedilemedi.");
    } finally {
      setBusy(false);
      // Kısmi kayıtta da toplamlar ve fiş listesi gerçek durumu göstermeli.
      await qc.invalidateQueries();
    }
  }

  return (
    <>
      <Button className="bg-black text-white hover:bg-neutral-800" onClick={start}>
        <Plus className="h-4 w-4" />
        Yeni Gider Ekle
      </Button>
      <FinanceEntryDialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
        title="Yeni Gider Ekle"
        description="Gider tutarı seçilen kasa / banka hesabından düşülür. Cari seçildiyse aynı gider cari ekstresine tahakkuk (ve ödeme) olarak işlenir; gider raporunda bir kez sayılır."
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
        categories={catNames}
        modes={["expense"]}
        lock={{ mode: true }}
        busy={busy}
        submitLabel="Gideri Kaydet"
        onSubmit={save}
      />
    </>
  );
}
