import { describe, expect, it } from "vitest";
import {
  accrualExists,
  accrualLabel,
  balanceCaption,
  buildPayrollStatement,
  cashDescription,
  cashDirection,
  cashRefTypeFor,
  expenseCategoryFor,
  hasActivePayrollEntries,
  isCashMovement,
  isPayrollCashRef,
  movementLabel,
  PAYROLL_DELETE_BLOCKED,
  payrollBalance,
  payrollError,
  payrollSearchTerm,
  periodLabel,
  periodStart,
  validPayrollAmount,
  type PayrollAccrual,
  type PayrollMovement,
} from "./payroll";

const accrual = (patch: Partial<PayrollAccrual> & { id: string }): PayrollAccrual => ({
  period_start: "2026-03-01",
  entry_kind: "salary",
  amount: 10000,
  description: "Mart maaşı",
  created_at: "2026-03-31T09:00:00+03:00",
  ...patch,
});

const movement = (patch: Partial<PayrollMovement> & { id: string }): PayrollMovement => ({
  entry_type: "payment",
  amount: 4000,
  occurred_at: "2026-04-05",
  description: "Nakit ödeme",
  created_at: "2026-04-05T10:00:00+03:00",
  ...patch,
});

describe("personel & ortak etiketleri", () => {
  it("tahakkuk ve hareket adlarını Türkçe verir", () => {
    expect(accrualLabel("salary")).toBe("Maaş");
    expect(accrualLabel("dividend")).toBe("Kâr payı");
    expect(accrualLabel("bilinmeyen")).toBe("Tahakkuk");
    expect(movementLabel("advance")).toBe("Avans");
    expect(movementLabel("repayment")).toBe("Tahsilat (geri ödeme)");
    expect(movementLabel("bilinmeyen")).toBe("Hareket");
  });

  it("yalnızca ödeme, avans ve tahsilatı kasa hareketi sayar", () => {
    expect(isCashMovement("payment")).toBe(true);
    expect(isCashMovement("advance")).toBe(true);
    expect(isCashMovement("repayment")).toBe(true);
    expect(isCashMovement("deduction")).toBe(false);
    expect(isCashMovement("debt")).toBe(false);
  });

  it("tahsilatı kasa girişi, ödeme ve avansı çıkış sayar", () => {
    expect(cashDirection("repayment")).toBe("in");
    expect(cashDirection("payment")).toBe("out");
    expect(cashDirection("advance")).toBe("out");
  });

  it("gider başlığı ve kasa referansını kapsama göre ayırır", () => {
    expect(expenseCategoryFor("staff")).toBe("Personel Giderleri");
    expect(expenseCategoryFor("partner")).toBe("Ortak Ödemeleri");
    expect(cashRefTypeFor("staff")).toBe("personnel_payment");
    expect(cashRefTypeFor("partner")).toBe("partner_payment");
  });

  it("ortak adını kasa açıklamasına yazmaz", () => {
    expect(cashDescription("partner", "payment", "Ahmet Yılmaz")).toBe("Ortak ödemesi");
    expect(cashDescription("partner", "repayment", "Ahmet Yılmaz")).toBe("Ortak tahsilatı");
    expect(cashDescription("staff", "payment", " Ayşe Kaya ")).toBe("Personel ödemesi — Ayşe Kaya");
    expect(cashDescription("staff", "advance", "Ayşe Kaya")).toBe("Personel avansı — Ayşe Kaya");
    expect(cashDescription("staff", "repayment", "Ayşe Kaya")).toBe(
      "Personel tahsilatı — Ayşe Kaya",
    );
  });

  it("bakiye yönüne göre alacak/borç açıklaması verir", () => {
    expect(balanceCaption("staff", 250)).toBe("Personelin Alacağı");
    expect(balanceCaption("staff", -250)).toBe("Personelin Borcu");
    expect(balanceCaption("partner", -1)).toBe("Ortağın Borcu");
  });

  it("personel/ortak kasa satırını ref_type ile tanır", () => {
    expect(isPayrollCashRef("personnel_payment")).toBe(true);
    expect(isPayrollCashRef("partner_payment")).toBe(true);
    expect(isPayrollCashRef("payment")).toBe(false);
    expect(isPayrollCashRef("supplier_payment")).toBe(false);
    expect(isPayrollCashRef(null)).toBe(false);
    expect(isPayrollCashRef(undefined)).toBe(false);
  });
});

describe("personel tutar ve dönem kuralları", () => {
  it("kuruş altı basamaklı tutarı reddeder", () => {
    expect(validPayrollAmount(100.25)).toBe(true);
    expect(validPayrollAmount(0)).toBe(false);
    expect(validPayrollAmount(-5)).toBe(false);
    expect(validPayrollAmount(100.251)).toBe(false);
    expect(validPayrollAmount(Number.NaN)).toBe(false);
  });

  it("tahakkuk dönemini ayın ilk gününe sabitler", () => {
    expect(periodStart("2026-03")).toBe("2026-03-01");
    expect(periodStart("2026-03-18")).toBe("2026-03-01");
    expect(periodStart("2026-3")).toBe("");
    expect(periodStart("")).toBe("");
  });

  it("dönemi Türkçe ay adıyla yazar", () => {
    expect(periodLabel("2026-03-01")).toBe("Mart 2026");
    expect(periodLabel("2026-12")).toBe("Aralık 2026");
    expect(periodLabel("")).toBe("");
  });

  it("arama metnini filtre sözdiziminden arındırır", () => {
    expect(payrollSearchTerm("  Ayşe, (Kaya) ")).toBe("Ayşe Kaya");
    expect(payrollSearchTerm("%_*")).toBe("");
  });

  it("eksik tablo hatasını anlaşılır Türkçe mesaja çevirir", () => {
    expect(payrollError('relation "public.personnel" does not exist')).toContain(
      "personel-ortak-takip.sql",
    );
    expect(payrollError("Muhasebe yetkisi gerekli")).toBe("Muhasebe yetkisi gerekli");
  });
});

describe("personel ekstresi", () => {
  it("tahakkuk, ödeme, avans, kesinti ve tahsilatı doğru bakiyeye taşır", () => {
    const statement = buildPayrollStatement({
      accruals: [accrual({ id: "a1" })],
      movements: [
        movement({ id: "m1", entry_type: "payment", amount: 4000 }),
        movement({
          id: "m2",
          entry_type: "advance",
          amount: 1000,
          occurred_at: "2026-04-06",
          created_at: "2026-04-06T10:00:00+03:00",
        }),
        movement({
          id: "m3",
          entry_type: "deduction",
          amount: 500,
          occurred_at: "2026-04-07",
          created_at: "2026-04-07T10:00:00+03:00",
        }),
        movement({
          id: "m4",
          entry_type: "repayment",
          amount: 200,
          occurred_at: "2026-04-08",
          created_at: "2026-04-08T10:00:00+03:00",
        }),
      ],
    });

    expect(statement.rows.map((row) => row.run)).toEqual([10000, 6000, 5000, 4500, 4700]);
    expect(statement.totalCharge).toBe(10200);
    expect(statement.totalPaid).toBe(5500);
    expect(statement.closing).toBe(4700);
    expect(statement.opening).toBe(0);
  });

  it("sıfırdan hesaplanan bakiye ekstre kapanışıyla aynıdır", () => {
    const accruals = [
      accrual({ id: "a1" }),
      accrual({ id: "a2", entry_kind: "bonus", amount: 750.5 }),
    ];
    const movements = [
      movement({ id: "m1", entry_type: "debt", amount: 3000, occurred_at: "2026-04-10" }),
      movement({ id: "m2", entry_type: "repayment", amount: 1500, occurred_at: "2026-04-11" }),
    ];
    expect(payrollBalance(accruals, movements)).toBe(9250.5);
    expect(buildPayrollStatement({ accruals, movements }).closing).toBe(9250.5);
  });

  it("tarih filtresinden önceki kayıtları devreden bakiyeye taşır", () => {
    const statement = buildPayrollStatement({
      accruals: [accrual({ id: "a1" })],
      movements: [movement({ id: "m1", amount: 4000, occurred_at: "2026-04-05" })],
      from: "2026-04-01",
      to: "2026-04-30",
    });
    expect(statement.opening).toBe(10000);
    expect(statement.rows).toHaveLength(1);
    expect(statement.rows[0]?.run).toBe(6000);
    expect(statement.closing).toBe(6000);
  });

  it("iptal edilen kayıtları gizler ve bakiyeye saymaz", () => {
    const accruals = [
      accrual({ id: "a1" }),
      accrual({ id: "a2", cancelled_at: "2026-04-01T09:00:00+03:00" }),
    ];
    const hidden = buildPayrollStatement({ accruals });
    expect(hidden.rows).toHaveLength(1);
    expect(hidden.totalCharge).toBe(10000);
    expect(hidden.closing).toBe(10000);

    const shown = buildPayrollStatement({ accruals, includeCancelled: true });
    expect(shown.rows).toHaveLength(2);
    expect(shown.rows[1]?.cancelled).toBe(true);
    expect(shown.rows[1]?.run).toBe(10000);
    expect(shown.totalCharge).toBe(10000);
    expect(shown.closing).toBe(10000);
  });

  it("aynı gün aynı sıralamayı korur (önce kayıt zamanı, sonra kimlik)", () => {
    const statement = buildPayrollStatement({
      movements: [
        movement({ id: "b", created_at: "2026-04-05T12:00:00+03:00" }),
        movement({ id: "a", created_at: "2026-04-05T09:00:00+03:00" }),
      ],
    });
    expect(statement.rows.map((row) => row.id)).toEqual(["a", "b"]);
  });

  it("aynı dönem ve tür için mükerrer tahakkuku bildirir", () => {
    const accruals = [accrual({ id: "a1" })];
    expect(accrualExists(accruals, "2026-03-01", "salary")).toBe(true);
    expect(accrualExists(accruals, "2026-03-15", "salary")).toBe(true);
    expect(accrualExists(accruals, "2026-04-01", "salary")).toBe(false);
    expect(accrualExists(accruals, "2026-03-01", "bonus")).toBe(false);
  });
});

describe("personel kartı silme kuralı", () => {
  it("hiç hareketi olmayan kartın silinmesine izin verir", () => {
    expect(hasActivePayrollEntries([], [])).toBe(false);
  });

  it("yalnızca iptal edilmiş satırlar varsa silmeye izin verir", () => {
    const cancelled = "2026-04-10T09:00:00+03:00";
    expect(
      hasActivePayrollEntries(
        [accrual({ id: "a1", cancelled_at: cancelled })],
        [movement({ id: "m1", cancelled_at: cancelled })],
      ),
    ).toBe(false);
  });

  it("aktif tahakkuk veya ödeme hareketi varsa silmeyi engeller", () => {
    // Sunucu `delete_personnel` ile aynı kural: her iki tablo ayrı ayrı sınanır.
    expect(hasActivePayrollEntries([accrual({ id: "a1" })], [])).toBe(true);
    expect(hasActivePayrollEntries([], [movement({ id: "m1" })])).toBe(true);
    expect(
      hasActivePayrollEntries(
        [accrual({ id: "a1", cancelled_at: "2026-04-10T09:00:00+03:00" })],
        [movement({ id: "m1" })],
      ),
    ).toBe(true);
  });

  it("ret mesajı sunucudaki uyarının aynısıdır", () => {
    expect(PAYROLL_DELETE_BLOCKED).toBe(
      "Aktif tahakkuk veya ödeme hareketi bulunan kayıt silinemez; önce hareketleri iptal edin veya kaydı Pasif yapın.",
    );
  });
});
