import { describe, expect, it } from "vitest";
import { balanceSheet, documentMoney, incomeStatement, lineNet } from "./balance-sheet";
import type { ExpenseRow } from "./expense-report";

const expense = (title: string, amount: number, date = "2026-03-10"): ExpenseRow => ({
  id: `${title}-${amount}`,
  date,
  title,
  account: "Merkez Kasa",
  description: "",
  amount,
});

describe("belge ciro / KDV / maliyet ayrımı", () => {
  it("KDV hariç payı kalem oranlarıyla ayrıştırır, nakliye ve indirim oransal yansır", () => {
    const money = documentMoney({
      total: 16500, // 17.000 kalem − 1.000 indirim + 500 nakliye
      subtotal: 17000,
      discount: 1000,
      sale_items: [
        { quantity: 2, shipped_qty: 2, line_total: 12000, vat_rate: 20, purchase_price: 4000 },
        { quantity: 1, shipped_qty: 0, line_total: 5000, vat_rate: 0, purchase_price: 1000 },
      ],
    });
    expect(money.subtotal).toBe(17000);
    expect(money.discount).toBe(1000);
    expect(money.net).toBe(14558.82); // 16.500 × (15.000 / 17.000)
    expect(money.vat).toBe(1941.18);
    expect(money.cost).toBe(9000);
    expect(money.quantity).toBe(3);
    expect(money.shippedQuantity).toBe(2);
    expect(money.pendingQuantity).toBe(1);
    expect(money.pendingGross).toBe(5500);
    expect(money.pendingNet).toBe(4852.94); // 14.558,82 / 3
    expect(money.pendingCost).toBe(1000);
  });

  it("kalemi olmayan belgede KDV ayrıştırmaz, kalan teslim yoktur", () => {
    const money = documentMoney({ total: 2500, sale_items: [] });
    expect(money.gross).toBe(2500);
    expect(money.net).toBe(2500);
    expect(money.vat).toBe(0);
    expect(money.pendingQuantity).toBe(0);
    expect(money.pendingGross).toBe(0);
  });

  it("satış fiyatı 0 olan kalem maliyetiyle brüt kârı düşürür", () => {
    const money = documentMoney({
      total: 0,
      sale_items: [
        { quantity: 1, shipped_qty: 1, line_total: 0, vat_rate: 20, purchase_price: 1500 },
      ],
    });
    expect(money.gross).toBe(0);
    expect(money.cost).toBe(1500);
  });

  it("tümü sevk edilen kalemde kalan tutar sıfırdır", () => {
    const money = documentMoney({
      total: 1200,
      sale_items: [
        { quantity: 2, shipped_qty: 2, line_total: 1200, vat_rate: 20, purchase_price: 300 },
      ],
    });
    expect(money.pendingQuantity).toBe(0);
    expect(money.pendingGross).toBe(0);
    expect(money.pendingNet).toBe(0);
    expect(money.pendingCost).toBe(0);
  });

  it("geçersiz KDV oranında kalem tutarı olduğu gibi alınır", () => {
    expect(lineNet({ quantity: 1, line_total: 100, vat_rate: 20 })).toBeCloseTo(83.3333, 3);
    expect(lineNet({ quantity: 1, line_total: 100, vat_rate: -100 })).toBe(100);
  });
});

describe("gelir tablosu katmanları", () => {
  const documents = [
    {
      total: 12000,
      subtotal: 12000,
      discount: 0,
      sale_items: [
        { quantity: 1, shipped_qty: 0, line_total: 12000, vat_rate: 20, purchase_price: 6000 },
      ],
    },
    {
      total: 5900,
      subtotal: 6000,
      discount: 100,
      sale_items: [
        { quantity: 2, shipped_qty: 2, line_total: 6000, vat_rate: 0, purchase_price: 1500 },
      ],
    },
  ];

  it("ciro, KDV, SMM, brüt kâr ve gider sonrası net kârı sırayla hesaplar", () => {
    const statement = incomeStatement({
      documents,
      expenses: [expense("Kira", 2000), expense("Banka masrafı / komisyon", 150)],
    });
    expect(statement.documentCount).toBe(2);
    expect(statement.quantity).toBe(3);
    expect(statement.subtotal).toBe(18000);
    expect(statement.discount).toBe(100);
    expect(statement.revenue).toBe(17900);
    expect(statement.netRevenue).toBe(15900); // 10.000 + 5.900
    expect(statement.vat).toBe(2000);
    expect(statement.cost).toBe(9000);
    expect(statement.grossProfit).toBe(6900);
    expect(statement.operatingExpenses).toBe(2150);
    expect(statement.bankFees).toBe(150);
    expect(statement.netProfit).toBe(4750);
    expect(statement.operatingProfit).toBe(4750);
    expect(statement.netMarginPct).toBe(29.87);
    expect(statement.expenseGroups.map((g) => g.title)).toEqual([
      "Kira",
      "Banka masrafı / komisyon",
    ]);
  });

  it("sevk edilmemiş kısmı gelecek teslim havuzunda tutar", () => {
    const statement = incomeStatement({ documents });
    expect(statement.pending.documentCount).toBe(1);
    expect(statement.pending.quantity).toBe(1);
    expect(statement.pending.revenue).toBe(12000);
    expect(statement.pending.net).toBe(10000);
    expect(statement.pending.cost).toBe(6000);
    expect(statement.pending.grossProfit).toBe(4000);
  });

  it("belge ve gider yoksa tüm katmanlar sıfırdır", () => {
    const statement = incomeStatement({ documents: [] });
    expect(statement.revenue).toBe(0);
    expect(statement.netRevenue).toBe(0);
    expect(statement.grossMarginPct).toBe(0);
    expect(statement.netProfit).toBe(0);
    expect(statement.netMarginPct).toBe(0);
    expect(statement.expenseGroups).toEqual([]);
    expect(statement.pending).toEqual({
      documentCount: 0,
      quantity: 0,
      revenue: 0,
      net: 0,
      cost: 0,
      grossProfit: 0,
    });
  });
});

describe("bilanço", () => {
  const accounts = [
    { kind: "cash", balance: 5000 },
    { kind: "cash", balance: "1500.5" },
    { kind: "bank", balance: 12000 },
    { kind: "note", balance: 3000 },
  ];

  it("kasa, banka ve çek-senet hesaplarını ayrı kalemlere toplar", () => {
    const sheet = balanceSheet({ accounts });
    expect(sheet.cash).toBe(6500.5);
    expect(sheet.bank).toBe(12000);
    expect(sheet.instruments).toBe(3000);
    expect(sheet.cashTotal).toBe(18500.5);
  });

  it("varlık, borç ve öz kaynağı denkleştirir", () => {
    const sheet = balanceSheet({ accounts, receivable: 8000, stock: 20000, payable: 15000 });
    expect(sheet.assetTotal).toBe(49500.5); // 6.500,5 + 12.000 + 3.000 + 8.000 + 20.000
    expect(sheet.liabilityTotal).toBe(15000);
    expect(sheet.equity).toBe(34500.5);
    expect(sheet.difference).toBe(0);
    expect(sheet.netReceivable).toBe(-7000);
    expect(sheet.assets.map((line) => line.key)).toEqual([
      "cash",
      "bank",
      "instruments",
      "receivable",
      "stock",
    ]);
  });

  it("personel bakiyesi (+) borç, (−) alacak kalemidir", () => {
    const owed = balanceSheet({ payable: 1000, personnel: 2500 });
    expect(owed.liabilities.map((line) => line.key)).toEqual(["payable", "personnel"]);
    expect(owed.liabilityTotal).toBe(3500);

    const advance = balanceSheet({ payable: 1000, personnel: -1500 });
    expect(advance.assets.at(-1)).toEqual({
      key: "personnel",
      label: "Personel / ortak alacağı",
      amount: 1500,
    });
    expect(advance.liabilityTotal).toBe(1000);
    expect(advance.difference).toBe(0);
  });

  it("boş girdide sıfır bilanço döner", () => {
    const sheet = balanceSheet();
    expect(sheet.assetTotal).toBe(0);
    expect(sheet.liabilityTotal).toBe(0);
    expect(sheet.equity).toBe(0);
    expect(sheet.difference).toBe(0);
    expect(sheet.cashTotal).toBe(0);
  });
});
