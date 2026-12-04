import { describe, expect, it } from "vitest";
import {
  expenseRowsOf,
  PARTNER_PAYMENT_REF_TYPE,
  PERSONNEL_EXPENSE_CATEGORY,
  type ExpenseMovement,
  type ExpenseRow,
} from "./expense-report";
import { salesOverview, toPnlDocuments, transferCounterpartOf, type SaleItemRow } from "./sales-overview";

const row = (
  id: string,
  total: number,
  lines: { line_total: number; vat_rate?: number; purchase_price?: number; quantity?: number }[],
  discount = 0,
): SaleItemRow[] =>
  lines.map((line) => ({
    quantity: line.quantity ?? 1,
    line_total: line.line_total,
    vat_rate: line.vat_rate ?? 20,
    purchase_price: line.purchase_price ?? 0,
    sales: { id, total, subtotal: lines.reduce((sum, l) => sum + l.line_total, 0), discount },
  }));

const expense = (title: string, amount: number): ExpenseRow => ({
  id: title,
  date: "2026-01-15",
  title,
  account: "Kasa",
  description: "",
  amount,
});

describe("satış özeti — toplam tahsilat", () => {
  it("nakit + kart + havaleyi toplar, diğer yöntemleri ayrı tutar", () => {
    const overview = salesOverview({ collections: { cash: 1000, card: 500, transfer: 250, other: 99 } });
    expect(overview.totalCollections).toBe(1750);
    expect(overview.otherCollections).toBe(99);
  });

  it("tahsilat yoksa sıfır döner", () => {
    expect(salesOverview().totalCollections).toBe(0);
  });
});

describe("satış özeti — dönem kalan alacağı", () => {
  it("iskonto düşülmüş ve KDV dahil cirodan tahsilatı düşer", () => {
    // Kalem 12.000 (KDV dahil), belge indirimi 1.000 → ciro 11.000; KDV hariç pay oransal ayrışır.
    const documents = toPnlDocuments(row("s1", 11000, [{ line_total: 12000 }], 1000));
    const overview = salesOverview({ documents, collections: { cash: 4000, card: 2000, transfer: 1000 } });
    expect(overview.revenue).toBe(11000);
    expect(overview.netRevenue).toBe(9166.67);
    expect(overview.totalCollections).toBe(7000);
    expect(overview.remainingReceivable).toBe(4000);
    expect(overview.receivableDifference).toBe(4000);
  });

  it("fazla tahsilatta kalan alacağı 0'a sabitler, net farkı negatif verir", () => {
    const documents = toPnlDocuments(row("s1", 1200, [{ line_total: 1200 }]));
    const overview = salesOverview({ documents, collections: { cash: 1500 } });
    expect(overview.remainingReceivable).toBe(0);
    expect(overview.receivableDifference).toBe(-300);
  });

  it("belge indirimini her belgede bir kez düşer", () => {
    const documents = toPnlDocuments(
      row("s1", 550, [{ line_total: 300 }, { line_total: 300 }], 50),
    );
    expect(documents).toHaveLength(1);
    expect(salesOverview({ documents }).revenue).toBe(550);
  });
});

describe("satış özeti — dönem net kârı", () => {
  it("brüt kârdan işletme ve personel giderlerini tek kez düşer", () => {
    // 24.000 KDV dahil (KDV hariç 20.000), 2 × 6.000 alış → brüt kâr 8.000.
    const documents = toPnlDocuments(
      row("s1", 24000, [{ line_total: 24000, purchase_price: 6000, quantity: 2 }]),
    );
    const overview = salesOverview({
      documents,
      expenses: [expense("Kira", 2000), expense(PERSONNEL_EXPENSE_CATEGORY, 3000)],
    });
    expect(overview.netRevenue).toBe(20000);
    expect(overview.grossProfit).toBe(8000);
    expect(overview.operatingExpenses).toBe(5000);
    expect(overview.personnelExpenses).toBe(3000);
    expect(overview.otherOperatingExpenses).toBe(2000);
    expect(overview.netProfit).toBe(3000);
  });

  it("giderler brüt kârı aşarsa zarar negatif döner", () => {
    const documents = toPnlDocuments(row("s1", 1200, [{ line_total: 1200, purchase_price: 500 }]));
    const overview = salesOverview({ documents, expenses: [expense("Kira", 1500)] });
    expect(overview.grossProfit).toBe(500);
    expect(overview.netProfit).toBe(-1000);
  });

  it("satış ve gider yoksa sıfır döner", () => {
    const overview = salesOverview();
    expect(overview.grossProfit).toBe(0);
    expect(overview.netProfit).toBe(0);
  });
});

describe("satış özeti — gider kapsamı", () => {
  it("cari hareketlerini, virmanları ve ortak ödemelerini gider saymaz", () => {
    const movements: ExpenseMovement[] = [
      { id: "kira", direction: "out", category: "Kira", amount: 500, created_at: "2026-01-15T10:00:00+03:00" },
      { id: "virman", direction: "out", category: "Virman", amount: 900, created_at: "2026-01-15T10:00:00+03:00" },
      { id: "tedarikci", direction: "out", category: "Tedarikçi ödemesi", amount: 700, created_at: "2026-01-15T10:00:00+03:00" },
      { id: "ortak", direction: "out", category: "", ref_type: PARTNER_PAYMENT_REF_TYPE, amount: 600, created_at: "2026-01-15T10:00:00+03:00" },
      { id: "tahsilat", direction: "in", category: "Tahsilat", amount: 400, created_at: "2026-01-15T10:00:00+03:00" },
    ];
    expect(salesOverview({ expenses: expenseRowsOf(movements) }).operatingExpenses).toBe(500);
  });

  it("eski virman hareketini karşı uç müşteriyse gider saymaz", () => {
    const movements: ExpenseMovement[] = [
      { id: "eski", direction: "out", category: "", amount: 800, ref_id: "t1", created_at: "2026-01-15T10:00:00+03:00" },
    ];
    const transfers = [{ id: "t1", source_kind: "cash", target_kind: "customer" }];
    const expenses = expenseRowsOf(movements, (m) => transferCounterpartOf(m, transfers));
    expect(expenses).toHaveLength(0);
    expect(salesOverview({ expenses }).operatingExpenses).toBe(0);
  });

  it("personel ödemesini işletme gideri sayar, net kârda ayrı düşer", () => {
    // Gerçek kasa hareketi: `Personel Giderleri` başlıklı personel ödemesi.
    const documents = toPnlDocuments(
      row("s1", 24000, [{ line_total: 24000, purchase_price: 6000, quantity: 2 }]),
    );
    const movements: ExpenseMovement[] = [
      {
        id: "personel",
        direction: "out",
        category: PERSONNEL_EXPENSE_CATEGORY,
        amount: 3000,
        ref_type: "personnel_payment",
        created_at: "2026-01-15T10:00:00+03:00",
      },
      { id: "kira", direction: "out", category: "Kira", amount: 2000, created_at: "2026-01-15T10:00:00+03:00" },
    ];
    const overview = salesOverview({ documents, expenses: expenseRowsOf(movements) });
    expect(overview.operatingExpenses).toBe(5000);
    expect(overview.personnelExpenses).toBe(3000);
    expect(overview.otherOperatingExpenses).toBe(2000);
    expect(overview.netProfit).toBe(3000);
  });
});
