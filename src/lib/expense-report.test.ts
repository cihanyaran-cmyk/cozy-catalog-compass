import { describe, expect, it } from "vitest";
import {
  CUSTOMER_REFUND_CATEGORY,
  FALLBACK_CATEGORY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
} from "./finance-entry";
import { DEKONT_FALLBACK_CATEGORY, DEKONT_KIND_CATEGORIES } from "./dekont";
import {
  DEFERRED_EXPENSE_ACCOUNT,
  DEFERRED_EXPENSE_REF_TYPE,
  PARTNER_PAYMENT_CATEGORY,
  PARTNER_PAYMENT_REF_TYPE,
  PERSONNEL_EXPENSE_CATEGORY,
  deferredExpenseRowsOf,
  expenseDate,
  expenseDay,
  expenseRowsOf,
  expenseSharePercent,
  expenseTitle,
  expenseTotalOfTitle,
  expenseTotals,
  groupExpenses,
  isExpenseDay,
  isExpenseRow,
  isOperatingExpenseTitle,
  isPartnerPayment,
  mergeExpenseRows,
  partnerPaymentRowsOf,
  toDeferredExpenseRow,
  toExpenseRow,
  withinRange,
  type ExpenseDeferredRecord,
  type ExpenseMovement,
  type ExpenseRow,
} from "./expense-report";

const movement = (over: Partial<ExpenseMovement> = {}): ExpenseMovement => ({
  id: "m-1",
  direction: "out",
  category: "Kira",
  amount: 100,
  description: "Ocak kirası",
  created_at: "2026-01-15T09:00:00.000Z",
  cancelled_at: null,
  ref_type: null,
  ref_id: null,
  cash_accounts: { name: "Merkez Kasa" },
  ...over,
});

describe("gider özeti süzgeci", () => {
  it("yalnızca iptal edilmemiş çıkışları gider sayar", () => {
    expect(isExpenseRow(movement())).toBe(true);
    expect(isExpenseRow(movement({ direction: "in" }))).toBe(false);
    expect(isExpenseRow(movement({ cancelled_at: "2026-01-16T09:00:00.000Z" }))).toBe(false);
  });

  it("hesaplar arası virmanı ve cari transferlerini gider saymaz", () => {
    expect(isExpenseRow(movement({ ref_type: "virman_internal" }))).toBe(false);
    expect(isExpenseRow(movement({ ref_type: "virman" }))).toBe(false);
    expect(isExpenseRow(movement({ ref_type: "supplier_payment" }))).toBe(false);
  });

  it("cari başlıklı kayıtları gider saymaz", () => {
    expect(isExpenseRow(movement({ category: CUSTOMER_REFUND_CATEGORY }))).toBe(false);
    expect(isExpenseRow(movement({ category: SUPPLIER_PAYMENT_CATEGORY }))).toBe(false);
    expect(isExpenseRow(movement({ category: TRANSFER_CATEGORY }))).toBe(false);
    expect(isExpenseRow(movement({ category: "Kira" }))).toBe(true);
  });

  it("işletme gideri başlıklarını ayırt eder", () => {
    expect(isOperatingExpenseTitle("Kira")).toBe(true);
    expect(isOperatingExpenseTitle(FALLBACK_CATEGORY)).toBe(true);
    expect(isOperatingExpenseTitle(CUSTOMER_REFUND_CATEGORY)).toBe(false);
    expect(isOperatingExpenseTitle(SUPPLIER_PAYMENT_CATEGORY)).toBe(false);
    expect(isOperatingExpenseTitle(TRANSFER_CATEGORY)).toBe(false);
    expect(isOperatingExpenseTitle(null)).toBe(true);
  });
});

describe("dekont gider süzgeci", () => {
  it("yalnızca banka masrafı / komisyon dekontunu gider sayar", () => {
    expect(isExpenseRow(movement({ category: DEKONT_KIND_CATEGORIES.bank_fee }))).toBe(true);
    expect(isOperatingExpenseTitle(DEKONT_KIND_CATEGORIES.bank_fee)).toBe(true);
    expect(
      isExpenseRow(movement({ category: DEKONT_KIND_CATEGORIES.incoming, direction: "out" })),
    ).toBe(false);
    expect(isExpenseRow(movement({ category: DEKONT_KIND_CATEGORIES.outgoing }))).toBe(false);
    expect(isExpenseRow(movement({ category: DEKONT_KIND_CATEGORIES.opening }))).toBe(false);
    expect(isExpenseRow(movement({ category: DEKONT_KIND_CATEGORIES.transfer }))).toBe(false);
    expect(isExpenseRow(movement({ category: DEKONT_KIND_CATEGORIES.count }))).toBe(false);
    expect(isExpenseRow(movement({ category: DEKONT_FALLBACK_CATEGORY }))).toBe(false);
  });

  it("gider özetinde dekontlardan yalnızca komisyon kalır", () => {
    const rows = expenseRowsOf([
      movement({ id: "komisyon", category: DEKONT_KIND_CATEGORIES.bank_fee, amount: 120.5 }),
      movement({ id: "giden", category: DEKONT_KIND_CATEGORIES.outgoing, amount: 5000 }),
      movement({ id: "acilis", category: DEKONT_KIND_CATEGORIES.opening, amount: 2500 }),
      movement({ id: "sayim", category: DEKONT_KIND_CATEGORIES.count, amount: 300 }),
      movement({ id: "kira", category: "Kira", amount: 1000 }),
    ]);
    expect(rows.map((row) => row.id)).toEqual(["komisyon", "kira"]);
    expect(expenseTotals(rows)).toEqual({ count: 2, total: 1120.5 });
  });
});

describe("gider başlığı", () => {
  it("mevcut başlığı olduğu gibi kullanır", () => {
    expect(expenseTitle(movement())).toBe("Kira");
  });

  it("virman başlıklı cari transferlerini cari türüne göre adlandırır", () => {
    const refund = movement({ category: TRANSFER_CATEGORY, ref_type: "virman" });
    expect(expenseTitle(refund, "customer")).toBe(CUSTOMER_REFUND_CATEGORY);
    expect(expenseTitle(refund, "supplier")).toBe(SUPPLIER_PAYMENT_CATEGORY);
    expect(expenseTitle(refund)).toBe(TRANSFER_CATEGORY);
  });

  it("başlık boşsa Diğer yazar", () => {
    expect(expenseTitle(movement({ category: "  " }))).toBe(FALLBACK_CATEGORY);
    expect(expenseTitle(movement({ category: null }))).toBe(FALLBACK_CATEGORY);
  });
});

describe("gider satırları", () => {
  it("iptalleri ve iç virmanları eler, tarihe göre yeniden eskiye sıralar", () => {
    const rows = expenseRowsOf([
      movement({ id: "a", created_at: "2026-01-10T09:00:00.000Z" }),
      movement({ id: "b", created_at: "2026-01-20T09:00:00.000Z" }),
      movement({ id: "c", cancelled_at: "2026-01-21T09:00:00.000Z" }),
      movement({ id: "d", ref_type: "virman_internal" }),
      movement({ id: "e", direction: "in" }),
    ]);
    expect(rows.map((row) => row.id)).toEqual(["b", "a"]);
  });

  it("tarih aralığını İstanbul gününe göre uygular", () => {
    const rows = expenseRowsOf(
      [
        movement({ id: "old", created_at: "2025-12-31T20:00:00.000Z" }),
        movement({ id: "in-range", created_at: "2026-01-15T09:00:00.000Z" }),
        movement({ id: "late", created_at: "2026-02-01T09:00:00.000Z" }),
      ],
      () => null,
      { from: "2026-01-01", to: "2026-01-31" },
    );
    expect(rows.map((row) => row.id)).toEqual(["in-range"]);
  });

  it("hesap adını ve temizlenmiş açıklamayı taşır", () => {
    const rows = expenseRowsOf([
      movement({
        description: "Virman 11111111-2222-3333-4444-555555555555 — Müşteri iadesi",
        amount: "1250.556",
      }),
    ]);
    const row = rows[0];
    expect(rows).toHaveLength(1);
    expect(row?.account).toBe("Merkez Kasa");
    expect(row?.description).toBe("Müşteri iadesi");
    expect(row?.amount).toBe(1250.56);
    expect(row?.date).toBe("2026-01-15");
  });

  it("bordro satırını kilit için refType ile taşır", () => {
    const rows = expenseRowsOf([
      movement({ id: "kira", ref_type: null }),
      movement({
        id: "personel",
        category: PERSONNEL_EXPENSE_CATEGORY,
        ref_type: "personnel_payment",
      }),
      movement({ id: "bosluk", ref_type: "   " }),
    ]);
    expect(rows.find((row) => row.id === "kira")?.refType).toBeNull();
    expect(rows.find((row) => row.id === "personel")?.refType).toBe("personnel_payment");
    expect(rows.find((row) => row.id === "bosluk")?.refType).toBeNull();
  });

  it("cari hareketlerini ve virmanları satırlardan eler", () => {
    const rows = expenseRowsOf(
      [
        movement({ id: "kira", category: "Kira", amount: 1000 }),
        movement({ id: "tedarikci", category: TRANSFER_CATEGORY, ref_type: "virman" }),
        movement({ id: "iade", category: TRANSFER_CATEGORY, ref_type: "virman" }),
        movement({ id: "eski-virman", category: TRANSFER_CATEGORY }),
        movement({ id: "ic-virman", ref_type: "virman_internal" }),
        movement({ id: "tedarikci-baslik", category: SUPPLIER_PAYMENT_CATEGORY }),
        movement({ id: "iade-baslik", category: CUSTOMER_REFUND_CATEGORY }),
      ],
      (row) =>
        row.id === "tedarikci"
          ? "supplier"
          : row.id === "iade"
            ? "customer"
            : row.id === "eski-virman"
              ? "customer"
              : null,
    );
    expect(rows.map((row) => row.id)).toEqual(["kira"]);
    expect(expenseTotals(rows)).toEqual({ count: 1, total: 1000 });
  });
});

describe("gider grupları", () => {
  const rows = expenseRowsOf([
    movement({ id: "1", category: "Kira", amount: 1000 }),
    movement({ id: "2", category: "Kira", amount: 250.5 }),
    movement({ id: "3", category: "Yakıt", amount: 500 }),
    movement({ id: "4", category: null, amount: 50 }),
  ]);

  it("başlığa göre toplar ve Diğer başlığını en sonda tutar", () => {
    const groups = groupExpenses(rows);
    expect(groups).toEqual([
      { title: "Kira", count: 2, total: 1250.5 },
      { title: "Yakıt", count: 1, total: 500 },
      { title: FALLBACK_CATEGORY, count: 1, total: 50 },
    ]);
  });

  it("genel toplamı ve işlem adedini verir", () => {
    expect(expenseTotals(rows)).toEqual({ count: 4, total: 1800.5 });
    expect(expenseTotals([])).toEqual({ count: 0, total: 0 });
    expect(groupExpenses([])).toEqual([]);
  });
});

describe("ortak ödemeleri ve işletme gideri kartları", () => {
  const movements: ExpenseMovement[] = [
    movement({ id: "kira", category: "Kira", amount: 1000 }),
    movement({ id: "personel", category: PERSONNEL_EXPENSE_CATEGORY, amount: 3000 }),
    movement({
      id: "ortak",
      category: PARTNER_PAYMENT_CATEGORY,
      ref_type: PARTNER_PAYMENT_REF_TYPE,
      amount: 5000,
    }),
    // Başlık değişse de `ref_type` ile ortak ödemesi tanınır.
    movement({
      id: "ortak2",
      category: "Özel başlık",
      ref_type: PARTNER_PAYMENT_REF_TYPE,
      amount: 700,
    }),
    movement({
      id: "ortak-iade",
      category: PARTNER_PAYMENT_CATEGORY,
      direction: "in",
      amount: 400,
    }),
    movement({
      id: "ortak-iptal",
      category: PARTNER_PAYMENT_CATEGORY,
      amount: 250,
      cancelled_at: "2026-01-16T09:00:00.000Z",
    }),
  ];

  it("ortak ödemelerini standart işletme gideri listesinden ve toplamından çıkarır", () => {
    const rows = expenseRowsOf(movements);
    expect(rows.map((row) => row.id)).toEqual(["kira", "personel"]);
    expect(expenseTotals(rows)).toEqual({ count: 2, total: 4000 });
    expect(rows.some((row) => row.title === PARTNER_PAYMENT_CATEGORY)).toBe(false);
  });

  it("ortak ödemelerini ayrı satırlarda raporlar (giriş ve iptal hariç)", () => {
    const rows = partnerPaymentRowsOf(movements);
    expect(rows.map((row) => row.id)).toEqual(["ortak", "ortak2"]);
    expect(expenseTotals(rows)).toEqual({ count: 2, total: 5700 });
    expect(isPartnerPayment(movement({ ref_type: PARTNER_PAYMENT_REF_TYPE }))).toBe(true);
    expect(isPartnerPayment(movement({ category: PERSONNEL_EXPENSE_CATEGORY }))).toBe(false);
  });

  it("personel giderlerini ayrı kartta toplar", () => {
    const rows = expenseRowsOf(movements);
    expect(expenseTotalOfTitle(rows, PERSONNEL_EXPENSE_CATEGORY)).toBe(3000);
    expect(expenseTotalOfTitle(rows, "Kira")).toBe(1000);
    expect(expenseTotalOfTitle(rows, "Olmayan başlık")).toBe(0);
    expect(expenseTotalOfTitle([], PERSONNEL_EXPENSE_CATEGORY)).toBe(0);
  });

  it("kategori payını genel toplama göre yüzde olarak verir", () => {
    expect(expenseSharePercent(250, 1000)).toBe(25);
    expect(expenseSharePercent(1, 3)).toBe(33.3);
    expect(expenseSharePercent(1000, 1000)).toBe(100);
    expect(expenseSharePercent(10, 0)).toBe(0);
  });
});

describe("tarih yardımcıları", () => {
  it("boş sınırı sınırsız sayar", () => {
    expect(withinRange("2026-01-15")).toBe(true);
    expect(withinRange("", "2026-01-01")).toBe(false);
    expect(withinRange("2026-01-15", "2026-01-16")).toBe(false);
    expect(withinRange("2026-01-15", "2026-01-01", "2026-01-15")).toBe(true);
  });

  it("geçersiz tarihte boş metin döner", () => {
    expect(expenseDate(null)).toBe("");
    expect(expenseDate("bozuk")).toBe("");
  });
});

describe("bozuk / eksik veri dayanıklılığı", () => {
  it("expenseDate ve expenseDay bozuk tarihte çökmez", () => {
    expect(expenseDate(undefined)).toBe("");
    expect(expenseDate("")).toBe("");
    expect(expenseDate("2026-13-45")).toBe("");
    expect(expenseDay(null)).toBe("");
    expect(expenseDay(undefined)).toBe("");
    expect(expenseDay("")).toBe("");
    // Eskiden doğrudan `.slice()` çağrıldığı için null tarih çökertiyordu.
    expect(() => expenseDay(null)).not.toThrow();
  });

  it("expenseDay ISO gününü kısaltır, isExpenseDay doğrular", () => {
    expect(expenseDay("2026-01-15T09:00:00.000Z")).toBe("2026-01-15");
    expect(expenseDay("2026-01-15")).toBe("2026-01-15");
    expect(isExpenseDay("2026-01-15")).toBe(true);
    expect(isExpenseDay("2026-01-15T09:00:00.000Z")).toBe(true);
    expect(isExpenseDay("bozuk")).toBe(false);
    expect(isExpenseDay(null)).toBe(false);
    expect(isExpenseDay("")).toBe(false);
  });

  it("hesap ilişkisi null, nesne veya dizi gelse de hesap adı metin olur", () => {
    expect(toExpenseRow(movement({ cash_accounts: null })).account).toBe("");
    expect(toExpenseRow(movement({ cash_accounts: { name: null } })).account).toBe("");
    expect(toExpenseRow(movement({ cash_accounts: { name: "  Kasa  " } })).account).toBe("Kasa");
    expect(toExpenseRow(movement({ cash_accounts: [{ name: "Banka" }] })).account).toBe("Banka");
    expect(toExpenseRow(movement({ cash_accounts: [] })).account).toBe("");
  });

  it("eksik alanlı hareketi okunabilir satıra çevirir", () => {
    const row = toExpenseRow({
      id: "eksik",
      direction: "out",
      category: null,
      amount: "tutar-yok",
      description: null,
      created_at: null,
    });

    expect(row.id).toBe("eksik");
    expect(row.date).toBe("");
    expect(row.title).toBe(FALLBACK_CATEGORY);
    expect(row.account).toBe("");
    expect(row.description).toBe("");
    expect(row.amount).toBe(0);
    expect(row.refType).toBeNull();
    // Tutar NaN olsa da toplamlar bozulmaz.
    expect(Number.isNaN(expenseTotals([row]).total)).toBe(false);
    expect(expenseTotals([row]).total).toBe(0);
  });

  it("tarihi okunamayan hareketi listeye almaz", () => {
    const rows = expenseRowsOf(
      [
        movement({ id: "tarihsiz", created_at: null }),
        movement({ id: "bozuk", created_at: "bozuk-tarih" }),
        movement({ id: "gecerli" }),
      ],
      () => null,
      { from: "2026-01-01", to: "2026-01-31" },
    );

    expect(rows.map((row) => row.id)).toEqual(["gecerli"]);
  });
});

describe("cariye işlenen gider satırları", () => {
  /** Müşteri `payments.note` ya da tedarikçi düzeltmesi metni; kasa satırı yoktur. */
  const deferred = (over: Partial<ExpenseDeferredRecord> = {}): ExpenseDeferredRecord => ({
    id: "d-1",
    amount: 500,
    description: "Masraf (Kira): Ocak kirası",
    created_at: "2026-01-15T09:00:00.000Z",
    ...over,
  });

  it("gider notunu okunabilir satıra çevirir", () => {
    const row = toDeferredExpenseRow(deferred()) as ExpenseRow;

    expect(row.title).toBe("Kira");
    expect(row.description).toBe("Ocak kirası");
    expect(row.amount).toBe(500);
    expect(row.date).toBe(expenseDate("2026-01-15T09:00:00.000Z"));
    // Kasa / banka hareketi yoktur: hesap etiketi bunu açıkça söyler.
    expect(row.account).toBe(DEFERRED_EXPENSE_ACCOUNT);
    expect(row.refType).toBe(DEFERRED_EXPENSE_REF_TYPE);
    expect(row.source).toBe("deferred");
  });

  it("gider notu olmayan cari hareketlerini satıra çevirmez", () => {
    expect(toDeferredExpenseRow(deferred({ description: "Tahsilat — Ahmet" }))).toBeNull();
    expect(toDeferredExpenseRow(deferred({ description: "Borç Dekontu" }))).toBeNull();
    expect(toDeferredExpenseRow(deferred({ description: "Masraf (Kira" }))).toBeNull();
    expect(toDeferredExpenseRow(deferred({ description: null }))).toBeNull();
  });

  it("kasa fişlerini account kaynağıyla işaretler", () => {
    const row = expenseRowsOf([movement()])[0] as ExpenseRow;

    expect(row.source).toBe("account");
    expect(row.account).toBe("Merkez Kasa");
  });

  it("tarih aralığı ve gider başlığı süzgecini uygular", () => {
    const rows = deferredExpenseRowsOf(
      [
        deferred({ id: "ocak", description: "Masraf (Kira): Ocak" }),
        deferred({
          id: "subat",
          description: "Masraf (Kira): Şubat",
          created_at: "2026-02-10T09:00:00.000Z",
        }),
        // Cari hareketi başlıkları gider sayılmaz.
        deferred({ id: "tedarikci", description: "Masraf (Tedarikçi ödemesi): Ocak" }),
        // Gider notu olmayan kayıtlar hiç okunmaz.
        deferred({ id: "tahsilat", description: "Tahsilat" }),
      ],
      { from: "2026-01-01", to: "2026-01-31" },
    );

    expect(rows.map((row) => row.id)).toEqual(["ocak"]);
  });

  it("kasa fişini ve cari kaydını tek listede, çift saymadan birleştirir", () => {
    const accountRows = expenseRowsOf([movement({ id: "kasa", amount: 1000 })], () => null, {
      from: "2026-01-01",
      to: "2026-01-31",
    });
    const cariRows = deferredExpenseRowsOf([deferred({ id: "cari", amount: 500 })], {
      from: "2026-01-01",
      to: "2026-01-31",
    });

    const rows = mergeExpenseRows(accountRows, cariRows);

    expect(rows.map((row) => row.id).sort()).toEqual(["cari", "kasa"]);
    // Her gider tek kaynaktan geldiği için toplam 1.500, kayıt sayısı 2 olur.
    expect(expenseTotals(rows)).toEqual({ count: 2, total: 1500 });
    expect(groupExpenses(rows)).toEqual([{ title: "Kira", count: 2, total: 1500 }]);
    // Aynı satırlar tekrar birleştirilse de çoğalmaz.
    expect(mergeExpenseRows(rows)).toHaveLength(2);
  });

  it("tarihe göre yeniden eskiye, eşit tarihte başlığa göre sıralar", () => {
    const rows = mergeExpenseRows(
      expenseRowsOf([movement({ id: "eski", created_at: "2026-01-10T09:00:00.000Z" })]),
      deferredExpenseRowsOf([
        deferred({ id: "yeni", description: "Masraf (Elektrik): Ocak" }),
        deferred({ id: "ayni-gun", description: "Masraf (Kira): Aynı gün" }),
      ]),
    );

    expect(rows.map((row) => row.id)).toEqual(["yeni", "ayni-gun", "eski"]);
  });
});
