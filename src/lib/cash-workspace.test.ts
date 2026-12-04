import { describe, expect, it } from "vitest";
import {
  carryBalance,
  chronologicalLines,
  closingBalance,
  expenseCategoryNames,
  ledgerAscending,
  ledgerDescending,
  movementDay,
  movementMatches,
  periodTotals,
  runningBalances,
  showsCarryRow,
  signedAmount,
  sortLedgerLines,
  validCashAmount,
  type LedgerLine,
} from "./cash-workspace";

describe("kasa finans başlıkları", () => {
  it("banka ve kasa kayıtlarını ayrı tutar", () => {
    expect(movementMatches("bank", "bank", "in")).toBe(true);
    expect(movementMatches("bank", "cash", "in")).toBe(false);
    expect(movementMatches("cash", "cash", "out")).toBe(true);
  });
  it("çek ve senetleri birlikte gösterir", () => {
    expect(movementMatches("instruments", "check", "in")).toBe(true);
    expect(movementMatches("instruments", "note", "out")).toBe(true);
    expect(movementMatches("instruments", "bank", "in")).toBe(false);
  });
  it("giren ve çıkan kayıtları ayrı tutar", () => {
    expect(movementMatches("in", "bank", "in")).toBe(true);
    expect(movementMatches("in", "cash", "out")).toBe(false);
    expect(movementMatches("out", "note", "out")).toBe(true);
  });
  it("yeni gider başlıkları mevcutlara eklenir", () => {
    expect(expenseCategoryNames(["Sigorta", "Kira"])).toContain("Sigorta");
    expect(expenseCategoryNames(["Kira"]).filter((name) => name === "Kira")).toHaveLength(1);
  });
  it("düzenleme geçerli para tutarı ister", () => {
    expect(validCashAmount(100.25)).toBe(true);
    expect(validCashAmount(0)).toBe(false);
    expect(validCashAmount(100.251)).toBe(false);
  });
});

const ledger: LedgerLine[] = [
  {
    id: "a",
    created_at: "2026-02-25T10:00:00+03:00",
    direction: "in",
    amount: 1000,
  },
  {
    id: "b",
    created_at: "2026-03-01T10:00:00+03:00",
    direction: "in",
    amount: 500,
  },
  {
    id: "c",
    created_at: "2026-03-02T10:00:00+03:00",
    direction: "out",
    amount: 1800,
  },
  {
    id: "d",
    created_at: "2026-03-03T10:00:00+03:00",
    direction: "in",
    amount: 100,
    cancelled_at: "2026-03-04T10:00:00+03:00",
  },
];

describe("kasa defteri (giren / çıkan / yürüyen bakiye)", () => {
  it("girişi pozitif, çıkışı negatif sayar", () => {
    expect(signedAmount({ direction: "in", amount: "250.75" })).toBe(250.75);
    expect(signedAmount({ direction: "out", amount: 100 })).toBe(-100);
  });

  it("devreden bakiye başlangıç tarihinden önceki net toplamdır", () => {
    expect(carryBalance(ledger, "2026-03-01")).toBe(1000);
    expect(carryBalance(ledger, "2026-03-03")).toBe(-300);
    expect(carryBalance(ledger, "")).toBe(0);
  });

  it("iptal edilen hareketi devreden bakiyeye katmaz", () => {
    const lines: LedgerLine[] = [
      ...ledger,
      {
        id: "e",
        created_at: "2026-02-26T10:00:00+03:00",
        direction: "out",
        amount: 400,
        cancelled_at: "2026-02-27T10:00:00+03:00",
      },
    ];
    expect(carryBalance(lines, "2026-03-01")).toBe(1000);
  });

  it("dönem toplamlarını ve net farkı verir", () => {
    const period = ledger.filter((line) => movementDay(line.created_at) >= "2026-03-01");
    expect(periodTotals(period)).toEqual({ totalIn: 500, totalOut: 1800, net: -1300 });
  });

  it("yürüyen bakiyeyi devreden bakiye üzerinden eskiden yeniye hesaplar", () => {
    const opening = carryBalance(ledger, "2026-03-01");
    const period = ledger.filter((line) => movementDay(line.created_at) >= "2026-03-01");
    const runs = runningBalances(period, opening);

    expect(opening).toBe(1000);
    expect(runs.get("b")).toBe(1500);
    expect(runs.get("c")).toBe(-300);
    expect(runs.get("d")).toBeUndefined();
    expect(closingBalance(opening, periodTotals(period))).toBe(-300);
  });

  it("eksiye düşen bakiyeyi negatif döndürür", () => {
    const runs = runningBalances([{ id: "x", direction: "out", amount: 50 }], 0);
    expect(runs.get("x")).toBe(-50);
  });

  it("tablo varsayılan olarak eskiden yeniye (kronolojik) sıralanır", () => {
    const lines: LedgerLine[] = [
      { id: "c", created_at: "2026-03-02T10:00:00+03:00", direction: "in", amount: 1 },
      { id: "b", created_at: "2026-03-01T10:00:00+03:00", direction: "in", amount: 1 },
      { id: "a", created_at: "2026-03-01T10:00:00+03:00", direction: "in", amount: 1 },
    ];
    expect(sortLedgerLines(lines).map((line) => line.id)).toEqual(["a", "b", "c"]);
    expect(sortLedgerLines(lines, "asc").map((line) => line.id)).toEqual(["a", "b", "c"]);
  });

  it("yeniden eskiye sıralama eşit zamanda kimliğe göre sabittir", () => {
    const lines: LedgerLine[] = [
      { id: "b", created_at: "2026-03-01T10:00:00+03:00", direction: "in", amount: 1 },
      { id: "a", created_at: "2026-03-01T10:00:00+03:00", direction: "in", amount: 1 },
      { id: "c", created_at: "2026-03-02T10:00:00+03:00", direction: "in", amount: 1 },
    ];
    expect([...lines].sort(ledgerDescending).map((line) => line.id)).toEqual(["c", "b", "a"]);
    expect([...lines].sort(ledgerAscending).map((line) => line.id)).toEqual(["a", "b", "c"]);
    expect(sortLedgerLines(lines, "desc").map((line) => line.id)).toEqual(["c", "b", "a"]);
  });

  it("CSV ve yazdırma çıktısı her zaman eskiden yeniye sıralanır", () => {
    const shuffle: LedgerLine[] = [ledger[2]!, ledger[0]!, ledger[3]!, ledger[1]!];
    expect(chronologicalLines(shuffle).map((line) => line.id)).toEqual(["a", "b", "c", "d"]);
    expect(sortLedgerLines(shuffle, "desc").map((line) => line.id)).toEqual(["d", "c", "b", "a"]);
  });

  it("yeniden eskiye görünümde yürüyen bakiye kronolojik kalır", () => {
    const opening = carryBalance(ledger, "2026-03-01");
    const period = ledger.filter((line) => movementDay(line.created_at) >= "2026-03-01");
    const chronological = chronologicalLines(period);
    const display = sortLedgerLines(period, "desc");
    const runs = runningBalances(display, opening);
    const totals = periodTotals(period);

    expect(display.map((line) => line.id)).toEqual(["d", "c", "b"]);
    expect(runs.get("b")).toBe(1500);
    expect(runs.get("c")).toBe(-300);
    // En son tarihli satırın bakiyesi dönem sonu bakiye ile aynıdır.
    const lastWithRun = [...chronological].reverse().find((line) => runs.has(line.id));
    expect(lastWithRun?.id).toBe("c");
    expect(runs.get(lastWithRun!.id)).toBe(closingBalance(opening, totals));
  });

  it("devreden bakiye satırı kronolojik konumda, doğru sayfada görünür", () => {
    expect(showsCarryRow("asc", 0, 3)).toBe(true);
    expect(showsCarryRow("asc", 1, 3)).toBe(false);
    expect(showsCarryRow("desc", 2, 3)).toBe(true);
    expect(showsCarryRow("desc", 0, 3)).toBe(false);
    // Tek sayfada (ve boş listede) satır her zaman gösterilir.
    expect(showsCarryRow("asc", 0, 1)).toBe(true);
    expect(showsCarryRow("desc", 0, 1)).toBe(true);
    expect(showsCarryRow("asc", 0, 0)).toBe(true);
  });
});
