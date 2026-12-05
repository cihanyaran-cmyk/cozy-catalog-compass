import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CustomerFinanceEntryButton } from "@/components/app/CustomerFinanceEntryButton";

type RpcCall = { name: string; args: Record<string, unknown> };
type InsertCall = { table: string; values: Record<string, unknown> };
type FakeQuery = {
  eq: () => FakeQuery;
  is: () => FakeQuery;
  order: () => Promise<{ data: unknown[]; error: null }>;
};

/**
 * Müşteri cari ekstresindeki “Finansal İşlem Ekle” penceresi: varsayılan işlem
 * **Giriş / Tahsilat** ve ekranda gösterilen başlık **Müşteri tahsilatı** olmalı
 * (veritabanı başlığı `Tahsilat`), kilitli cari her modda korunmalı ve tahsilat
 * kasa / banka hesabıyla birlikte tek role-checked yoldan (`payments` insert +
 * `payment_to_cash`) yazılmalıdır.
 */
const store = vi.hoisted(() => ({
  accounts: [
    { id: "acc-cash", name: "Merkez Kasa", kind: "cash", active: true, balance: 0 },
    { id: "acc-bank", name: "Ziraat Bankası", kind: "bank", active: true, balance: 0 },
  ],
  customers: [{ id: "cus-1", full_name: "ABC Mobilya", active: true }],
  categories: [] as { name: string }[],
  rpcs: [] as RpcCall[],
  inserts: [] as InsertCall[],
  roles: ["accounting"] as string[],
}));

const listOf = (table: string) => {
  if (table === "cash_accounts") return store.accounts;
  if (table === "customers") return store.customers;
  if (table === "expense_categories") return store.categories;
  return [];
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        const query: FakeQuery = {
          eq: () => query,
          is: () => query,
          order: async () => ({ data: listOf(table), error: null }),
        };
        return query;
      },
      insert: (values: Record<string, unknown>) => {
        store.inserts.push({ table, values });
        return {
          select: () => ({ single: async () => ({ data: { id: "pay-new" }, error: null }) }),
        };
      },
    }),
    rpc: async (name: string, args: Record<string, unknown>) => {
      store.rpcs.push({ name, args });
      return { data: "tr-1", error: null };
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
      <CustomerFinanceEntryButton customerId="cus-1" customerName="ABC Mobilya" />
    </QueryClientProvider>,
  );

/** Pencereyi açar, hesap listesinin yüklenmesini bekler. */
const openEntry = async () => {
  renderButton();
  fireEvent.click(screen.getByRole("button", { name: /Hareket ekle/ }));
  const dialog = await screen.findByRole("dialog");
  await waitFor(() =>
    expect(
      within(dialog).getByRole("combobox", { name: "Kasa / Banka Hesabı" }),
    ).toBeInTheDocument(),
  );
  return dialog;
};

/** Kasa / banka hesabını seçer (AccountSearch açılır listesi). */
const pickAccount = async (dialog: HTMLElement, title: string, label: string) => {
  fireEvent.click(within(dialog).getByRole("combobox", { name: title }));
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(label) }));
};

beforeEach(() => {
  store.rpcs = [];
  store.inserts = [];
  store.categories = [];
  store.roles = ["accounting"];
});

describe("cari ekstresinden finansal işlem ekleme", () => {
  it("varsayılan olarak giriş / tahsilat ve Müşteri tahsilatı başlığıyla açılır", async () => {
    const dialog = await openEntry();

    expect(document.getElementById("finance-mode")).toHaveTextContent(
      "Giriş / Tahsilat / Gelen Havale",
    );
    // Veritabanı başlığı `Tahsilat`; ekranda tedarikçi ödemesiyle simetrik ad görünür.
    expect(within(dialog).getByRole("combobox", { name: "Başlık / Kategori" })).toHaveTextContent(
      "Müşteri tahsilatı",
    );
    // Açıklama standart metinle açılır; kullanıcı yazarsa kendi metni kaydedilir.
    expect(within(dialog).getByLabelText("Açıklama")).toHaveValue(
      "Müşteri tahsilatı — ABC Mobilya",
    );
    // Kilitli cari pencere açılır açılmaz görünür ve değiştirilemez.
    const customer = within(dialog).getByRole("combobox", { name: "Müşteri" });
    expect(customer).toHaveTextContent("ABC Mobilya");
    expect(customer).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Kaydet" })).toBeInTheDocument();
  });

  it("tahsilatı seçilen hesaba yazar, kasa satırını trigger oluşturur", async () => {
    const dialog = await openEntry();
    await pickAccount(dialog, "Kasa / Banka Hesabı", "Merkez Kasa");
    fireEvent.change(within(dialog).getByLabelText("Tutar (₺)"), { target: { value: "250" } });
    fireEvent.change(within(dialog).getByLabelText("Açıklama"), { target: { value: "Elden" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));

    await waitFor(() => expect(store.inserts).toHaveLength(1));
    expect(store.inserts[0]).toMatchObject({
      table: "payments",
      values: {
        customer_id: "cus-1",
        account_id: "acc-cash",
        amount: 250,
        method: "cash",
        note: "Elden",
      },
    });
    // Kasa satırı ayrıca yazılmaz: `payment_to_cash` trigger'ı oluşturur.
    expect(store.inserts.filter((row) => row.table === "cash_movements")).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("açıklama değiştirilmezse standart metni kaydeder", async () => {
    const dialog = await openEntry();
    await pickAccount(dialog, "Kasa / Banka Hesabı", "Merkez Kasa");
    fireEvent.change(within(dialog).getByLabelText("Tutar (₺)"), { target: { value: "250" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));

    await waitFor(() => expect(store.inserts).toHaveLength(1));
    expect(store.inserts[0]).toMatchObject({
      table: "payments",
      values: { customer_id: "cus-1", note: "Müşteri tahsilatı — ABC Mobilya" },
    });
  });

  it("gidere geçerken kilitli cariyi korur ve tahsilat başlığını taşımaz", async () => {
    const dialog = await openEntry();
    const mode = document.getElementById("finance-mode") as HTMLElement;
    // Radix Select jsdom'da işaretçi olayıyla açılmaz; klavyeyle (Enter) açılır.
    fireEvent.keyDown(mode, { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Gider (Masraf)" }));

    await waitFor(() =>
      expect(document.getElementById("finance-mode")).toHaveTextContent("Gider (Masraf)"),
    );
    // Cari kilitli kalır: gider aynı müşteriye tahakkuk eder.
    const customer = within(dialog).getByRole("combobox", { name: "Müşteri" });
    expect(customer).toHaveTextContent("ABC Mobilya");
    expect(customer).toBeDisabled();
    expect(within(dialog).getByRole("combobox", { name: "Cari türü" })).toHaveTextContent(
      "Müşteri",
    );
    // Tahsilat bir gider başlığı değildir: nötr başlık seçilir, kullanıcı değiştirebilir.
    const category = within(dialog).getByRole("combobox", { name: "Başlık / Kategori" });
    expect(category).toHaveTextContent("Diğer");
    expect(category).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Gideri Kaydet" })).toBeInTheDocument();
  });
});
