import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentEditButton } from "@/components/app/PaymentEditButton";

type RpcCall = { name: string; args: Record<string, unknown> };
type InsertCall = { table: string; values: Record<string, unknown> };
type FakeQuery = {
  eq: () => FakeQuery;
  is: () => FakeQuery;
  limit: () => Promise<{ data: unknown[]; error: null }>;
  order: () => Promise<{ data: unknown[]; error: null }>;
  maybeSingle: () => Promise<{ data: unknown; error: null }>;
};

/**
 * Cari ekstresindeki “Tahsilatı Düzenle” penceresi: hesap / tarih / tutar /
 * açıklama gerçek kayıttan ön doldurulmalı, kaydetmede bağlı kasa hareketi
 * düzeltilmeli ve gün değiştiyse tarih `revise_payment` ile taşınmalıdır.
 * Eski akışla (cari kaydına bağlanmadan) yazılmış kasa satırı da aynı işlemde
 * iptal edilmelidir; aksi halde tahsilat kasa bakiyesinde iki kez kalır.
 */
const store = vi.hoisted(() => ({
  payment: {
    customer_id: "cus-1",
    account_id: "acc-bank",
    amount: 2500,
    method: "transfer",
    note: "Merkez Bank havalesi",
    created_at: "2026-02-10T08:30:00.000Z",
    sale_id: null,
  } as Record<string, unknown> | null,
  movement: {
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
  } as Record<string, unknown> | null,
  legacy: null as Record<string, unknown> | null,
  cashLookups: 0,
  accounts: [
    { id: "acc-bank", name: "Ziraat Bankası", kind: "bank", active: true, balance: 0 },
    { id: "acc-cash", name: "Merkez Kasa", kind: "cash", active: true, balance: 0 },
  ],
  customers: [{ id: "cus-1", full_name: "ABC Mobilya", active: true }],
  suppliers: [] as Record<string, unknown>[],
  rpcs: [] as RpcCall[],
  inserts: [] as InsertCall[],
  roles: ["accounting"] as string[],
}));

/** Kasa hareketi okumaları: ilk arama bağlı hareket, sonrakiler eski satır. */
const cashRows = () => {
  store.cashLookups += 1;
  if (store.cashLookups === 1) return store.movement ? [store.movement] : [];
  return store.legacy ? [store.legacy] : [];
};

const listOf = (table: string) => {
  if (table === "cash_accounts") return store.accounts;
  if (table === "customers") return store.customers;
  if (table === "suppliers") return store.suppliers;
  return [];
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        const query: FakeQuery = {
          eq: () => query,
          is: () => query,
          limit: async () => ({ data: table === "cash_movements" ? cashRows() : [], error: null }),
          order: async () => ({ data: listOf(table), error: null }),
          maybeSingle: async () => ({
            data: table === "payments" ? store.payment : null,
            error: null,
          }),
        };
        return query;
      },
      insert: (values: Record<string, unknown>) => {
        store.inserts.push({ table, values });
        return {
          select: () => ({ single: async () => ({ data: { id: "new-1" }, error: null }) }),
        };
      },
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      store.rpcs.push({ name, args });
      return { data: null, error: null };
    },
  },
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    session: null,
    loading: false,
    roles: store.roles,
    fullName: "Muhasebe",
    hasRole: (role: string) => store.roles.includes(role),
    signOut: async () => {},
  }),
}));

const renderButton = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PaymentEditButton
        kind="customer"
        id="pay-1"
        amount={2500}
        createdAt="2026-02-10T08:30:00.000Z"
      />
    </QueryClientProvider>,
  );

/** Düzenleme penceresini açar ve verilerin okunmasını bekler. */
const openDialog = async () => {
  renderButton();
  fireEvent.click(screen.getByRole("button", { name: "Düzenle / sil" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByLabelText("Tutar (₺)");
  return dialog;
};

beforeEach(() => {
  store.payment = {
    customer_id: "cus-1",
    account_id: "acc-bank",
    amount: 2500,
    method: "transfer",
    note: "Merkez Bank havalesi",
    created_at: "2026-02-10T08:30:00.000Z",
    sale_id: null,
  };
  store.movement = {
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
  store.legacy = null;
  store.cashLookups = 0;
  store.rpcs = [];
  store.inserts = [];
  store.roles = ["accounting"];
});

describe("tahsilatı düzenle penceresi", () => {
  it("hesap, tarih, tutar ve açıklamayı kayıttan ön doldurur", async () => {
    const dialog = await openDialog();

    expect(within(dialog).getByLabelText("Tutar (₺)")).toHaveValue(2500);
    expect(within(dialog).getByLabelText("Tarih")).toHaveValue("2026-02-10");
    expect(within(dialog).getByLabelText("Açıklama")).toHaveValue("Merkez Bank havalesi");
    expect(within(dialog).getByRole("combobox", { name: "Kasa / Banka Hesabı" })).toHaveTextContent(
      "Ziraat Bankası",
    );
    expect(within(dialog).getByRole("combobox", { name: "Müşteri" })).toHaveTextContent(
      "ABC Mobilya",
    );
    // Başlık cari kaydından çözülür: pencere her açılışta “Müşteri tahsilatı” yazar.
    expect(within(dialog).getByRole("combobox", { name: "Başlık / Kategori" })).toHaveTextContent(
      "Müşteri tahsilatı",
    );
    expect(within(dialog).getByRole("button", { name: "Güncelle" })).toBeInTheDocument();
  });

  it("tutar ve açıklama değişince bağlı kasa hareketini düzeltir", async () => {
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("Tutar (₺)"), { target: { value: "2700" } });
    fireEvent.change(within(dialog).getByLabelText("Açıklama"), {
      target: { value: "Havale güncellendi" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Güncelle" }));

    await waitFor(() => expect(store.rpcs).toHaveLength(1));
    expect(store.rpcs[0]).toMatchObject({
      name: "revise_cash_movement",
      args: {
        _id: "move-1",
        _account: "acc-bank",
        _direction: "in",
        _amount: 2700,
        _category: "Tahsilat",
        _description: "Havale güncellendi",
      },
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("eski Tahsilat açıklamasını standart ada çevirerek gösterir ve kaydeder", async () => {
    store.payment = {
      customer_id: "cus-1",
      account_id: "acc-bank",
      amount: 2500,
      method: "transfer",
      note: "Tahsilat — Merkez Bank",
      created_at: "2026-02-10T08:30:00.000Z",
      sale_id: null,
    };

    const dialog = await openDialog();
    expect(within(dialog).getByLabelText("Açıklama")).toHaveValue(
      "Müşteri tahsilatı — Merkez Bank",
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Güncelle" }));

    await waitFor(() => expect(store.rpcs).toHaveLength(1));
    expect(store.rpcs[0]?.args).toMatchObject({
      _id: "move-1",
      _category: "Tahsilat",
      _description: "Müşteri tahsilatı — Merkez Bank",
    });
  });

  it("gün değişirse tarihi revise_payment ile taşır", async () => {
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByLabelText("Tarih"), { target: { value: "2026-03-02" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Güncelle" }));

    await waitFor(() => expect(store.rpcs).toHaveLength(2));
    expect(store.rpcs.map((call) => call.name)).toEqual(["revise_cash_movement", "revise_payment"]);
    expect(store.rpcs[1]?.args).toMatchObject({
      _kind: "customer",
      _id: "pay-1",
      _amount: 2500,
      _date: "2026-03-02",
    });
  });

  it("cari kaydına bağlanmamış eski kasa satırını iptal edip yeniden yazar", async () => {
    store.payment = {
      customer_id: "cus-1",
      account_id: null,
      amount: 1200,
      method: "cash",
      note: null,
      created_at: "2026-02-01T10:00:00.000Z",
      sale_id: null,
    };
    store.movement = null;
    store.legacy = {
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

    const dialog = await openDialog();
    const account = within(dialog).getByRole("combobox", { name: "Kasa / Banka Hesabı" });
    await waitFor(() => expect(account).toHaveTextContent("Merkez Kasa"));
    expect(within(dialog).getByLabelText("Tutar (₺)")).toHaveValue(1200);
    expect(within(dialog).getByLabelText("Tarih")).toHaveValue("2026-02-01");
    expect(await within(dialog).findByText(/eski akışla kaydedilmiş/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Güncelle" }));

    await waitFor(() => expect(store.inserts).toHaveLength(1));
    const names = store.rpcs.map((call) => call.name);
    expect(names.slice(0, 2)).toEqual(["revise_cash_movement", "cancel_payment"]);
    expect(store.rpcs[0]?.args).toMatchObject({
      _id: "move-legacy",
      _cancel: true,
      _description: "Tahsilat — elden",
    });
    expect(store.rpcs[1]?.args).toMatchObject({ _kind: "customer", _id: "pay-1" });
    // Yeni kayıt role-checked yoldan yazılır: hesap ve tutar gerçek değerlerdir.
    expect(store.inserts[0]).toMatchObject({
      table: "payments",
      values: { customer_id: "cus-1", account_id: "acc-cash", amount: 1200, method: "cash" },
    });
    expect(names).toContain("set_payment_entry_date");
  });
});
