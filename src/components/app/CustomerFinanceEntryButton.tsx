import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { FinanceEntryDialog } from "@/components/app/FinanceEntryDialog";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { expenseCategoryNames, validCashAmount } from "@/lib/cash-workspace";
import { expensePostMessage, expensePostPlan, runExpensePost } from "@/lib/expense-post";
import {
  COLLECTION_CATEGORY,
  CUSTOMER_REFUND_CATEGORY,
  NO_PARTY,
  expenseEntryError,
  paymentAutoDescription,
  resolveCategory,
  type FinanceEntryValues,
} from "@/lib/finance-entry";
import { todayISO } from "@/lib/finance";

/**
 * Cari ekstresinden açılan “Finansal İşlem Ekle” penceresinin ilk değerleri.
 *
 * Varsayılan işlem **Giriş / Tahsilat** ve başlık **Tahsilat**'tır; cari
 * (`customer_id`) kilitli olduğu için kayıt her zaman bu müşteriye bağlı kalır.
 * Açıklama standart metinle açılır (`Müşteri tahsilatı — Ali Veli`); kullanıcı
 * yazarsa kendi metni kaydedilir. Gider (Masraf) moduna geçildiğinde de cari
 * korunur: tutar hem cari ekstresine tahakkuk hem kasa / banka çıkışı olarak
 * işlenir (bkz. `expensePostPlan`).
 */
const emptyEntry = (customerId: string, customerName: string): FinanceEntryValues => {
  const base: FinanceEntryValues = {
    mode: "in",
    account_id: "",
    direction: "in",
    category: COLLECTION_CATEGORY,
    customer_id: customerId,
    supplier_id: NO_PARTY,
    out_party_kind: "customer",
    source_kind: "account",
    source_id: "",
    target_kind: "customer",
    target_id: customerId,
    party_kind: "customer",
    party_id: customerId,
    expense_settlement: "account",
    due_date: "",
    document_no: "",
    amount: "",
    description: "",
    date: todayISO(),
  };
  const category = resolveCategory(base);
  return { ...base, category, description: paymentAutoDescription(category, customerName) };
};

/**
 * Müşteri cari ekstresinin araç çubuğundaki “Hareket ekle” düğmesi.
 *
 * Eski pencere kasa satırını cari kaydına bağlamadan yazıyor ve hesap seçimini
 * cariye işlemiyordu; bu yüzden tahsilat kasa bakiyesine yansımıyor, sonradan
 * düzeltilemiyordu. Yeni akış tek role-checked kayıt yolu kullanır:
 *
 * - Giriş / Tahsilat ⇒ `payments` (account_id dolu) insert'i; `payment_to_cash`
 *   trigger'ı kasa satırını “Tahsilat” başlığıyla aynı hesaba yazar.
 * - Gider (Masraf) ⇒ `expensePostPlan` + `runExpensePost` (tahakkuk + ödeme).
 * - Çıkış ⇒ `post_finance_transfer` ile müşteri iadesi (yalnızca muhasebe).
 *
 * Satış yetkisi olan kullanıcı yalnızca tahsilat girebilir; hesap ve cari
 * bakiyesini birlikte değiştiren diğer yollar muhasebe yetkisi ister.
 */
export function CustomerFinanceEntryButton({
  customerId,
  customerName,
}: {
  customerId: string;
  customerName: string;
}) {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const canWrite = hasRole("accounting");
  const canCollect = canWrite || hasRole("sales");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FinanceEntryValues>(() => emptyEntry(customerId, customerName));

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
      (await supabase.from("customers").select("id,full_name,active").order("full_name")).data ??
      [],
  });

  const categories = useQuery({
    queryKey: ["expense-categories"],
    enabled: open,
    queryFn: async () =>
      (await supabase.from("expense_categories").select("name").order("name")).data ?? [],
  });

  if (!canCollect) return null;

  const catNames = expenseCategoryNames((categories.data ?? []).map((row) => row.name));
  const account = (accounts.data ?? []).find((row) => row.id === form.account_id);
  /** Kilitli cari her durumda listede görünür (pasif olsa bile). */
  const partyOptions = (() => {
    const rows = (customers.data ?? []).map((c) => ({
      id: c.id,
      name: c.full_name,
      active: c.active,
    }));
    return rows.some((row) => row.id === customerId)
      ? rows
      : [{ id: customerId, name: customerName, active: true }, ...rows];
  })();

  function start() {
    setForm(emptyEntry(customerId, customerName));
    setOpen(true);
  }

  /** Giriş / Tahsilat: kasa satırını `payment_to_cash` trigger'ı yazar. */
  async function saveCollection(amount: number) {
    if (!form.account_id) throw new Error("Tahsilatın yazılacağı kasa / banka hesabını seçin.");
    const { data, error } = await supabase
      .from("payments")
      .insert({
        customer_id: customerId,
        sale_id: null,
        account_id: form.account_id,
        amount,
        method: account?.kind === "cash" ? "cash" : "transfer",
        note: form.description.trim() || paymentAutoDescription(COLLECTION_CATEGORY, customerName),
      })
      .select("id")
      .single();
    if (error) throw new Error("Tahsilat kaydedilemedi: " + error.message);
    if (data && form.date && form.date !== todayISO()) {
      const dated = await supabase.rpc("set_payment_entry_date", {
        _kind: "payment",
        _id: data.id,
        _date: form.date,
      });
      if (dated.error) {
        toast.error("Tahsilat kaydedildi ama tarih değiştirilemedi: " + dated.error.message);
      }
    }
    toast.success("Tahsilat kaydedildi; kasa ve cari bakiyesi güncellendi");
  }

  /** Çıkış: kasadan / bankadan müşteriye iade (tek işlemde cari + kasa). */
  async function saveRefund(amount: number) {
    if (!form.account_id) throw new Error("İadenin çıkacağı kasa / banka hesabını seçin.");
    const posted = await supabase.rpc("post_finance_transfer", {
      _source_kind: "cash",
      _source_id: form.account_id,
      _target_kind: "customer",
      _target_id: customerId,
      _amount: amount,
      _description: form.description.trim() || CUSTOMER_REFUND_CATEGORY,
    });
    if (posted.error) throw new Error("İade kaydedilemedi: " + posted.error.message);
    if (posted.data && form.date) {
      const dated = await supabase.rpc("set_transfer_date", {
        _id: posted.data as string,
        _date: form.date,
      });
      if (dated.error) {
        toast.error("İade kaydedildi ama tarih değiştirilemedi: " + dated.error.message);
      }
    }
    toast.success("Müşteri iadesi kaydedildi; kasa ve cari bakiyesi güncellendi");
  }

  /** Gider (Masraf): tutar cari ekstresine tahakkuk + kasa / banka ödemesi. */
  async function saveExpense(amount: number) {
    const problem = expenseEntryError(form, amount, accounts.data ?? []);
    if (problem) throw new Error(problem);
    const steps = expensePostPlan(form, {
      accountName: account?.name ?? "",
      customerName,
      supplierName: "",
    });
    const warnings = await runExpensePost(steps, {
      amount,
      accountId: form.account_id,
      partyId: customerId,
      date: form.date,
      accountKind: account?.kind ?? null,
    });
    for (const warning of warnings) toast.error(warning);
    toast.success(expensePostMessage(steps, account?.kind));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!validCashAmount(amount)) {
      toast.error("Tutar sıfırdan büyük ve en fazla 2 ondalıklı olmalı.");
      return;
    }
    if (!form.date) {
      toast.error("Tarih girin.");
      return;
    }
    setBusy(true);
    try {
      if (form.mode === "expense") await saveExpense(amount);
      else if (form.mode === "out") await saveRefund(amount);
      else await saveCollection(amount);
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Kayıt yapılamadı.");
    } finally {
      setBusy(false);
      // Kısmi kayıtta da cari ekstre ve kasa toplamları gerçek durumu göstermeli.
      await qc.invalidateQueries();
    }
  }

  return (
    <>
      <Button size="sm" onClick={start}>
        <Plus />
        Hareket ekle
      </Button>
      <FinanceEntryDialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) setOpen(next);
        }}
        title="Finansal İşlem Ekle"
        description="Tahsilat seçilen kasa / banka hesabına ve bu cariye işlenir; kasa, banka ve cari bakiyeleri otomatik güncellenir."
        value={form}
        onChange={setForm}
        accounts={accounts.data ?? []}
        customers={partyOptions}
        suppliers={[]}
        categories={catNames}
        modes={canWrite ? ["in", "out", "expense"] : ["in"]}
        lock={{ party: true }}
        hideSupplierPicker
        busy={busy}
        submitLabel={form.mode === "expense" ? "Gideri Kaydet" : "Kaydet"}
        onSubmit={save}
      />
    </>
  );
}
