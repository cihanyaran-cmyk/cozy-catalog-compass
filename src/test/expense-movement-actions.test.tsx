import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExpenseMovementActions } from "@/components/app/ExpenseMovementActions";
import { PAYROLL_CASH_LOCK_NOTE } from "@/lib/payroll";

type RpcCall = { name: string; args: Record<string, unknown> };
type FakeQuery = {
  eq: () => FakeQuery;
  is: () => FakeQuery;
  order: () => Promise<{ data: unknown[]; error: null }>;
  maybeSingle: () => Promise<{ data: unknown; error: null }>;
};

/** Kasa hareketi ve RPC çağrılarının tutulduğu sahte Supabase. */
const store = vi.hoisted(() => ({
  movement: {
    id: "m-1",
    account_id: "acc-1",
    direction: "out",
    category: "Kira",
    amount: 1500,
    description: "Ocak kirası",
    created_at: "2026-01-15T09:00:00.000Z",
    cancelled_at: null as string | null,
    ref_type: null as string | null,
    supplier_id: null as string | null,
    due_date: null as string | null,
    document_no: null as string | null,
  },
  calls: [] as RpcCall[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const accounts = [{ id: "acc-1", name: "Merkez Kasa", kind: "cash", active: true, balance: 0 }];
  return {
    supabase: {
      from: (table: string) => ({
        select: () => {
          const query: FakeQuery = {
            eq: () => query,
            is: () => query,
            order: async () => ({ data: table === "cash_accounts" ? accounts : [], error: null }),
            maybeSingle: async () => ({ data: store.movement, error: null }),
          };
          return query;
        },
      }),
      rpc: async (name: string, args: Record<string, unknown>) => {
        store.calls.push({ name, args });
        return { data: null, error: null };
      },
    },
  };
});

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    session: null,
    loading: false,
    roles: ["accounting"],
    fullName: "Muhasebe",
    hasRole: (role: string) => role === "accounting",
    signOut: async () => {},
  }),
}));

const renderActions = (refType: string | null = null) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ExpenseMovementActions movementId="m-1" refType={refType} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  store.calls = [];
  store.movement.cancelled_at = null;
  store.movement.ref_type = null;
});

describe("gider fişi işlem düğmeleri", () => {
  it("bordro satırında düzenleme ve silmeyi kilitler", () => {
    renderActions("personnel_payment");

    const edit = screen.getByRole("button", { name: "Düzenle" });
    const remove = screen.getByRole("button", { name: "Sil" });
    expect(edit).toBeDisabled();
    expect(remove).toBeDisabled();
    expect(edit).toHaveAttribute("title", PAYROLL_CASH_LOCK_NOTE);
    expect(store.calls).toEqual([]);
  });

  it("düzenlemede formdaki tutarı ve açıklamayı kaydeder", async () => {
    renderActions();

    fireEvent.click(screen.getByRole("button", { name: "Düzenle" }));
    const dialog = await screen.findByRole("dialog");
    const amount = await within(dialog).findByLabelText("Tutar (₺)");
    expect(amount).toHaveValue(1500);
    expect(within(dialog).getByLabelText("Tarih")).toHaveValue("2026-01-15");

    fireEvent.change(amount, { target: { value: "1750.5" } });
    fireEvent.change(within(dialog).getByLabelText("Açıklama"), {
      target: { value: "Zamlı kira" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Güncelle" }));

    await waitFor(() => expect(store.calls).toHaveLength(1));
    expect(store.calls[0]?.name).toBe("revise_cash_movement");
    expect(store.calls[0]?.args).toMatchObject({
      _id: "m-1",
      _account: "acc-1",
      _direction: "out",
      _amount: 1750.5,
      _category: "Kira",
      _description: "Zamlı kira",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("tarih değiştiyse hareketin gününü ayrıca günceller", async () => {
    renderActions();

    fireEvent.click(screen.getByRole("button", { name: "Düzenle" }));
    const dialog = await screen.findByRole("dialog");
    const date = await within(dialog).findByLabelText("Tarih");
    fireEvent.change(date, { target: { value: "2026-02-03" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Güncelle" }));

    await waitFor(() => expect(store.calls).toHaveLength(2));
    expect(store.calls.map((call) => call.name)).toEqual([
      "revise_cash_movement",
      "set_cash_movement_date",
    ]);
    expect(store.calls[1]?.args).toMatchObject({ _id: "m-1", _date: "2026-02-03" });
  });

  it("onaydan sonra fişi iptal eder", async () => {
    renderActions();

    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/arşivlenecek/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Sil" }));

    await waitFor(() => expect(store.calls).toHaveLength(1));
    expect(store.calls[0]?.name).toBe("revise_cash_movement");
    expect(store.calls[0]?.args).toMatchObject({
      _id: "m-1",
      _amount: 1500,
      _category: "Kira",
      _description: "Ocak kirası",
      _cancel: true,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
