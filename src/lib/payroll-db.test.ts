import { describe, expect, it, vi } from "vitest";

/**
 * Supabase istemcisi testte ağa çıkmaz.
 *
 * `from(table).select().eq().order().range()` zinciri tabloya göre sahte satır
 * döndürür, `rpc` çağrıları kaydedilir. Böylece silme isteğinin parametreleri ve
 * ekstrenin iki tabloyu PARALEL okuduğu doğrulanabilir.
 */
const db = vi.hoisted(() => {
  const state = {
    tables: [] as string[],
    ranges: [] as [number, number][],
    rows: {} as Record<string, unknown[]>,
    inFlight: 0,
    maxInFlight: 0,
  };

  const from = (table: string) => {
    state.tables.push(table);
    const builder = {
      select: () => builder,
      eq: () => builder,
      order: () => builder,
      range: async (start: number, end: number) => {
        state.ranges.push([start, end]);
        state.inFlight += 1;
        state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
        // Gerçek ağ turunu taklit et: iki okuma aynı anda uçtaysa sayaç 2 olur.
        await new Promise((resolve) => setTimeout(resolve, 1));
        state.inFlight -= 1;
        return { data: state.rows[table] ?? [], error: null };
      },
    };
    return builder;
  };

  const rpc = vi.fn(async (_fn: string, _params: Record<string, unknown>) => ({
    data: null as unknown,
    error: null as { message: string } | null,
  }));

  return { state, from, rpc };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: db.from, rpc: db.rpc },
}));

import { deletePersonnel, listPersonnelLedger } from "./payroll-db";

describe("personel kartı silme isteği", () => {
  it("delete_personnel RPC'sini kart kimliğiyle çağırır", async () => {
    await deletePersonnel("card-1");

    expect(db.rpc).toHaveBeenCalledWith("delete_personnel", { _id: "card-1" });
  });

  it("sunucunun ret mesajını olduğu gibi kullanıcıya taşır", async () => {
    db.rpc.mockResolvedValueOnce({
      data: null,
      error: {
        message:
          "Aktif tahakkuk veya ödeme hareketi bulunan kayıt silinemez; önce hareketleri iptal edin veya kaydı Pasif yapın.",
      },
    });

    await expect(deletePersonnel("card-1")).rejects.toThrow(/Aktif tahakkuk veya ödeme hareketi/);
  });
});

describe("kişi ekstresi", () => {
  it("tahakkuk ve hareketleri tek turda paralel okur", async () => {
    db.state.rows = {
      personnel_accruals: [{ id: "a1" }],
      personnel_movements: [{ id: "m1" }],
    };
    db.state.tables.length = 0;
    db.state.ranges.length = 0;
    db.state.maxInFlight = 0;

    const ledger = await listPersonnelLedger("p1");

    expect(db.state.tables.sort()).toEqual(["personnel_accruals", "personnel_movements"]);
    // İki okuma aynı anda uçtadır: ardışık iki tur beklenmez.
    expect(db.state.maxInFlight).toBe(2);
    expect(db.state.ranges).toEqual([
      [0, 499],
      [0, 499],
    ]);
    expect(ledger).toEqual({ accruals: [{ id: "a1" }], movements: [{ id: "m1" }] });
  });
});
