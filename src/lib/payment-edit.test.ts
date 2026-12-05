import { describe, expect, it, vi } from "vitest";

/**
 * Bu testte ağa çıkılmaz: `payment-edit` saf fonksiyonlardan oluşur, Supabase
 * istemcisi yalnızca import zinciri için sahte olarak tanımlanır.
 */
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));

import {
  isLegacyPaymentCashRow,
  legacyCashCancelArgs,
  paymentAccountId,
  paymentDateChanged,
  paymentEditBlocker,
  paymentEditDecision,
  paymentEditOrigin,
  paymentEditValues,
  paymentPartyMissing,
  paymentRepostMethod,
  type PaymentCashRow,
} from "./payment-edit";

/** Cari kaydına BAĞLI kasa hareketi (yeni akış). */
const linkedMovement: PaymentCashRow = {
  id: "move-1",
  account_id: "acc-bank",
  direction: "in",
  category: "Tahsilat",
  amount: 2500,
  description: "Tahsilat — Merkez Bank",
  created_at: "2026-02-10T08:30:00.000Z",
  cancelled_at: null,
  ref_type: "payment",
  supplier_id: null,
};

/** Eski akışın cari kaydına bağlamadan yazdığı kasa satırı (`ref_type` boş). */
const legacyMovement: PaymentCashRow = {
  id: "move-legacy",
  account_id: "acc-cash",
  direction: "in",
  category: "Tahsilat",
  amount: 1200,
  description: "Tahsilat — elden",
  created_at: "2026-02-01T10:00:00.000Z",
  cancelled_at: null,
  ref_type: null,
  supplier_id: null,
};

const payment = {
  customer_id: "cust-1",
  account_id: "acc-bank",
  amount: 2500,
  method: "transfer",
  note: "Merkez Bank havalesi",
  created_at: "2026-02-10T08:30:00.000Z",
  sale_id: null,
};

/** Eski akış: `payments.account_id` boş, kasa satırı cariye bağlı değil. */
const legacyPayment = {
  customer_id: "cust-1",
  account_id: null,
  amount: 1200,
  method: "cash",
  note: null,
  created_at: "2026-02-01T10:00:00.000Z",
  sale_id: null,
};

describe("eski akışla yazılmış kasa satırını tanıma", () => {
  it("aynı tutar ve aynı zaman damgasıyla bağlantısız satırı eşler", () => {
    expect(isLegacyPaymentCashRow(legacyMovement, legacyPayment)).toBe(true);
  });

  it("bağlı (ref_type dolu) satırı eski kayıt saymaz", () => {
    expect(isLegacyPaymentCashRow(linkedMovement, payment)).toBe(false);
  });

  it("tutar veya tarih farklıysa eşleşmez", () => {
    expect(isLegacyPaymentCashRow({ ...legacyMovement, amount: 999 }, legacyPayment)).toBe(false);
    expect(
      isLegacyPaymentCashRow(
        { ...legacyMovement, created_at: "2026-02-02T10:00:00.000Z" },
        legacyPayment,
      ),
    ).toBe(false);
  });

  it("iptal edilmiş ya da çıkış yönlü satırı eski tahsilat saymaz", () => {
    expect(
      isLegacyPaymentCashRow(
        { ...legacyMovement, cancelled_at: "2026-02-03T10:00:00.000Z" },
        legacyPayment,
      ),
    ).toBe(false);
    expect(isLegacyPaymentCashRow({ ...legacyMovement, direction: "out" }, legacyPayment)).toBe(
      false,
    );
  });
});

describe("düzenleme penceresinin ilk değerleri", () => {
  it("hesabı bağlı kasa hareketinden okur, tarih ve tutarı kayıttan doldurur", () => {
    const values = paymentEditValues({
      kind: "customer",
      amount: 0,
      createdAt: "",
      payment,
      movement: linkedMovement,
    });
    expect(values.mode).toBe("in");
    expect(values.account_id).toBe("acc-bank");
    expect(values.amount).toBe("2500");
    expect(values.date).toBe("2026-02-10");
    expect(values.description).toBe("Merkez Bank havalesi");
    expect(values.category).toBe("Tahsilat");
    expect(values.customer_id).toBe("cust-1");
  });

  it("eski kayıtta hesabı bağlantısız kasa satırından doldurur", () => {
    const values = paymentEditValues({
      kind: "customer",
      amount: 1200,
      createdAt: "2026-02-01T10:00:00.000Z",
      payment: legacyPayment,
      legacyCash: legacyMovement,
    });
    expect(values.account_id).toBe("acc-cash");
    expect(values.amount).toBe("1200");
    expect(values.date).toBe("2026-02-01");
    expect(values.category).toBe("Tahsilat");
  });

  it("tedarikçi ödemesinde yönü ve başlığı tedarikçiye göre kurar", () => {
    const values = paymentEditValues({
      kind: "supplier",
      amount: 0,
      createdAt: "",
      payment: {
        supplier_id: "sup-1",
        account_id: "acc-cash",
        amount: 800,
        created_at: "2026-01-05T07:00:00.000Z",
      },
    });
    expect(values.mode).toBe("out");
    expect(values.category).toBe("Tedarikçi ödemesi");
    expect(values.supplier_id).toBe("sup-1");
    expect(values.date).toBe("2026-01-05");
  });

  it("hesabı bağlı hareket → kayıt → eski kasa satırı sırasıyla arar", () => {
    const base = { kind: "customer" as const, amount: 1200, createdAt: "" };
    expect(paymentAccountId({ ...base, movement: linkedMovement, payment })).toBe("acc-bank");
    expect(paymentAccountId({ ...base, payment: legacyPayment })).toBe("");
    expect(paymentAccountId({ ...base, legacyCash: legacyMovement })).toBe("acc-cash");
  });
});

describe("ilk hâl ve tarih karşılaştırması", () => {
  it("kaydın ilk gününü ödeme satırından okur", () => {
    const origin = paymentEditOrigin({
      kind: "customer",
      amount: 0,
      createdAt: "",
      payment,
      movement: linkedMovement,
    });
    expect(origin.date).toBe("2026-02-10");
    expect(origin.movementId).toBe("move-1");
    expect(origin.accountId).toBe("acc-bank");
    expect(origin.legacyCash).toBeNull();
  });

  it("ödeme satırı okunamazsa butona geçilen tarihe düşer", () => {
    const origin = paymentEditOrigin({
      kind: "customer",
      amount: 1200,
      createdAt: "2026-02-01T10:00:00.000Z",
    });
    expect(origin.date).toBe("2026-02-01");
    expect(origin.movementId).toBeNull();
  });

  it("gün değişmediyse tarih taşınmaz, değiştiyse taşınır", () => {
    expect(paymentDateChanged("2026-02-10", "2026-02-10")).toBe(false);
    expect(paymentDateChanged("2026-02-10", "2026-03-01")).toBe(true);
    expect(paymentDateChanged("", "2026-03-01")).toBe(true);
    // Boş tarihle kaydetme doğrulaması zaten reddeder; tarih taşınmaya çalışılmaz.
    expect(paymentDateChanged("2026-02-10", "")).toBe(false);
  });
});

describe("kaydetme yolu seçimi", () => {
  const decision = (patch: Partial<Parameters<typeof paymentEditDecision>[0]>) =>
    paymentEditDecision({
      canWrite: true,
      movementId: "move-1",
      accountChanged: false,
      partyChanged: false,
      ...patch,
    });

  it("yetkisiz kullanıcı yalnızca tutarı düzeltir", () => {
    expect(decision({ canWrite: false, accountChanged: true })).toBe("amount");
  });

  it("hesap ve cari değişmiyorsa bağlı kasa hareketi düzeltilir", () => {
    expect(decision({})).toBe("revise");
  });

  it("hesap değişirse eski kayıt iptal edilip yeniden yazılır", () => {
    expect(decision({ accountChanged: true })).toBe("repost");
  });

  it("cari değişirse yeniden yazılır", () => {
    expect(decision({ partyChanged: true })).toBe("repost");
  });

  it("kasa hareketine bağlı olmayan kayıt her zaman yeniden yazılır", () => {
    expect(decision({ movementId: null })).toBe("repost");
  });
});

describe("iptal ve yeniden yazma parametreleri", () => {
  it("eski kasa satırını iptal parametreleriyle arşivler", () => {
    expect(legacyCashCancelArgs(legacyMovement)).toMatchObject({
      _id: "move-legacy",
      _account: "acc-cash",
      _direction: "in",
      _amount: 1200,
      _category: "Tahsilat",
      _description: "Tahsilat — elden",
      _cancel: true,
    });
  });

  it("açıklama boşsa iptal kaydında başlığı yazar", () => {
    expect(legacyCashCancelArgs({ ...legacyMovement, description: "  " })._description).toBe(
      "Tahsilat",
    );
  });

  it("yeniden yazılan tahsilatın yöntemini hesap türü belirler", () => {
    expect(paymentRepostMethod("cash", "transfer")).toBe("cash");
    expect(paymentRepostMethod("bank", "cash")).toBe("transfer");
    expect(paymentRepostMethod("check", "cash")).toBe("transfer");
    expect(paymentRepostMethod("", "card")).toBe("card");
    expect(paymentRepostMethod(null, "cash")).toBe("cash");
    expect(paymentRepostMethod("", "crypto")).toBe("transfer");
  });
});

describe("cari zorunluluğu ve yetki engeli", () => {
  it("tahsilatta müşteri, ödemede tedarikçi zorunludur", () => {
    expect(paymentPartyMissing("customer", { customer_id: "none", supplier_id: "none" })).toBe(
      "Müşteri seçin.",
    );
    expect(paymentPartyMissing("supplier", { customer_id: "none", supplier_id: "none" })).toBe(
      "Tedarikçi seçin.",
    );
    expect(
      paymentPartyMissing("customer", { customer_id: "cust-1", supplier_id: "none" }),
    ).toBeNull();
    expect(
      paymentPartyMissing("supplier", { customer_id: "none", supplier_id: "sup-1" }),
    ).toBeNull();
  });

  it("eski akış kaydı yetkisiz kullanıcıya kilitlidir", () => {
    expect(paymentEditBlocker({ canWrite: false, hasLegacyCash: true })).toContain("muhasebe");
    expect(paymentEditBlocker({ canWrite: true, hasLegacyCash: true })).toBeNull();
    expect(paymentEditBlocker({ canWrite: false, hasLegacyCash: false })).toBeNull();
  });
});
