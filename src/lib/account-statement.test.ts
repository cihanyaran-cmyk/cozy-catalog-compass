import { describe, expect, it } from "vitest";
import {
  buildAccountStatement,
  sortStatementRows,
  statementTransferFor,
  type StatementAccount,
  type StatementMovement,
  type StatementTransfer,
} from "./account-statement";

const accounts: StatementAccount[] = [
  { id: "kasa", name: "Merkez Kasa", kind: "cash", balance: 400 },
  { id: "banka", name: "Ziraat Bankası", kind: "bank", balance: 600 },
];
const names = new Map<string, string>([
  ["cash:kasa", "Merkez Kasa"],
  ["cash:banka", "Ziraat Bankası"],
  ["customer:c-1", "Ali Veli"],
]);

const depositId = "1a2b3c4d-1111-4222-8333-444455556666";
const deposit: StatementTransfer = {
  id: depositId,
  source_kind: "cash",
  source_id: "kasa",
  target_kind: "cash",
  target_id: "banka",
  description: "Kasadan bankaya",
};

describe("hesap ekstresi", () => {
  it("virman satırında karşı hesap adını yazar", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      transfers: [deposit],
      names,
      movements: [
        {
          id: "m1",
          account_id: "kasa",
          direction: "in",
          amount: 1000,
          category: "Tahsilat",
          created_at: "2026-03-01T09:00:00+03:00",
        },
        {
          id: "m2",
          account_id: "kasa",
          direction: "out",
          amount: 600,
          category: "Virman",
          description: "Virman " + depositId + " — Kasadan bankaya",
          ref_type: "virman_internal",
          ref_id: depositId,
          created_at: "2026-03-01T10:00:00+03:00",
        },
      ],
      currentBalance: 400,
    });

    expect(statement.rows.map((row) => row.title)).toEqual([
      "Müşteri tahsilatı",
      "Bankaya Para Yatırma (Ziraat Bankası)",
    ]);
    expect(statement.rows[1]?.description).toBe("Kasadan bankaya");
    expect(statement.rows[1]?.counterpart).toBe("Ziraat Bankası");
    expect(statement.rows[0]?.counterpart).toBe("");
    expect(statement.rows[1]?.isTransfer).toBe(true);
    expect(statement.opening).toBe(0);
    expect(statement.closing).toBe(400);
  });

  it("hedef hesapta gelen virmanı kaynak hesabıyla adlandırır", () => {
    const statement = buildAccountStatement({
      accountId: "banka",
      accounts,
      transfers: [deposit],
      names,
      movements: [
        {
          id: "m3",
          account_id: "banka",
          direction: "in",
          amount: 600,
          category: "Virman",
          description: "Virman " + depositId + " — Kasadan bankaya",
          ref_type: "virman_internal",
          ref_id: depositId,
          created_at: "2026-03-01T10:00:00+03:00",
        },
      ],
      currentBalance: 600,
    });

    expect(statement.rows[0]?.title).toBe("Kasadan Gelen (Merkez Kasa)");
    expect(statement.closing).toBe(600);
  });

  it("aralık öncesi hareketler devreden bakiye olur", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      from: "2026-03-01",
      movements: [
        {
          id: "a",
          account_id: "kasa",
          direction: "in",
          amount: 1000,
          category: "Tahsilat",
          created_at: "2026-02-25T10:00:00+03:00",
        },
        {
          id: "b",
          account_id: "kasa",
          direction: "in",
          amount: 500,
          category: "Kira",
          created_at: "2026-03-01T10:00:00+03:00",
        },
        {
          id: "c",
          account_id: "kasa",
          direction: "out",
          amount: 100,
          category: "Yakıt",
          created_at: "2026-03-02T10:00:00+03:00",
        },
      ],
      currentBalance: 1400,
    });

    expect(statement.opening).toBe(1000);
    expect(statement.rows).toHaveLength(2);
    expect(statement.totalIn).toBe(500);
    expect(statement.totalOut).toBe(100);
    expect(statement.closing).toBe(1400);
  });

  it("üst tarih sınırından sonraki hareketleri listelemez", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      to: "2026-03-01",
      movements: [
        {
          id: "a",
          account_id: "kasa",
          direction: "in",
          amount: 500,
          category: "Kira",
          created_at: "2026-03-01T10:00:00+03:00",
        },
        {
          id: "b",
          account_id: "kasa",
          direction: "out",
          amount: 100,
          category: "Yakıt",
          created_at: "2026-03-05T10:00:00+03:00",
        },
      ],
      currentBalance: 400,
    });

    expect(statement.rows).toHaveLength(1);
    expect(statement.closing).toBe(500);
  });

  it("iptal edilen hareketleri ve başka hesabı saymaz", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      movements: [
        {
          id: "a",
          account_id: "kasa",
          direction: "in",
          amount: 500,
          category: "Kira",
          created_at: "2026-03-01T10:00:00+03:00",
        },
        {
          id: "b",
          account_id: "kasa",
          direction: "in",
          amount: 900,
          category: "Kira",
          created_at: "2026-03-01T11:00:00+03:00",
          cancelled_at: "2026-03-02T10:00:00+03:00",
        },
        {
          id: "c",
          account_id: "banka",
          direction: "in",
          amount: 700,
          category: "Kira",
          created_at: "2026-03-01T12:00:00+03:00",
        },
      ],
      currentBalance: 500,
    });

    expect(statement.rows).toHaveLength(1);
    expect(statement.closing).toBe(500);
  });

  it("bakiye farkını devreden bakiye ile kapatır", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      movements: [
        {
          id: "a",
          account_id: "kasa",
          direction: "in",
          amount: 500,
          category: "Kira",
          created_at: "2026-03-01T10:00:00+03:00",
        },
      ],
      currentBalance: 750,
    });

    expect(statement.opening).toBe(250);
    expect(statement.closing).toBe(750);
  });

  it("eski kayıtlarda virmanı açıklamadaki kimlikten bulur", () => {
    const transfer: StatementTransfer = {
      id: "5f1d1a3e-1c2b-4a5d-8e9f-0a1b2c3d4e5f",
      source_kind: "cash",
      source_id: "kasa",
      target_kind: "customer",
      target_id: "c-1",
    };
    const movement: StatementMovement = {
      id: "m1",
      account_id: "kasa",
      direction: "out",
      amount: 100,
      category: "Virman",
      description: "Virman 5f1d1a3e-1c2b-4a5d-8e9f-0a1b2c3d4e5f — Avans",
      created_at: "2026-03-01T10:00:00+03:00",
    };

    expect(statementTransferFor(movement, new Map([[String(transfer.id), transfer]]))).toEqual(
      transfer,
    );

    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      transfers: [transfer],
      names,
      movements: [movement],
      currentBalance: -100,
    });
    expect(statement.rows[0]?.title).toBe("Müşteriye Virman (Ali Veli)");
    expect(statement.rows[0]?.description).toBe("Avans");
  });

  it("güncel bakiye yokken hareket toplamıyla çalışır", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      movements: [
        {
          id: "a",
          account_id: "kasa",
          direction: "in",
          amount: 500,
          category: "Kira",
          created_at: "2026-03-01T10:00:00+03:00",
        },
        {
          id: "b",
          account_id: "kasa",
          direction: "out",
          amount: 200,
          category: "Yakıt",
          created_at: "2026-03-02T10:00:00+03:00",
        },
      ],
      currentBalance: null,
    });

    expect(statement.opening).toBe(0);
    expect(statement.rows.map((row) => row.run)).toEqual([500, 300]);
    expect(statement.closing).toBe(300);
  });

  it("satırlar varsayılan olarak eskiden yeniye gelir ve dönem sonu bakiye son satırla eşittir", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      movements: [
        {
          id: "c",
          account_id: "kasa",
          direction: "out",
          amount: 100,
          category: "Yakıt",
          created_at: "2026-03-03T10:00:00+03:00",
        },
        {
          id: "a",
          account_id: "kasa",
          direction: "in",
          amount: 1000,
          category: "Tahsilat",
          created_at: "2026-03-01T09:00:00+03:00",
        },
        {
          id: "b",
          account_id: "kasa",
          direction: "out",
          amount: 400,
          category: "Kira",
          created_at: "2026-03-02T10:00:00+03:00",
        },
      ],
      currentBalance: 500,
    });

    expect(statement.rows.map((row) => row.id)).toEqual(["a", "b", "c"]);
    expect(statement.rows.map((row) => row.run)).toEqual([1000, 600, 500]);
    expect(statement.rows[statement.rows.length - 1]?.run).toBe(statement.closing);
    expect(sortStatementRows(statement.rows).map((row) => row.id)).toEqual(["a", "b", "c"]);
  });

  it("yeniden eskiye görünümde yürüyen bakiye değerleri korunur", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      movements: [
        {
          id: "a",
          account_id: "kasa",
          direction: "in",
          amount: 1000,
          category: "Tahsilat",
          created_at: "2026-03-01T09:00:00+03:00",
        },
        {
          id: "b",
          account_id: "kasa",
          direction: "out",
          amount: 400,
          category: "Kira",
          created_at: "2026-03-02T10:00:00+03:00",
        },
        {
          id: "c",
          account_id: "kasa",
          direction: "out",
          amount: 100,
          category: "Yakıt",
          created_at: "2026-03-03T10:00:00+03:00",
        },
      ],
      currentBalance: 500,
    });
    const reversed = sortStatementRows(statement.rows, "desc");

    expect(reversed.map((row) => row.id)).toEqual(["c", "b", "a"]);
    expect(reversed.map((row) => row.run)).toEqual([500, 600, 1000]);
    expect(reversed[0]?.run).toBe(statement.closing);
    // Excel / yazdırma için kronolojik sıra ayrıca üretilir.
    expect(sortStatementRows(statement.rows, "asc").map((row) => row.id)).toEqual(["a", "b", "c"]);
  });

  it("cari hareketlerinin başlık ve açıklamasını standart ada çevirir", () => {
    const statement = buildAccountStatement({
      accountId: "kasa",
      accounts,
      names,
      movements: [
        {
          id: "eski-tahsilat",
          account_id: "kasa",
          direction: "in",
          amount: 1000,
          category: "Tahsilat",
          description: "Tahsilat — Ali Veli",
          created_at: "2026-03-01T09:00:00+03:00",
        },
        {
          id: "tedarikci-odemesi",
          account_id: "kasa",
          direction: "out",
          amount: 400,
          category: "Tedarikçi ödemesi",
          description: "Ödeme — Öz Ahşap",
          created_at: "2026-03-01T10:00:00+03:00",
        },
        {
          id: "kira",
          account_id: "kasa",
          direction: "out",
          amount: 600,
          category: "Kira",
          description: "Ödeme — Ocak kirası",
          created_at: "2026-03-01T11:00:00+03:00",
        },
      ],
      currentBalance: 0,
    });

    expect(statement.rows.map((row) => row.title)).toEqual([
      "Müşteri tahsilatı",
      "Tedarikçi ödemesi",
      "Kira",
    ]);
    // Tahsilat / ödeme açıklamaları standart ada çevrilir; gider metni olduğu gibi kalır.
    expect(statement.rows.map((row) => row.description)).toEqual([
      "Müşteri tahsilatı — Ali Veli",
      "Tedarikçi ödemesi — Öz Ahşap",
      "Ödeme — Ocak kirası",
    ]);
  });
});
