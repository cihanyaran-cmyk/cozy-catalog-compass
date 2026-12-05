import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseExpenseNote, type FinanceEntryValues } from "./finance-entry";

/**
 * Supabase istemcisi testte ağa çıkmaz: `from(table).insert(...)` çağrıları
 * kaydedilir, `rpc` çağrıları sahte yanıt döndürür. Böylece gider kaydının
 * hangi tablolara, hangi sırayla ve çift sayım yaratmadan yazıldığı doğrulanır.
 */
const db = vi.hoisted(() => {
  const state = {
    inserts: [] as { table: string; value: Record<string, unknown> }[],
    rpcs: [] as { fn: string; params: Record<string, unknown> }[],
    failTable: "",
    failRpc: "",
  };
  const from = (table: string) => {
    const fail = { data: null, error: { message: "yetki yok" } };
    const builder = {
      insert: (value: Record<string, unknown>) => {
        state.inserts.push({ table, value });
        return builder;
      },
      select: () => builder,
      single: async () =>
        state.failTable === table ? fail : { data: { id: table + "-1" }, error: null },
      then: (resolve: (value: unknown) => void) =>
        resolve(state.failTable === table ? fail : { data: null, error: null }),
    };
    return builder;
  };
  const rpc = vi.fn(async (fn: string, params: Record<string, unknown>) => {
    state.rpcs.push({ fn, params });
    if (state.failRpc === fn) return { data: null, error: { message: "fonksiyon kapalı" } };
    return { data: fn === "post_finance_transfer" ? "transfer-1" : null, error: null };
  });
  return { state, from, rpc };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: db.from, rpc: db.rpc },
}));

import { expensePostMessage, expensePostPlan, runExpensePost } from "./expense-post";

const baseValues: FinanceEntryValues = {
  mode: "expense",
  account_id: "acc-1",
  direction: "out",
  category: "Kira",
  customer_id: "none",
  supplier_id: "none",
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
  amount: "1500",
  description: "Ocak kirası",
  date: "2026-01-05",
};

const values = (patch: Partial<FinanceEntryValues>): FinanceEntryValues => ({
  ...baseValues,
  ...patch,
});

const supplierExpense = values({ out_party_kind: "supplier", supplier_id: "sup-1" });
const customerExpense = values({ out_party_kind: "customer", customer_id: "cus-1" });
const deferred = { expense_settlement: "deferred" as const };

beforeEach(() => {
  db.state.inserts.length = 0;
  db.state.rpcs.length = 0;
  db.state.failTable = "";
  db.state.failRpc = "";
});

describe("gider kayıt planı", () => {
  it("carisiz gideri tek kasa / banka çıkışı olarak planlar", () => {
    expect(expensePostPlan(baseValues)).toEqual([
      { step: "cash", category: "Kira", description: "Ocak kirası" },
    ]);
  });

  it("cari seçilen giderde tahakkuku (masraf notu) ve ödemeyi sırayla yazar", () => {
    const plan = expensePostPlan(supplierExpense);
    expect(plan.map((step) => step.step)).toEqual(["supplier_accrual", "supplier_payment"]);

    const accrual = plan[0];
    if (accrual?.step !== "supplier_accrual") throw new Error("tahakkuk adımı bekleniyordu");
    expect(accrual.note.startsWith("Masraf (")).toBe(true);
    // Tahakkuk notu gider raporunun başlığı çözdüğü biçimdir: gider tek kez sayılır.
    expect(parseExpenseNote(accrual.note)).toEqual({ title: "Kira", description: "Ocak kirası" });
  });

  it("ödeme yapılmadı seçilen tedarikçi giderinde yalnızca tahakkuk kalır", () => {
    expect(expensePostPlan({ ...supplierExpense, ...deferred }).map((step) => step.step)).toEqual([
      "supplier_accrual",
    ]);
  });

  it("müşteri giderinde tahakkuk ve kasa → müşteri mahsuplaşmasını planlar", () => {
    expect(expensePostPlan(customerExpense).map((step) => step.step)).toEqual([
      "customer_accrual",
      "customer_settlement",
    ]);
    expect(expensePostPlan({ ...customerExpense, ...deferred }).map((step) => step.step)).toEqual([
      "customer_accrual",
    ]);
  });

  it("açıklama boşsa cari adıyla otomatik açıklama üretir", () => {
    const plan = expensePostPlan(values({ ...supplierExpense, description: "  " }), {
      supplierName: "ABC Ltd.",
    });
    const accrual = plan[0];
    if (accrual?.step !== "supplier_accrual") throw new Error("tahakkuk adımı bekleniyordu");
    expect(accrual.note).toBe("Masraf (Kira): Kira — ABC Ltd.");
  });

  it("kısa açıklamayı otomatik açıklamayla tamamlar, uzun açıklamayı 500 karaktere sığdırır", () => {
    // `finance_transfers` / cari düzeltme tabloları 3–500 karakter kabul eder.
    const short = expensePostPlan(values({ ...customerExpense, description: "a" }))[0];
    if (short?.step !== "customer_accrual") throw new Error("tahakkuk adımı bekleniyordu");
    expect(parseExpenseNote(short.note)).toEqual({ title: "Kira", description: "Kira" });

    const long = expensePostPlan(values({ ...customerExpense, description: "b".repeat(900) }));
    if (long[0]?.step !== "customer_accrual") throw new Error("tahakkuk adımı bekleniyordu");
    expect(long[0].note).toHaveLength(500);
  });

  it("kayıt sonrası metin çift sayım olmadığını ve kasa etkisini söyler", () => {
    expect(expensePostMessage([{ step: "cash", category: "Kira", description: "x" }], "cash")).toBe(
      "Gider kaydedildi; kasa bakiyesi güncellendi",
    );
    expect(expensePostMessage([{ step: "cash", category: "Kira", description: "x" }], "bank")).toBe(
      "Gider kaydedildi; banka bakiyesi güncellendi",
    );
    expect(expensePostMessage([{ step: "supplier_accrual", note: "n" }])).toBe(
      "Gider cariye işlendi; kasa / banka bakiyesi değişmedi",
    );
    expect(expensePostMessage(expensePostPlan(supplierExpense), "bank")).toBe(
      "Gider cari ekstresine tahakkuk + ödeme olarak işlendi; banka bakiyesi güncellendi",
    );
  });
});

describe("gider kaydının yazılması", () => {
  const target = { amount: 1500, accountId: "acc-1", partyId: "sup-1", date: "2026-01-05" };

  it("tutarı iki ondalığa yuvarlar; geçersiz tutarı yazmaz", async () => {
    await runExpensePost(expensePostPlan(baseValues), { ...target, amount: 1500.006 });
    expect(db.state.inserts[0]?.value).toMatchObject({ amount: 1500.01 });

    db.state.inserts.length = 0;
    await expect(
      runExpensePost(expensePostPlan(baseValues), { ...target, amount: 0 }),
    ).rejects.toThrow(/Geçerli bir tutar/);
    expect(db.state.inserts).toHaveLength(0);
  });

  it("carisiz giderde yalnızca kasa hareketi yazar", async () => {
    const warnings = await runExpensePost(expensePostPlan(baseValues), {
      ...target,
      partyId: "none",
      accountKind: "cash",
    });

    expect(warnings).toEqual([]);
    expect(db.state.inserts.map((row) => row.table)).toEqual(["cash_movements"]);
    expect(db.state.inserts[0]?.value).toMatchObject({
      account_id: "acc-1",
      direction: "out",
      amount: 1500,
      category: "Kira",
      description: "Ocak kirası",
    });
    expect(db.state.rpcs.map((row) => row.fn)).toEqual(["set_cash_movement_date"]);
  });

  it("tedarikçi giderinde bakiyeyi artırır ve ödemeyi ayrı yazar", async () => {
    await runExpensePost(expensePostPlan(supplierExpense), target);

    const tables = db.state.inserts.map((row) => row.table);
    expect(tables).toEqual(["supplier_balance_adjustments", "supplier_payments"]);
    // Kasa satırı bizden değil `apply_supplier_payment` trigger'ından gelir.
    expect(tables).not.toContain("cash_movements");
    expect(db.state.inserts[0]?.value).toMatchObject({
      supplier_id: "sup-1",
      direction: "increase",
      amount: 1500,
    });
    expect(db.state.inserts[1]?.value).toMatchObject({
      supplier_id: "sup-1",
      account_id: "acc-1",
      amount: 1500,
      note: "Ocak kirası",
    });
    expect(db.state.rpcs.map((row) => row.fn)).toEqual(["set_payment_entry_date"]);
  });

  it("müşteri giderinde hesapsız tahakkuk ve kasa → müşteri virmanı yazar", async () => {
    await runExpensePost(expensePostPlan(customerExpense), { ...target, partyId: "cus-1" });

    expect(db.state.inserts.map((row) => row.table)).toEqual(["payments"]);
    expect(db.state.inserts[0]?.value).toMatchObject({
      customer_id: "cus-1",
      account_id: null,
      amount: 1500,
      method: "transfer",
    });
    expect(db.state.rpcs.map((row) => row.fn)).toEqual([
      "set_payment_entry_date",
      "post_finance_transfer",
      "set_transfer_date",
    ]);
    expect(db.state.rpcs.find((row) => row.fn === "post_finance_transfer")?.params).toMatchObject({
      _source_kind: "cash",
      _source_id: "acc-1",
      _target_kind: "customer",
      _target_id: "cus-1",
      _amount: 1500,
    });
  });

  it("tahakkuk yazılamazsa ödemeye geçmez ve hangi adımın kaldığını söyler", async () => {
    db.state.failTable = "supplier_balance_adjustments";

    await expect(runExpensePost(expensePostPlan(supplierExpense), target)).rejects.toThrow(
      /tedarikçi cari hesabına işlenemedi/,
    );
    expect(db.state.inserts.map((row) => row.table)).toEqual(["supplier_balance_adjustments"]);
  });

  it("tarih düzeltilemezse kayıt yine oluşur ve uyarı döner", async () => {
    db.state.failRpc = "set_cash_movement_date";

    const warnings = await runExpensePost(expensePostPlan(baseValues), {
      ...target,
      accountKind: "cash",
    });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/tarih değiştirilemedi/);
    expect(db.state.inserts.map((row) => row.table)).toEqual(["cash_movements"]);
  });
});
