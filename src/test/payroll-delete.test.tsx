import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PayrollWorkspace } from "@/components/app/PayrollWorkspace";
import type { AccrualRecord, MovementRecord, PersonnelRecord } from "@/lib/payroll-db";

/** Personel/ortak ekranının sahte veri kaynağı: ağ ve Supabase yok. */
const store = vi.hoisted(() => ({
  rows: [] as PersonnelRecord[],
  accruals: [] as AccrualRecord[],
  movements: [] as MovementRecord[],
  deleted: [] as string[],
}));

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

vi.mock("@/lib/payroll-db", () => ({
  // Silinen kart sonraki okumalarda dönmez (sunucu davranışı).
  listPersonnel: async () => {
    const rows = store.rows.filter((row) => !store.deleted.includes(row.id));
    return { rows, count: rows.length };
  },
  listPersonnelLedger: async () => ({ accruals: store.accruals, movements: store.movements }),
  listCashAccounts: async () => [],
  listProfiles: async () => [],
  cancelPersonnelAccrual: async () => null,
  cancelPersonnelMovement: async () => null,
  deletePersonnel: async (id: string) => {
    store.deleted.push(id);
    return null;
  },
}));

const card: PersonnelRecord = {
  id: "p1",
  kind: "staff",
  code: "PRS-001",
  full_name: "Ahmet Yılmaz",
  phone: null,
  profile_id: null,
  monthly_amount: 0,
  profit_share: 0,
  started_at: null,
  ended_at: null,
  active: true,
  notes: null,
  balance: 0,
};

const renderWorkspace = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PayrollWorkspace scope="staff" />
    </QueryClientProvider>,
  );

beforeEach(() => {
  store.rows = [{ ...card }];
  store.accruals = [];
  store.movements = [];
  store.deleted = [];
});

describe("personel kartı silme düğmesi", () => {
  it("onaydan sonra kartı siler ve listeden kaldırır", async () => {
    renderWorkspace();

    // Kart otomatik seçilir: "Sil" düğmesi kartın altında, düzenlemenin yanındadır.
    fireEvent.click(await screen.findByRole("button", { name: "Sil" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/kalıcı olarak silinir/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Sil" }));

    await waitFor(() => expect(store.deleted).toEqual(["p1"]));
    await waitFor(() => expect(screen.queryByText("Ahmet Yılmaz")).not.toBeInTheDocument());
    expect(await screen.findByText("Kayıt bulunamadı.")).toBeInTheDocument();
  });

  it("aktif tahakkuku olan kartta silmeyi engeller", async () => {
    store.accruals = [
      {
        id: "a1",
        personnel_id: "p1",
        period_start: "2026-03-01",
        entry_kind: "salary",
        amount: 10000,
        description: "Mart maaşı",
        created_at: "2026-03-31T09:00:00+03:00",
        cancelled_at: null,
      },
    ];
    renderWorkspace();

    fireEvent.click(await screen.findByRole("button", { name: "Sil" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/Aktif tahakkuk veya ödeme hareketi/)).toBeInTheDocument();
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Sil" })).toBeDisabled(),
    );
    expect(store.deleted).toEqual([]);
  });
});
