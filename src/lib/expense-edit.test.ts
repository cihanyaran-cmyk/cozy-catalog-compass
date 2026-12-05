import { describe, expect, it } from "vitest";
import { DEKONT_KIND_CATEGORIES } from "./dekont";
import {
  expenseCancelArgs,
  expenseEditCategories,
  expenseEditLocked,
  expenseEditMode,
  expenseEditValues,
  expenseReviseArgs,
  isDeferredExpenseRow,
  type EditableExpenseMovement,
} from "./expense-edit";
import { DEFERRED_EXPENSE_REF_TYPE } from "./expense-report";
import {
  FALLBACK_CATEGORY,
  NO_PARTY,
  TRANSFER_CATEGORY,
  type FinanceEntryValues,
} from "./finance-entry";

const movement = (over: Partial<EditableExpenseMovement> = {}): EditableExpenseMovement => ({
  id: "m-1",
  account_id: "acc-1",
  direction: "out",
  category: "Kira",
  amount: 1500,
  description: "Ocak kirası",
  created_at: "2026-01-15T09:00:00.000Z",
  cancelled_at: null,
  ref_type: null,
  supplier_id: null,
  due_date: null,
  document_no: null,
  ...over,
});

const valuesOf = (target: EditableExpenseMovement, over: Partial<FinanceEntryValues> = {}) => ({
  ...expenseEditValues(target),
  ...over,
});

describe("gider fişi kilidi", () => {
  it("personel ve ortak bordro satırlarını kilitler", () => {
    expect(expenseEditLocked("personnel_payment")).toBe(true);
    expect(expenseEditLocked("partner_payment")).toBe(true);
  });

  it("normal gider, cari ve virman satırlarını kilitlemez", () => {
    expect(expenseEditLocked(null)).toBe(false);
    expect(expenseEditLocked(undefined)).toBe(false);
    expect(expenseEditLocked("")).toBe(false);
    expect(expenseEditLocked("payment")).toBe(false);
    expect(expenseEditLocked("supplier_payment")).toBe(false);
    expect(expenseEditLocked("virman_internal")).toBe(false);
  });
});

describe("cariye işlenen gider satırı", () => {
  it("kasa hareketi olmayan gideri tanır", () => {
    expect(isDeferredExpenseRow(DEFERRED_EXPENSE_REF_TYPE)).toBe(true);
    expect(isDeferredExpenseRow("  " + DEFERRED_EXPENSE_REF_TYPE + " ")).toBe(true);
  });

  it("kasa hareketi olan satırları cari kaydı saymaz", () => {
    expect(isDeferredExpenseRow(null)).toBe(false);
    expect(isDeferredExpenseRow(undefined)).toBe(false);
    expect(isDeferredExpenseRow("")).toBe(false);
    expect(isDeferredExpenseRow("payment")).toBe(false);
    expect(isDeferredExpenseRow("supplier_payment")).toBe(false);
    expect(isDeferredExpenseRow("personnel_payment")).toBe(false);
  });
});

describe("gider fişi düzenleme modu", () => {
  it("işletme giderini çıkış modunda, banka masrafını dekont modunda açar", () => {
    expect(expenseEditMode(movement())).toBe("out");
    expect(expenseEditMode(movement({ category: DEKONT_KIND_CATEGORIES.bank_fee }))).toBe("dekont");
    expect(expenseEditMode(movement({ category: null }))).toBe("out");
  });
});

describe("gider fişi form değerleri", () => {
  it("hareketin tutarını, hesabını, başlığını ve gününü taşır", () => {
    const values = expenseEditValues(movement({ due_date: "2026-02-01", document_no: "FTR-1" }));
    expect(values.mode).toBe("out");
    expect(values.account_id).toBe("acc-1");
    expect(values.direction).toBe("out");
    expect(values.category).toBe("Kira");
    expect(values.amount).toBe("1500");
    expect(values.description).toBe("Ocak kirası");
    expect(values.date).toBe("2026-01-15");
    expect(values.due_date).toBe("2026-02-01");
    expect(values.document_no).toBe("FTR-1");
  });

  it("cari alanlarını boş bırakır: gider fişi cariye dönüşmez", () => {
    const values = expenseEditValues(movement({ supplier_id: "sup-1" }));
    expect(values.customer_id).toBe(NO_PARTY);
    expect(values.supplier_id).toBe(NO_PARTY);
    expect(values.out_party_kind).toBe("none");
  });

  it("veritabanının eklediği virman ön ekini açıklamadan temizler", () => {
    const values = expenseEditValues(
      movement({
        description: "Virman 11111111-2222-3333-4444-555555555555 — Kira düzeltmesi",
      }),
    );
    expect(values.description).toBe("Kira düzeltmesi");
  });

  it("boş veya virman başlığını nötr başlığa çevirir", () => {
    expect(expenseEditValues(movement({ category: null })).category).toBe(FALLBACK_CATEGORY);
    expect(expenseEditValues(movement({ category: "  " })).category).toBe(FALLBACK_CATEGORY);
    expect(expenseEditValues(movement({ category: TRANSFER_CATEGORY })).category).toBe(
      FALLBACK_CATEGORY,
    );
  });

  it("dekont başlığını kapalı listeden geri yazar", () => {
    const values = expenseEditValues(
      movement({ category: DEKONT_KIND_CATEGORIES.bank_fee, amount: "120.50" }),
    );
    expect(values.mode).toBe("dekont");
    expect(values.category).toBe(DEKONT_KIND_CATEGORIES.bank_fee);
    expect(values.amount).toBe("120.5");
  });
});

describe("gider fişi düzeltme parametreleri", () => {
  it("formdaki tutarı, başlığı ve açıklamayı gönderir", () => {
    const target = movement({ supplier_id: "sup-1", due_date: "2026-02-01", document_no: "D-9" });
    const args = expenseReviseArgs(
      target,
      valuesOf(target, {
        amount: "1750.5",
        category: "Yakıt",
        description: "  Şubat yakıtı  ",
      }),
    );
    expect(args).toEqual({
      _id: "m-1",
      _account: "acc-1",
      _direction: "out",
      _amount: 1750.5,
      _category: "Yakıt",
      _description: "Şubat yakıtı",
      _supplier: "sup-1",
      _due: "2026-02-01",
      _document: "D-9",
    });
  });

  it("boş açıklamada başlığı, boş hesapta mevcut hesabı kullanır", () => {
    const target = movement();
    const args = expenseReviseArgs(
      target,
      valuesOf(target, { description: "   ", account_id: "" }),
    );
    expect(args._description).toBe("Kira");
    expect(args._account).toBe("acc-1");
  });

  it("cari bağlantısı olmayan fişte tedarikçi ve vade göndermez", () => {
    const target = movement();
    const args = expenseReviseArgs(target, valuesOf(target));
    expect("_supplier" in args).toBe(false);
    expect("_due" in args).toBe(false);
    expect("_document" in args).toBe(false);
  });

  it("formda silinen vade ve belge numarasını hareketten korur", () => {
    const target = movement({ due_date: "2026-02-01", document_no: "D-9" });
    const args = expenseReviseArgs(target, valuesOf(target, { due_date: "", document_no: "" }));
    expect(args._due).toBe("2026-02-01");
    expect(args._document).toBe("D-9");
  });
});

describe("gider fişi iptal parametreleri", () => {
  it("hareketin kendi tutarını ve açıklamasını iptal olarak gönderir", () => {
    const target = movement({ amount: "250.75", supplier_id: "sup-1", due_date: "2026-02-01" });
    expect(expenseCancelArgs(target)).toEqual({
      _id: "m-1",
      _account: "acc-1",
      _direction: "out",
      _amount: 250.75,
      _category: "Kira",
      _description: "Ocak kirası",
      _cancel: true,
      _supplier: "sup-1",
      _due: "2026-02-01",
    });
  });

  it("boş başlıkta nötr başlık, girişte giriş yönü kullanır", () => {
    const args = expenseCancelArgs(movement({ category: null, direction: "in" }));
    expect(args._category).toBe(FALLBACK_CATEGORY);
    expect(args._direction).toBe("in");
    expect(args._cancel).toBe(true);
    expect("_supplier" in args).toBe(false);
  });
});

describe("gider fişi başlık listesi", () => {
  it("varsayılan ve kayıtlı başlıkları tekilleştirir", () => {
    const list = expenseEditCategories(["Nakliye", "Özel Başlık", "  "], "Özel Başlık");
    expect(list.filter((name) => name === "Nakliye")).toHaveLength(1);
    expect(list.filter((name) => name === "Özel Başlık")).toHaveLength(1);
    expect(list).toContain("Kira");
    expect(list).toContain(FALLBACK_CATEGORY);
  });

  it("virman ve dekont başlıklarını listelemez", () => {
    const list = expenseEditCategories([], TRANSFER_CATEGORY);
    expect(list).not.toContain(TRANSFER_CATEGORY);
    const dekontList = expenseEditCategories(
      [DEKONT_KIND_CATEGORIES.bank_fee],
      DEKONT_KIND_CATEGORIES.bank_fee,
    );
    expect(dekontList).not.toContain(DEKONT_KIND_CATEGORIES.bank_fee);
  });
});
