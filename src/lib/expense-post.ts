import { supabase } from "@/integrations/supabase/client";
import {
  FALLBACK_CATEGORY,
  expenseAutoDescription,
  expenseNote,
  expenseSettlement,
  hasParty,
  partyKind,
  resolveCategory,
  type FinanceEntryValues,
} from "./finance-entry";

/**
 * Cari kayıtlarının metin kısıtı: `finance_transfers.description` ve
 * `supplier_balance_adjustments.description` 3–500 karakter kabul eder.
 * Kısa / uzun açıklama yüzünden kayıt tümden düşmesin diye metin burada
 * normalize edilir (kısa metin otomatik açıklamayla tamamlanır, uzun metin kesilir).
 */
const PARTY_TEXT_MIN = 3;
const PARTY_TEXT_MAX = 500;

/** Kasa / banka ve cari kayıtlarında kullanılacak açıklamayı kısıtlara uydurur. */
function partyText(text: string, fallback: string): string {
  const value = String(text ?? "").trim();
  const backup = String(fallback ?? "").trim() || FALLBACK_CATEGORY;
  const base = value.length >= PARTY_TEXT_MIN ? value : backup;
  return (base.length >= PARTY_TEXT_MIN ? base : FALLBACK_CATEGORY).slice(0, PARTY_TEXT_MAX);
}

/**
 * Gider (Masraf) kaydının yazılacağı adımlar.
 *
 * Kural: aynı gider gider raporunda TAM OLARAK BİR KEZ sayılır.
 * - Carisiz gider ⇒ tek `cash_movements` çıkışı (başlık = gider başlığı).
 * - Carili gider ⇒ tahakkuk kaydı (`Masraf (Başlık): açıklama`):
 *   tedarikçide `supplier_balance_adjustments` artırımı, müşteride hesapsız
 *   `payments` satırı. Ödeme yapıldıysa yalnızca mahsuplaşma kaydı eklenir
 *   (tedarikçide `supplier_payments`, müşteride `post_finance_transfer`).
 *
 * Mahsuplaşma kayıtları kasa / banka çıkışını tetikler; başlıkları
 * `Tedarikçi ödemesi` / `Virman` olduğu için gider raporu onları gider saymaz.
 * Böylece tutar tek kaynaktan (tahakkuk) toplanır; kasa ve cari birlikte güncellenir.
 */
export type ExpensePostStep =
  | { step: "cash"; category: string; description: string }
  | { step: "supplier_accrual"; note: string }
  | { step: "supplier_payment"; description: string }
  | { step: "customer_accrual"; note: string }
  | { step: "customer_settlement"; description: string };

/** Gider açıklaması boşsa otomatik metne giren cari / hesap adları. */
export type ExpensePostNames = {
  accountName?: string | null;
  customerName?: string | null;
  supplierName?: string | null;
};

/** Giderin yazılacağı kayıt bilgileri; `partyId` cari kimliğidir (tedarikçi / müşteri). */
export type ExpensePostTarget = {
  amount: number;
  accountId: string;
  partyId: string;
  /** Kayıt günü (YYYY-AA-GG); boşsa sunucu zamanı kullanılır. */
  date?: string;
  /** Seçilen kasa / banka hesabının türü; yalnızca ödeme yöntemi etiketi için. */
  accountKind?: string | null;
};

/**
 * Giderin adım listesini kurar (saf fonksiyon; veritabanına gitmez).
 *
 * Sıra bağlayıcıdır: önce tahakkuk, sonra mahsuplaşma yazılır. Kasa çıkışı
 * yazılamazsa cari borcu eksik kalmaz ve kullanıcıya hangi adımın kaldığı söylenir.
 */
export function expensePostPlan(
  values: FinanceEntryValues,
  names: ExpensePostNames = {},
): ExpensePostStep[] {
  const category = resolveCategory(values);
  const kind = partyKind(values);
  const partyName =
    kind === "supplier" ? names.supplierName : kind === "customer" ? names.customerName : "";
  const autoDescription = expenseAutoDescription(
    category,
    String(partyName ?? "").trim() || names.accountName || "",
  );
  const description = partyText(values.description, autoDescription);

  // Carisiz gider: cari hareketi oluşmaz, yalnızca kasa / banka çıkışı yazılır.
  if (kind === "none") return [{ step: "cash", category, description }];

  // Carili gider: tutar cari ekstresine tahakkuk olarak işlenir.
  const note = partyText(
    expenseNote(category, description),
    expenseNote(category, autoDescription),
  );
  const paid = expenseSettlement(values) === "account" && hasParty(values.account_id);
  if (kind === "supplier") {
    return paid
      ? [
          { step: "supplier_accrual", note },
          { step: "supplier_payment", description },
        ]
      : [{ step: "supplier_accrual", note }];
  }
  return paid
    ? [
        { step: "customer_accrual", note },
        { step: "customer_settlement", description },
      ]
    : [{ step: "customer_accrual", note }];
}

/** Kayıt sonrası kullanıcıya gösterilecek özet metin (çift sayım olmadığını söyler). */
export function expensePostMessage(
  steps: readonly ExpensePostStep[],
  accountKind?: string | null,
): string {
  const where = accountKind === "cash" ? "kasa" : accountKind ? "banka" : "kasa / banka";
  const cashPosted = steps.some(
    (step) =>
      step.step === "cash" ||
      step.step === "supplier_payment" ||
      step.step === "customer_settlement",
  );
  const accrualPosted = steps.some(
    (step) => step.step === "supplier_accrual" || step.step === "customer_accrual",
  );
  if (!accrualPosted) return `Gider kaydedildi; ${where} bakiyesi güncellendi`;
  if (!cashPosted) return "Gider cariye işlendi; kasa / banka bakiyesi değişmedi";
  return `Gider cari ekstresine tahakkuk + ödeme olarak işlendi; ${where} bakiyesi güncellendi`;
}

/** Kayıt gününü saat 12'ye sabitleyerek yazar; tarih boşsa sunucu zamanı kalır. */
function createdAtOf(date?: string) {
  return date ? new Date(date + "T12:00:00").toISOString() : undefined;
}

/** Tarih düzeltmeleri yalnızca yetki kontrolü yapan veritabanı fonksiyonlarıyla yapılır. */
async function shiftEntryDate(
  kind: "cash" | "payment" | "supplier_payment" | "transfer",
  id: string,
  date?: string,
): Promise<string | null> {
  if (!id || !date) return null;
  const res =
    kind === "cash"
      ? await supabase.rpc("set_cash_movement_date", { _id: id, _date: date })
      : kind === "transfer"
        ? await supabase.rpc("set_transfer_date", { _id: id, _date: date })
        : await supabase.rpc("set_payment_entry_date", { _kind: kind, _id: id, _date: date });
  return res.error ? "Kayıt yapıldı ama tarih değiştirilemedi: " + res.error.message : null;
}

/**
 * Adımları sırayla yazar. Bakiye / kasa etkileri mevcut veritabanı
 * trigger'larından ve role-checked fonksiyonlardan geçer; burada yalnızca
 * yetkili kayıt yolları çağrılır.
 *
 * Tarih düzeltmesi yapılamazsa kayıt yine oluşur ve uyarı metni döner.
 */
export async function runExpensePost(
  steps: readonly ExpensePostStep[],
  target: ExpensePostTarget,
): Promise<string[]> {
  const warnings: string[] = [];
  // Para birimi iki ondalık: `post_finance_transfer` küsuratlı tutarı reddeder.
  const amount = Math.round(Number(target.amount) * 100) / 100;
  if (!(Number.isFinite(amount) && amount > 0)) throw new Error("Geçerli bir tutar girin.");
  const createdAt = createdAtOf(target.date);
  const remember = async (
    kind: "cash" | "payment" | "supplier_payment" | "transfer",
    id: string,
  ) => {
    const message = await shiftEntryDate(kind, id, target.date);
    if (message) warnings.push(message);
  };

  for (const step of steps) {
    if (step.step === "cash") {
      const { data, error } = await supabase
        .from("cash_movements")
        .insert({
          account_id: target.accountId,
          direction: "out",
          amount,
          category: step.category,
          description: step.description,
          ...(createdAt ? { created_at: createdAt } : {}),
        })
        .select("id")
        .single();
      if (error) throw new Error("Gider kaydedilemedi: " + error.message);
      if (data) await remember("cash", data.id);
      continue;
    }

    if (step.step === "supplier_accrual") {
      // Tedarikçi bakiyesini artıran denetimli kayıt; kasa hareketi oluşmaz.
      const { error } = await supabase.from("supplier_balance_adjustments").insert({
        supplier_id: target.partyId,
        direction: "increase",
        amount,
        description: step.note,
        ...(createdAt ? { created_at: createdAt } : {}),
      });
      if (error) throw new Error("Gider tedarikçi cari hesabına işlenemedi: " + error.message);
      continue;
    }

    if (step.step === "supplier_payment") {
      // Mahsuplaşma: `apply_supplier_payment` trigger'ı bakiyeyi düşürür ve
      // `Tedarikçi ödemesi` başlıklı kasa çıkışını yazar (rapor gider saymaz).
      const { data, error } = await supabase
        .from("supplier_payments")
        .insert({
          supplier_id: target.partyId,
          account_id: target.accountId,
          amount,
          note: step.description,
        })
        .select("id")
        .single();
      if (error) {
        throw new Error(
          "Gider tedarikçi hesabına işlendi ancak kasa / banka ödemesi oluşturulamadı: " +
            error.message,
        );
      }
      if (data) await remember("supplier_payment", data.id);
      continue;
    }

    if (step.step === "customer_accrual") {
      // `account_id: null` ⇒ kasa satırı oluşmaz; yalnızca müşteri cari borcu artar.
      const { data, error } = await supabase
        .from("payments")
        .insert({
          customer_id: target.partyId,
          sale_id: null,
          account_id: null,
          amount,
          method: target.accountKind === "cash" ? "cash" : "transfer",
          note: step.note,
        })
        .select("id")
        .single();
      if (error) throw new Error("Gider müşteri cari hesabına işlenemedi: " + error.message);
      if (data) await remember("payment", data.id);
      continue;
    }

    // Mahsuplaşma: `post_finance_transfer(kasa → müşteri)` tek işlemde cari
    // alacağını ve kasa çıkışını yazar; başlığı `Virman` olduğu için gider sayılmaz.
    const posted = await supabase.rpc("post_finance_transfer", {
      _source_kind: "cash",
      _source_id: target.accountId,
      _target_kind: "customer",
      _target_id: target.partyId,
      _amount: amount,
      _description: step.description,
    });
    if (posted.error) {
      throw new Error(
        "Gider müşteri hesabına işlendi ancak kasa / banka ödemesi oluşturulamadı: " +
          posted.error.message,
      );
    }
    if (posted.data) await remember("transfer", posted.data as string);
  }

  return warnings;
}
