import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExpenseReport } from "@/components/app/ExpenseReport";
import { FALLBACK_CATEGORY } from "@/lib/finance-entry";
import { todayISO } from "@/lib/finance";

/**
 * İşletme gideri raporu sayfasının sınır durumları: kasa hareketleri eksik /
 * bozuk alanlarla (tarihsiz, hesapsız, tutarsız, başlıksız) geldiğinde fiş
 * listesi ve kategori dağılımı çökmemeli, okunabilir bir yedek değer
 * göstermelidir. Eskiden `null` tarih `RangeError: Invalid time value`
 * hatasıyla sayfayı tamamen düşürüyordu.
 */
const store = vi.hoisted(() => ({
  movements: [] as Record<string, unknown>[],
  transfers: [] as Record<string, unknown>[],
  payments: [] as Record<string, unknown>[],
  adjustments: [] as Record<string, unknown>[],
  calls: [] as string[],
  roles: ["accounting"] as string[],
}));

type FakeResult = { data: unknown[]; error: null };
type FakeQuery = {
  eq: () => FakeQuery;
  is: () => FakeQuery;
  like: () => FakeQuery;
  gte: () => FakeQuery;
  lt: () => FakeQuery;
  order: () => FakeQuery;
  limit: () => Promise<FakeResult>;
  range: () => Promise<FakeResult>;
};

/** Tabloya göre sahte satırlar: kasa fişleri, cari giderleri ve virmanlar ayrı okunur. */
const rowsOf = (table: string) => {
  if (table === "cash_movements") return store.movements;
  if (table === "payments") return store.payments;
  if (table === "supplier_balance_adjustments") return store.adjustments;
  return [];
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        store.calls.push(table);
        const query: FakeQuery = {
          eq: () => query,
          is: () => query,
          like: () => query,
          gte: () => query,
          lt: () => query,
          order: () => query,
          limit: async () => ({
            data: table === "finance_transfers" ? store.transfers : [],
            error: null,
          }),
          range: async () => ({ data: rowsOf(table), error: null }),
        };
        return query;
      },
    }),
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

const renderReport = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ExpenseReport embedded />
    </QueryClientProvider>,
  );

/** Fiş listesi tablosu (sayfadaki ikinci tablo: önce kategori dağılımı gelir). */
const receiptsTable = () => screen.getAllByRole("table")[1] as HTMLElement;
/** Görünen fiş satırı sayısı (başlık satırı hariç). */
const receiptsRowCount = () => within(receiptsTable()).getAllByRole("row").length - 1;

/** Bugünün İstanbul günü — testler çalışma gününden bağımsız kalır. */
const todayAt = (time = "09:00:00") => `${todayISO()}T${time}+03:00`;

/** Raporun beklediği kasa hareketi; her test yalnızca değişen alanı geçersiz kılar. */
const movement = (over: Record<string, unknown> = {}) => ({
  id: "m-1",
  direction: "out",
  category: "Kira",
  amount: 1500,
  description: "Aralık kirası",
  created_at: todayAt(),
  cancelled_at: null,
  ref_type: null,
  ref_id: null,
  cash_accounts: { name: "Merkez Kasa" },
  ...over,
});

beforeEach(() => {
  store.movements = [];
  store.transfers = [];
  store.payments = [];
  store.adjustments = [];
  store.calls = [];
  store.roles = ["accounting"];
});

describe("işletme gideri raporu sınır durumları", () => {
  it("veri boşken çökmez, boş mesajlarını gösterir", async () => {
    renderReport();

    expect(await screen.findByText("Bu tarih aralığında işletme gideri yok.")).toBeInTheDocument();
    expect(screen.getByText("Bu tarih aralığında işletme gideri fişi yok.")).toBeInTheDocument();
    expect(store.calls).toContain("cash_movements");
    expect(store.calls).toContain("finance_transfers");
  });

  it("hesap, açıklama ve başlık eksikse yedek değer gösterir", async () => {
    store.movements = [
      movement({ id: "eksik-alan", category: null, description: null, cash_accounts: null }),
    ];

    renderReport();

    const title = await within(receiptsTable()).findByText(FALLBACK_CATEGORY);
    const cells = within(title.closest("tr") as HTMLElement).getAllByRole("cell");
    // Sütunlar: Tarih · Hesap · Başlık · Açıklama · Tutar · İşlemler
    expect(cells[1]).toHaveTextContent("—");
    expect(cells[3]).toHaveTextContent("—");
    expect(cells[4]).toHaveTextContent(/1\.500,00/);
    expect(cells[4]).not.toHaveTextContent(/NaN/);
  });

  it("hesap ilişkisi dizi gelirse ilk hesabın adını yazar", async () => {
    store.movements = [movement({ id: "dizi-hesap", cash_accounts: [{ name: "Banka" }] })];

    renderReport();

    expect(await screen.findByText("Banka")).toBeInTheDocument();
    expect(receiptsRowCount()).toBe(1);
  });

  it("tarihi okunamayan fişleri listelemez ama sayfayı çökertmez", async () => {
    store.movements = [
      movement({ id: "tarihsiz", created_at: null, description: "Tarihsiz kayıt" }),
      movement({ id: "bozuk", created_at: "bozuk-tarih", description: "Bozuk kayıt" }),
      movement({ id: "bos", created_at: "", description: "Boş tarih" }),
      movement({ id: "gecerli", description: "Geçerli kayıt" }),
    ];

    renderReport();

    expect(await screen.findByText("Geçerli kayıt")).toBeInTheDocument();
    expect(receiptsRowCount()).toBe(1);
    expect(screen.queryByText("Tarihsiz kayıt")).not.toBeInTheDocument();
    expect(screen.queryByText("Bozuk kayıt")).not.toBeInTheDocument();
    expect(screen.queryByText(/Invalid/)).not.toBeInTheDocument();
  });

  it("tutarı sayıya çevrilemeyen fişi sıfır olarak gösterir", async () => {
    store.movements = [
      movement({ id: "tutarsiz", amount: "tutar-yok", description: "Tutarsız fiş" }),
    ];

    renderReport();

    const row = await screen.findByText("Tutarsız fiş");
    const cells = within(row.closest("tr") as HTMLElement).getAllByRole("cell");
    expect(cells[4]).toHaveTextContent(/0,00/);
    expect(cells[4]).not.toHaveTextContent(/NaN/);
  });
  // 60 satır = 50'lik iki sayfa; fiş başına düzenleme penceresi de kurulduğu için
  // jsdom'da varsayılan 5 sn'yi aşabildiğinden süre yükseltildi.
  it("fiş listesini 50'şer kayıt sayfalar", { timeout: 20000 }, async () => {
    store.movements = Array.from({ length: 60 }, (_, index) =>
      movement({ id: `fis-${index + 1}`, description: `Fiş ${index + 1}` }),
    );

    renderReport();

    expect(await screen.findByText(/60 fiş · sayfa 1\/2/)).toBeInTheDocument();
    expect(receiptsRowCount()).toBe(50);

    fireEvent.click(screen.getByRole("button", { name: /Sonraki/ }));

    expect(await screen.findByText(/sayfa 2\/2/)).toBeInTheDocument();
    expect(receiptsRowCount()).toBe(10);
    expect(screen.getByRole("button", { name: /Sonraki/ })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Önceki/ }));

    expect(await screen.findByText(/sayfa 1\/2/)).toBeInTheDocument();
    expect(receiptsRowCount()).toBe(50);
  });

  it("tarih alanı boş bırakılınca uyarır, sorgu kurmaz", async () => {
    store.movements = [movement()];

    renderReport();

    expect(await screen.findByText("Aralık kirası")).toBeInTheDocument();
    const pageLoads = store.calls.filter((table) => table === "cash_movements").length;

    fireEvent.change(screen.getByLabelText("Başlangıç"), { target: { value: "" } });

    expect(
      await screen.findByText("Rapor için başlangıç ve bitiş tarihi seçin."),
    ).toBeInTheDocument();
    expect(screen.getByText("Bu tarih aralığında işletme gideri fişi yok.")).toBeInTheDocument();
    // Boş tarihle yeni sunucu sorgusu kurulmaz (eski kod burada RangeError atıyordu).
    expect(store.calls.filter((table) => table === "cash_movements")).toHaveLength(pageLoads);
  });

  it("ters tarih aralığında uyarır", async () => {
    renderReport();

    fireEvent.change(screen.getByLabelText("Başlangıç"), { target: { value: "2026-12-31" } });
    fireEvent.change(screen.getByLabelText("Bitiş"), { target: { value: "2026-01-01" } });

    expect(
      await screen.findByText("Başlangıç tarihi bitiş tarihinden sonra olamaz."),
    ).toBeInTheDocument();
  });

  it("muhasebe yetkisi olmayan kullanıcıya işlem sütununu göstermez", async () => {
    store.roles = [];
    store.movements = [movement()];

    renderReport();

    expect(await screen.findByText("Aralık kirası")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Düzenle" })).toBeNull());
    expect(screen.queryByRole("columnheader", { name: "İşlemler" })).not.toBeInTheDocument();
  });

  it("muhasebe kullanıcısına fiş başına düzenle ve sil düğmesi verir", async () => {
    store.movements = [movement()];

    renderReport();

    expect(await screen.findByText("Aralık kirası")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Düzenle" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Sil" })).toHaveLength(1);
  });
});

describe("gider raporundan yeni gider ekleme", () => {
  it("muhasebe kullanıcısına araç çubuğunda '+ Yeni Gider Ekle' düğmesi verir", async () => {
    renderReport();

    expect(await screen.findByRole("button", { name: /Yeni Gider Ekle/ })).toBeInTheDocument();
  });

  it("düğme gider penceresini açar; kayıt yolu kasa ekranıyla aynıdır", async () => {
    renderReport();

    fireEvent.click(await screen.findByRole("button", { name: /Yeni Gider Ekle/ }));

    // Pencere yalnızca gider modunda açılır (gelir / virman seçenekleri yok).
    expect(await screen.findByRole("button", { name: "Gideri Kaydet" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Tutar/)).toBeInTheDocument();
    expect(screen.getByLabelText("Başlık / Kategori")).toBeInTheDocument();
    const modeTrigger = screen.getByLabelText("İşlem Türü");
    expect(modeTrigger).toBeDisabled();
    expect(modeTrigger).toHaveTextContent("Gider (Masraf)");
  });

  it("muhasebe yetkisi olmayan kullanıcıya gider ekleme düğmesini göstermez", async () => {
    store.roles = [];

    renderReport();

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Yeni Gider Ekle/ })).toBeNull(),
    );
  });
});

describe("cariye işlenen (ödemesiz) giderler", () => {
  /** Müşteri `payments` satırı; not biçimi `Masraf (Başlık): açıklama`. */
  const customerExpense = (over: Record<string, unknown> = {}) => ({
    id: "p-1",
    amount: 750,
    note: "Masraf (Kira): Şube kirası",
    created_at: todayAt("10:00:00"),
    ...over,
  });
  /** Tedarikçi `supplier_balance_adjustments` satırı (artırım). */
  const supplierExpense = (over: Record<string, unknown> = {}) => ({
    id: "a-1",
    amount: 500,
    description: "Masraf (Elektrik): Ocak faturası",
    created_at: todayAt("11:00:00"),
    ...over,
  });

  /**
   * "Genel Toplam" satırındaki [işlem adedi, toplam, pay, detay] hücreleri.
   * Sütunlar: Gider Başlığı · İşlem Adedi · Toplam · Pay · Detay; başlık
   * hücresi (`Genel Toplam`) atlanır.
   */
  const grandTotals = () => {
    const row = screen.getByText("Genel Toplam").closest("tr") as HTMLElement;
    return within(row).getAllByRole("cell").slice(1);
  };

  it("müşteri tarafına işlenen gideri kasa satırı olmadan listeler", async () => {
    store.payments = [customerExpense()];

    renderReport();

    const description = await screen.findByText("Şube kirası");
    const cells = within(description.closest("tr") as HTMLElement).getAllByRole("cell");
    // Sütunlar: Tarih · Hesap · Başlık · Açıklama · Tutar · İşlemler
    expect(cells[1]).toHaveTextContent("Cariye işlendi");
    expect(cells[2]).toHaveTextContent("Kira");
    expect(cells[4]).toHaveTextContent(/750,00/);
    expect(receiptsRowCount()).toBe(1);
    expect(store.calls).toContain("payments");
  });

  it("tedarikçi tarafına işlenen gideri de aynı listeye ekler", async () => {
    store.adjustments = [supplierExpense()];

    renderReport();

    const description = await screen.findByText("Ocak faturası");
    const cells = within(description.closest("tr") as HTMLElement).getAllByRole("cell");
    expect(cells[1]).toHaveTextContent("Cariye işlendi");
    expect(cells[2]).toHaveTextContent("Elektrik");
    expect(cells[4]).toHaveTextContent(/500,00/);
    expect(store.calls).toContain("supplier_balance_adjustments");
  });

  it("cari kaydını bu ekrandan düzenletmez, 'Cari kaydı' etiketi gösterir", async () => {
    store.payments = [customerExpense()];

    renderReport();

    const row = (await screen.findByText("Şube kirası")).closest("tr") as HTMLElement;
    expect(within(row).getByText("Cari kaydı")).toBeInTheDocument();
    // Kasa hareketi olmadığı için düzenle / sil düğmesi verilmez.
    expect(within(row).queryByRole("button", { name: "Düzenle" })).toBeNull();
    expect(within(row).queryByRole("button", { name: "Sil" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Düzenle" })).toBeNull();
  });

  it("kasadan ödenen ve cariye işlenen gideri birer kez sayar", async () => {
    store.movements = [
      movement({ id: "kasa", category: "Kira", amount: 1000, description: "Kasa kirası" }),
    ];
    store.adjustments = [
      supplierExpense({ amount: 500, description: "Masraf (Kira): Cari kirası" }),
    ];

    renderReport();

    expect(await screen.findByText("Kasa kirası")).toBeInTheDocument();
    expect(await screen.findByText("Cari kirası")).toBeInTheDocument();
    expect(receiptsRowCount()).toBe(2);
    // 1.000 (kasa) + 500 (cari) = 1.500; iki kayıt, çift sayım yok.
    const [count, total] = grandTotals();
    expect(count).toHaveTextContent("2");
    expect(total).toHaveTextContent(/1\.500,00/);
  });

  it("gider notu taşımayan cari hareketlerini rapora almaz", async () => {
    store.payments = [
      customerExpense({ id: "tahsilat", amount: 900, note: "Tahsilat — Ahmet" }),
      customerExpense({ id: "gider", amount: 300, note: "Masraf (Kira)" }),
    ];

    renderReport();

    await waitFor(() => expect(grandTotals()[0]).toHaveTextContent("1"));
    // Tahsilat gider sayılmaz; yalnızca `Masraf (…)` notlu kayıt listelenir.
    expect(screen.queryByText(/Ahmet/)).not.toBeInTheDocument();
    expect(grandTotals()[1]).toHaveTextContent(/300,00/);
    expect(receiptsRowCount()).toBe(1);
  });
});
