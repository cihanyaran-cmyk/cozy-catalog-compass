import { describe, expect, it } from "vitest";
import {
  DEKONT_CATEGORIES,
  DEKONT_FALLBACK_CATEGORY,
  DEKONT_KIND_CATEGORIES,
  dekontCategoryOf,
} from "./dekont";
import {
  COLLECTION_CATEGORY,
  COLLECTION_CATEGORY_LABEL,
  CUSTOMER_REFUND_CATEGORY,
  EXPENSE_NOTE_PREFIX,
  FALLBACK_CATEGORY,
  FINANCE_MODE_LABELS,
  NO_PARTY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
  allowedCategories,
  cleanEntryDescription,
  cleanPartyDescription,
  customerRefundLabel,
  denormalizeEndpointKind,
  derivedCategory,
  expenseAccountAllowed,
  expenseAutoDescription,
  expenseCashOnly,
  expenseEntryError,
  expenseNeedsAccount,
  expenseNote,
  expenseSettlement,
  hasDirectionChoice,
  hasParty,
  isCashFlowMode,
  isCollectionCategory,
  isDekontMode,
  isExpenseMode,
  isPaymentCategory,
  modeDirection,
  modeSwitchValues,
  normalizeEndpointKind,
  parseExpenseNote,
  partyKind,
  paymentAutoDescription,
  paymentCategoryLabel,
  paymentDescriptionLabel,
  resolveCategory,
  transferCounterpart,
  transferRowTitle,
  uuidFromText,
  withPartyKind,
  withPaymentDescription,
  type FinanceEntryValues,
  type PaymentPartyNames,
} from "./finance-entry";

const base = {
  mode: "in" as const,
  category: "",
  customer_id: NO_PARTY,
  supplier_id: NO_PARTY,
};

describe("finans girişi başlıkları", () => {
  it("müşteri seçilen girişte başlık Tahsilat olur", () => {
    expect(derivedCategory({ ...base, customer_id: "c-1" })).toBe(COLLECTION_CATEGORY);
    expect(resolveCategory({ ...base, category: TRANSFER_CATEGORY, customer_id: "c-1" })).toBe(
      COLLECTION_CATEGORY,
    );
  });

  it("tedarikçi seçilen çıkışta başlık Tedarikçi ödemesi olur", () => {
    const values = { ...base, mode: "out" as const, supplier_id: "s-1" };
    expect(derivedCategory(values)).toBe(SUPPLIER_PAYMENT_CATEGORY);
    expect(resolveCategory({ ...values, category: TRANSFER_CATEGORY })).toBe(
      SUPPLIER_PAYMENT_CATEGORY,
    );
  });

  it("havale kaydı Virman başlığı ile kaydedilmez", () => {
    expect(resolveCategory({ ...base, category: TRANSFER_CATEGORY })).toBe(FALLBACK_CATEGORY);
    expect(resolveCategory({ ...base, category: "" })).toBe(FALLBACK_CATEGORY);
    expect(resolveCategory({ ...base, category: "Kira" })).toBe("Kira");
  });

  it("yalnızca virman kasa/banka transferinde Virman başlığı kullanılır", () => {
    expect(resolveCategory({ ...base, mode: "virman", category: "Kira" })).toBe(TRANSFER_CATEGORY);
    expect(allowedCategories("virman", ["Kira", "Yakıt"])).toEqual([TRANSFER_CATEGORY]);
    expect(allowedCategories("in", [TRANSFER_CATEGORY, "Kira"])).toEqual(["Kira"]);
    expect(allowedCategories("out", [TRANSFER_CATEGORY, "Kira", "Kira"])).toEqual(["Kira"]);
  });

  it("dekont başlıkları yönüne göre atanır", () => {
    expect(resolveCategory({ ...base, mode: "debit_note" })).toBe("Borç Dekontu");
    expect(resolveCategory({ ...base, mode: "credit_note" })).toBe("Alacak Dekontu");
  });

  it("cari seçimi 'Yok' iken otomatik başlık atanmaz", () => {
    expect(hasParty(NO_PARTY)).toBe(false);
    expect(hasParty("")).toBe(false);
    expect(hasParty("c-1")).toBe(true);
    expect(derivedCategory({ ...base, customer_id: NO_PARTY })).toBeNull();
  });

  it("müşteri seçilen çıkışta başlık Müşteri İadesi olur", () => {
    const values = { ...base, mode: "out" as const, customer_id: "c-1" };
    expect(derivedCategory(values)).toBe(CUSTOMER_REFUND_CATEGORY);
    expect(resolveCategory({ ...values, category: "Kira" })).toBe(CUSTOMER_REFUND_CATEGORY);
  });
});

describe("kasa / banka dekontu", () => {
  it("dekont modunda yalnızca dekont başlıkları sunulur", () => {
    expect(allowedCategories("dekont", ["Kira", "Yakıt"])).toEqual([...DEKONT_CATEGORIES]);
    expect(allowedCategories("dekont", [])).toEqual([...DEKONT_CATEGORIES]);
  });

  it("dekont başlıkları giriş / çıkış listesinde görünmez", () => {
    expect(allowedCategories("in", [...DEKONT_CATEGORIES, "Kira"])).toEqual(["Kira"]);
    expect(allowedCategories("out", [DEKONT_KIND_CATEGORIES.bank_fee, "Yakıt"])).toEqual(["Yakıt"]);
  });

  it("dekont başlığı kapalı listeden yazılır", () => {
    expect(resolveCategory({ ...base, mode: "dekont" })).toBe(DEKONT_FALLBACK_CATEGORY);
    expect(resolveCategory({ ...base, mode: "dekont", category: "  " })).toBe(
      DEKONT_FALLBACK_CATEGORY,
    );
    expect(
      resolveCategory({ ...base, mode: "dekont", category: DEKONT_KIND_CATEGORIES.bank_fee }),
    ).toBe(DEKONT_KIND_CATEGORIES.bank_fee);
  });

  it("dekontta cari başlığı ve cari bağlantısı devralınmaz", () => {
    const values = { ...base, mode: "dekont" as const, customer_id: "c-1", category: "Tahsilat" };
    expect(resolveCategory(values)).toBe(DEKONT_FALLBACK_CATEGORY);
    expect(derivedCategory(values)).toBeNull();
  });

  it("dekont yönü türden türetilir, belirsiz türde kullanıcıya bırakılır", () => {
    expect(hasDirectionChoice("dekont")).toBe(true);
    expect(hasDirectionChoice("in")).toBe(false);
    expect(modeDirection("in")).toBe("in");
    expect(modeDirection("out")).toBe("out");
    expect(isCashFlowMode("dekont")).toBe(true);
    expect(isCashFlowMode("virman")).toBe(false);
    expect(isDekontMode("dekont")).toBe(true);
  });
});

describe("cari türü seçimi", () => {
  const full = (over: Partial<FinanceEntryValues> = {}): FinanceEntryValues => ({
    mode: "out",
    account_id: "acc-1",
    direction: "out",
    category: "",
    amount: "100",
    description: "",
    supplier_id: NO_PARTY,
    customer_id: NO_PARTY,
    source_kind: "account",
    source_id: "",
    target_kind: "account",
    target_id: "",
    party_kind: "customer",
    party_id: "",
    due_date: "",
    document_no: "",
    date: "2026-01-15",
    ...over,
  });

  it("seçili cariye göre türü belirler", () => {
    expect(partyKind({ customer_id: NO_PARTY, supplier_id: NO_PARTY })).toBe("none");
    expect(partyKind({ customer_id: "c-1", supplier_id: NO_PARTY })).toBe("customer");
    expect(partyKind({ customer_id: NO_PARTY, supplier_id: "s-1" })).toBe("supplier");
    expect(
      partyKind({ customer_id: NO_PARTY, supplier_id: NO_PARTY, out_party_kind: "supplier" }),
    ).toBe("supplier");
  });

  it("tür değişimi diğer cariyi temizler ve başlığı yeniler", () => {
    const asCustomer = withPartyKind(
      full({ supplier_id: "s-1", category: "Kira" }),
      "customer",
      "c-1",
    );
    expect(asCustomer.customer_id).toBe("c-1");
    expect(asCustomer.supplier_id).toBe(NO_PARTY);
    expect(asCustomer.category).toBe(CUSTOMER_REFUND_CATEGORY);

    const asSupplier = withPartyKind(
      full({ customer_id: "c-1", category: "Kira" }),
      "supplier",
      "s-1",
    );
    expect(asSupplier.supplier_id).toBe("s-1");
    expect(asSupplier.customer_id).toBe(NO_PARTY);
    expect(asSupplier.category).toBe(SUPPLIER_PAYMENT_CATEGORY);

    const cleared = withPartyKind(full({ customer_id: "c-1", category: "Kira" }), "none");
    expect(cleared.customer_id).toBe(NO_PARTY);
    expect(cleared.supplier_id).toBe(NO_PARTY);
    expect(partyKind(cleared)).toBe("none");
    expect(cleared.category).toBe("Kira");
  });

  it("tür seçilip cari henüz seçilmemişse seçim korunur", () => {
    const picked = withPartyKind(full(), "customer");
    expect(partyKind(picked)).toBe("customer");
    expect(hasParty(picked.customer_id)).toBe(false);
    expect(picked.category).toBe(FALLBACK_CATEGORY);
  });
});

describe("açıklama temizliği", () => {
  it("veritabanının eklediği Virman ön ekini kaldırır", () => {
    expect(
      cleanEntryDescription("Virman 5f1d1a3e-1c2b-4a5d-8e9f-0a1b2c3d4e5f — Gelen Havale — Ali"),
    ).toBe("Gelen Havale — Ali");
    expect(cleanEntryDescription("Virman — Kasa → Banka")).toBe("Kasa → Banka");
    expect(cleanEntryDescription("Virman düzeltmesi — 1.250,00 TL")).toBe("1.250,00 TL");
    expect(cleanEntryDescription("Virman - Kasa → Banka")).toBe("Kasa → Banka");
  });

  it("ön ek yoksa açıklamayı olduğu gibi bırakır", () => {
    expect(cleanEntryDescription("Tahsilat — Ali")).toBe("Tahsilat — Ali");
    expect(cleanEntryDescription(null)).toBe("");
  });

  it("cari ekranında müşteri belgesi ifadesini düzeltir", () => {
    expect(
      cleanPartyDescription("Virman 5f1d1a3e-1c2b-4a5d-8e9f-0a1b2c3d4e5f — Müşteri belgesi #12"),
    ).toBe("Müşteri siparişi #12");
  });

  it("açıklamadaki virman kimliğini bulur", () => {
    expect(uuidFromText("Virman 5f1d1a3e-1c2b-4a5d-8e9f-0a1b2c3d4e5f — Nakit")).toBe(
      "5f1d1a3e-1c2b-4a5d-8e9f-0a1b2c3d4e5f",
    );
    expect(uuidFromText("Tahsilat")).toBeNull();
  });
});

describe("virman satır etiketleri", () => {
  const transfer = {
    id: "t-1",
    source_kind: "cash",
    source_id: "kasa",
    target_kind: "cash",
    target_id: "banka",
  };

  it("karşı uç hesabın kendi tarafına göre bulunur", () => {
    expect(transferCounterpart(transfer, "kasa")).toEqual({ kind: "cash", id: "banka" });
    expect(transferCounterpart(transfer, "banka")).toEqual({ kind: "cash", id: "kasa" });
    expect(transferCounterpart(transfer, "diger")).toBeNull();
    expect(transferCounterpart(transfer, null)).toBeNull();
  });

  it("kasadan bankaya yatırma ve kasadan gelen etiketleri", () => {
    expect(
      transferRowTitle({
        ownKind: "cash",
        direction: "out",
        otherKind: "bank",
        otherName: "Ziraat Bankası",
      }),
    ).toBe("Bankaya Para Yatırma (Ziraat Bankası)");
    expect(
      transferRowTitle({
        ownKind: "bank",
        direction: "in",
        otherKind: "cash",
        otherName: "Merkez Kasa",
      }),
    ).toBe("Kasadan Gelen (Merkez Kasa)");
  });

  it("bankadan kasaya çekme ve kasaya çekilen etiketleri", () => {
    expect(
      transferRowTitle({
        ownKind: "cash",
        direction: "in",
        otherKind: "bank",
        otherName: "Ziraat Bankası",
      }),
    ).toBe("Bankadan Para Çekme (Ziraat Bankası)");
    expect(
      transferRowTitle({
        ownKind: "bank",
        direction: "out",
        otherKind: "cash",
        otherName: "Merkez Kasa",
      }),
    ).toBe("Kasaya Çekilen (Merkez Kasa)");
  });

  it("aynı tür hesaplar arasında havale etiketi kullanılır", () => {
    expect(
      transferRowTitle({ ownKind: "cash", direction: "in", otherKind: "cash", otherName: "Depo" }),
    ).toBe("Kasadan Gelen (Depo)");
    expect(
      transferRowTitle({ ownKind: "cash", direction: "out", otherKind: "cash", otherName: "Depo" }),
    ).toBe("Kasaya Aktarım (Depo)");
    expect(
      transferRowTitle({
        ownKind: "bank",
        direction: "out",
        otherKind: "bank",
        otherName: "İş Bankası",
      }),
    ).toBe("Bankaya Havale (İş Bankası)");
  });

  it("cari uçlu virmanlarda müşteri / tedarikçi adı yazılır", () => {
    expect(
      transferRowTitle({
        ownKind: "cash",
        direction: "in",
        otherKind: "customer",
        otherName: "Ali Veli",
      }),
    ).toBe("Müşteriden Virman (Ali Veli)");
    expect(
      transferRowTitle({
        ownKind: "cash",
        direction: "out",
        otherKind: "supplier",
        otherName: "Örnak AŞ",
      }),
    ).toBe("Tedarikçiye Virman (Örnak AŞ)");
  });

  it("karşı hesap adı yoksa etiket parantezsiz yazılır", () => {
    expect(transferRowTitle({ ownKind: "cash", direction: "out", otherKind: "bank" })).toBe(
      "Bankaya Para Yatırma",
    );
  });
});

describe("virman uç türleri", () => {
  it("veritabanındaki cash ucu arayüzde account olur", () => {
    expect(normalizeEndpointKind("cash")).toBe("account");
    expect(normalizeEndpointKind(null)).toBe("account");
    expect(normalizeEndpointKind("customer")).toBe("customer");
    expect(normalizeEndpointKind("supplier")).toBe("supplier");
  });

  it("arayüzdeki account ucu tekrar cash olarak kaydedilir", () => {
    expect(denormalizeEndpointKind("account")).toBe("cash");
    expect(denormalizeEndpointKind("customer")).toBe("customer");
    expect(denormalizeEndpointKind("supplier")).toBe("supplier");
  });
});

describe("müşteri iadesi ekstre etiketi", () => {
  it("banka hesabından iadeyi havale olarak yazar", () => {
    expect(
      customerRefundLabel(
        {
          source_kind: "cash",
          source_id: "acc-1",
          target_kind: "customer",
          target_id: "c-1",
          description: "Virman 11111111-2222-3333-4444-555555555555 — Ocak iadesi",
        },
        { kind: "bank", name: "Ziraat Bankası" },
      ),
    ).toBe("Müşteri İadesi - Giden Havale / EFT (Ziraat Bankası) - Ocak iadesi");
  });

  it("nakit kasadan iadeyi nakit ödeme olarak yazar", () => {
    expect(
      customerRefundLabel(
        {
          source_kind: "cash",
          source_id: "acc-1",
          target_kind: "customer",
          target_id: "c-1",
          description: "Virman 11111111-2222-3333-4444-555555555555 — Kalan bakiye",
        },
        { kind: "cash", name: "Merkez Kasa" },
      ),
    ).toBe("Müşteri İadesi - Nakit Kasa Ödemesi (Merkez Kasa) - Kalan bakiye");
  });

  it("açıklama iade başlığından ibaretse tekrar yazmaz", () => {
    expect(
      customerRefundLabel(
        {
          source_kind: "cash",
          target_kind: "customer",
          description: "Virman 11111111-2222-3333-4444-555555555555 — Müşteri İadesi",
        },
        { kind: "cash", name: "Merkez Kasa" },
      ),
    ).toBe("Müşteri İadesi - Nakit Kasa Ödemesi (Merkez Kasa)");
    expect(
      customerRefundLabel({ source_kind: "cash", target_kind: "customer" }, { kind: "cash" }),
    ).toBe("Müşteri İadesi - Nakit Kasa Ödemesi");
  });

  it("hesap bilgisi yoksa yalnızca kanalı yazar", () => {
    expect(
      customerRefundLabel({
        source_kind: "cash",
        source_id: "acc-9",
        target_kind: "customer",
        description: "Virman 11111111-2222-3333-4444-555555555555 — İade",
      }),
    ).toBe("Müşteri İadesi - Nakit Kasa Ödemesi - İade");
  });

  it("iade olmayan hareketlerde etiket üretmez", () => {
    expect(
      customerRefundLabel(
        { source_kind: "customer", target_kind: "cash", description: "Virman — Tahsilat" },
        { kind: "cash", name: "Merkez Kasa" },
      ),
    ).toBeNull();
    expect(
      customerRefundLabel(
        { source_kind: "cash", target_kind: "supplier", description: "Virman — Ödeme" },
        { kind: "bank", name: "Ziraat Bankası" },
      ),
    ).toBeNull();
    expect(customerRefundLabel({ source_kind: "bank", target_kind: "cash" })).toBeNull();
  });
});

describe("gider (masraf) kaydı", () => {
  /**
   * Gider formunun varsayılan değerleri: cari yok, kasa/bankadan ödeme.
   * (Carisiz gider yalnızca kasadan ödenir; banka seçilemez.)
   */
  const expense = (over: Partial<FinanceEntryValues> = {}): FinanceEntryValues => ({
    mode: "expense",
    account_id: "",
    direction: "out",
    category: "",
    customer_id: NO_PARTY,
    supplier_id: NO_PARTY,
    source_kind: "",
    source_id: "",
    target_kind: "",
    target_id: "",
    party_kind: "customer",
    party_id: "",
    due_date: "",
    document_no: "",
    amount: "",
    description: "",
    date: "",
    ...over,
  });

  it("gider modu ayrı bir moddur, çıkış modu değişmez", () => {
    expect(isExpenseMode("expense")).toBe(true);
    expect(isExpenseMode("out")).toBe(false);
    expect(isExpenseMode("in")).toBe(false);
    expect(FINANCE_MODE_LABELS.expense).toBe("Gider (Masraf)");
    // Çıkış modunun etiketi ve listesi korunur.
    expect(FINANCE_MODE_LABELS.out).toBe("Çıkış / Gider / Ödeme / Giden Havale");
    expect(isCashFlowMode("expense")).toBe(false);
  });

  it("ödeme biçimi seçilmediyse kasa / bankadan ödenmiş sayılır", () => {
    expect(expenseSettlement(expense())).toBe("account");
    expect(expenseSettlement(expense({ expense_settlement: "deferred" }))).toBe("deferred");
    expect(expenseSettlement(expense({ expense_settlement: "account" }))).toBe("account");
  });

  it("carisiz giderde yalnızca kasa hesabı seçilebilir", () => {
    const cashOnly = expense();
    expect(expenseCashOnly(cashOnly)).toBe(true);
    expect(expenseAccountAllowed("cash", cashOnly)).toBe(true);
    expect(expenseAccountAllowed("bank", cashOnly)).toBe(false);

    const withSupplier = expense({ supplier_id: "s-1" });
    expect(expenseCashOnly(withSupplier)).toBe(false);
    expect(expenseAccountAllowed("bank", withSupplier)).toBe(true);
  });

  it("carisiz giderde hesap zorunlu, ödemesiz cari giderinde değil", () => {
    expect(expenseNeedsAccount(expense())).toBe(true);
    expect(expenseNeedsAccount(expense({ customer_id: "c-1" }))).toBe(true);
    expect(
      expenseNeedsAccount(expense({ customer_id: "c-1", expense_settlement: "deferred" })),
    ).toBe(false);
    // Carisizde ödeme biçimi ne olursa olsun kasa hesabı gerekir.
    expect(expenseNeedsAccount(expense({ expense_settlement: "deferred" }))).toBe(true);
  });

  it("cariye işlenen giderde tutar cariye yazılır, kasa hesabı istenmez", () => {
    const deferredSupplier = expense({ supplier_id: "s-1", expense_settlement: "deferred" });
    expect(expenseEntryError(deferredSupplier, 250)).toBeNull();
    expect(
      expenseEntryError(expense({ customer_id: "c-1", expense_settlement: "deferred" }), 250),
    ).toBeNull();
  });

  it("eksik kasa / cari seçiminde kaydetmeyi engeller", () => {
    expect(expenseEntryError(expense(), 0)).toBe("Tutar sıfırdan büyük olmalı.");
    expect(expenseEntryError(expense({ out_party_kind: "customer" }), 100)).toBe(
      "Müşteri seçin ya da cari türünü “Yok” yapın.",
    );
    expect(expenseEntryError(expense({ out_party_kind: "supplier" }), 100)).toBe(
      "Tedarikçi seçin ya da cari türünü “Yok” yapın.",
    );
    expect(expenseEntryError(expense(), 100)).toBe(
      "Carisiz giderde kasa seçin; banka havalesi yapılamaz.",
    );
    expect(expenseEntryError(expense({ customer_id: "c-1" }), 100)).toBe(
      "Kasa ya da banka hesabı seçin.",
    );
  });

  it("carisiz giderde banka hesabı veritabanına yazılmaz", () => {
    const accounts = [
      { id: "acc-kasa", kind: "cash" },
      { id: "acc-banka", kind: "bank" },
    ];
    expect(expenseEntryError(expense({ account_id: "acc-banka" }), 100, accounts)).toBe(
      "Carisiz gider yalnızca kasa hesabından ödenebilir. Cari seçin ya da kasa hesabına geçin.",
    );
    expect(expenseEntryError(expense({ account_id: "acc-kasa" }), 100, accounts)).toBeNull();
    // Cari seçilince banka hesabı serbesttir.
    expect(
      expenseEntryError(expense({ customer_id: "c-1", account_id: "acc-banka" }), 100, accounts),
    ).toBeNull();
  });

  it("cariye işlenen gider notunu yazar ve geri okur", () => {
    expect(EXPENSE_NOTE_PREFIX).toBe("Masraf (");
    expect(expenseNote("Kira", "Ocak kirası")).toBe("Masraf (Kira): Ocak kirası");
    expect(expenseNote("Kira")).toBe("Masraf (Kira)");
    expect(expenseNote("", "  ")).toBe("Masraf (Diğer)");

    expect(parseExpenseNote("Masraf (Kira): Ocak kirası")).toEqual({
      title: "Kira",
      description: "Ocak kirası",
    });
    expect(parseExpenseNote("Masraf (Kira)")).toEqual({ title: "Kira", description: "" });
    // Ayırıcı karakter yazılmamış eski kayıtlar da okunur.
    expect(parseExpenseNote("Masraf (Kira) - Ocak")).toEqual({
      title: "Kira",
      description: "Ocak",
    });
  });

  it("gider notu olmayan cari hareketlerini eşleştirmez", () => {
    expect(parseExpenseNote("Tahsilat — Ahmet")).toBeNull();
    expect(parseExpenseNote("")).toBeNull();
    expect(parseExpenseNote(null)).toBeNull();
    expect(parseExpenseNote(undefined)).toBeNull();
    // Kapanış parantezi yoksa başlık güvenle çözülemez.
    expect(parseExpenseNote("Masraf (Kira: Ocak")).toBeNull();
  });

  it("açıklama boşken cari adıyla okunabilir metin üretir", () => {
    expect(expenseAutoDescription("Kira", "ABC Ltd.")).toBe("Kira — ABC Ltd.");
    expect(expenseAutoDescription("Kira")).toBe("Kira");
    expect(expenseAutoDescription("", "ABC Ltd.")).toBe("Diğer — ABC Ltd.");
  });
});
const fullEntry: FinanceEntryValues = {
  mode: "in",
  account_id: "acc-1",
  direction: "in",
  category: COLLECTION_CATEGORY,
  customer_id: "c-1",
  supplier_id: NO_PARTY,
  source_kind: "account",
  source_id: "",
  target_kind: "account",
  target_id: "",
  party_kind: "customer",
  party_id: "c-1",
  out_party_kind: "customer",
  expense_settlement: "account",
  due_date: "",
  document_no: "",
  amount: "1500",
  description: "Elden tahsilat",
  date: "2026-02-01",
};

describe("mod değişimi", () => {
  it("girişten çıkışa geçerken cari korunur, başlık Müşteri İadesi olur", () => {
    const next = modeSwitchValues(fullEntry, "out");
    expect(next.mode).toBe("out");
    expect(next.direction).toBe("out");
    expect(next.customer_id).toBe("c-1");
    expect(next.category).toBe(CUSTOMER_REFUND_CATEGORY);
    // Tutar, hesap ve açıklama kullanıcının girdiği gibi kalır.
    expect(next.amount).toBe("1500");
    expect(next.account_id).toBe("acc-1");
    expect(next.description).toBe("Elden tahsilat");
  });

  it("gidere geçerken kilitli müşteri korunur, cari başlığı nötre döner", () => {
    const next = modeSwitchValues(fullEntry, "expense");
    expect(next.mode).toBe("expense");
    expect(next.direction).toBe("out");
    expect(next.customer_id).toBe("c-1");
    expect(next.party_kind).toBe("customer");
    // "Tahsilat" bir gider başlığı değildir: kullanıcı gider başlığını seçer.
    expect(next.category).toBe(FALLBACK_CATEGORY);
  });

  it("giderden girişe dönüşte başlık yeniden Tahsilat olur", () => {
    const expense: FinanceEntryValues = {
      ...fullEntry,
      mode: "expense",
      direction: "out",
      category: "Kira",
    };
    const next = modeSwitchValues(expense, "in");
    expect(next.direction).toBe("in");
    expect(next.category).toBe(COLLECTION_CATEGORY);
    expect(next.customer_id).toBe("c-1");
  });

  it("giderde seçilmiş gider başlığı gider içinde korunur", () => {
    const expense: FinanceEntryValues = {
      ...fullEntry,
      mode: "expense",
      direction: "out",
      category: "Kira",
    };
    expect(modeSwitchValues(expense, "expense").category).toBe("Kira");
  });

  it("dekonta geçerken cari temizlenir, dekont türü yazılır", () => {
    const next = modeSwitchValues(fullEntry, "dekont");
    expect(next.customer_id).toBe(NO_PARTY);
    expect(next.supplier_id).toBe(NO_PARTY);
    expect(next.out_party_kind).toBe("none");
    expect(next.category).toBe(dekontCategoryOf("incoming"));
  });

  it("dekonttan girişe dönüşte başlık Tahsilat olur", () => {
    const dekont: FinanceEntryValues = {
      ...fullEntry,
      mode: "dekont",
      customer_id: NO_PARTY,
      category: dekontCategoryOf("outgoing"),
    };
    expect(modeSwitchValues(dekont, "in").category).toBe(COLLECTION_CATEGORY);
  });

  it("tedarikçi bağlı çıkışta başlık Tedarikçi ödemesi olur", () => {
    const supplierEntry: FinanceEntryValues = {
      ...fullEntry,
      mode: "in",
      customer_id: NO_PARTY,
      supplier_id: "s-1",
      out_party_kind: "supplier",
      category: FALLBACK_CATEGORY,
    };
    const next = modeSwitchValues(supplierEntry, "out");
    expect(next.supplier_id).toBe("s-1");
    expect(next.category).toBe(SUPPLIER_PAYMENT_CATEGORY);
  });

  it("dekont seçiliyken yön korunur (giriş / çıkış birlikte kullanılır)", () => {
    const outEntry: FinanceEntryValues = { ...fullEntry, direction: "out" };
    const next = modeSwitchValues(outEntry, "dekont");
    expect(next.direction).toBe("out");
    expect(next.category).toBe(dekontCategoryOf("outgoing"));
  });
});

/** Test cari adı çözümleyici (`withPaymentDescription` için). */
const partyNames: PaymentPartyNames = (kind, id) =>
  kind === "customer"
    ? (({ "c-1": "ABC Mobilya", "c-2": "Yeni Cari" } as Record<string, string>)[id] ?? "")
    : (({ "s-1": "Öz Ahşap" } as Record<string, string>)[id] ?? "");

/**
 * Müşteri tahsilatı ve tedarikçi ödemesi metinleri simetriktir: başlık ekranda
 * `Müşteri tahsilatı` / `Tedarikçi ödemesi`, boş açıklama
 * `Müşteri tahsilatı — ABC Mobilya` biçiminde yazılır. Eski kayıtların `Tahsilat`
 * başlığı ve `Tahsilat — X` açıklaması okunurken standart ada çevrilir; serbest
 * kullanıcı metinleri olduğu gibi kalır.
 */
describe("cari hareketi başlık ve açıklama standardı", () => {
  it("eski Tahsilat başlığı ekranda Müşteri tahsilatı olarak gösterilir", () => {
    expect(COLLECTION_CATEGORY_LABEL).toBe("Müşteri tahsilatı");
    expect(paymentCategoryLabel(COLLECTION_CATEGORY)).toBe(COLLECTION_CATEGORY_LABEL);
    expect(paymentCategoryLabel(COLLECTION_CATEGORY_LABEL)).toBe(COLLECTION_CATEGORY_LABEL);
    expect(paymentCategoryLabel(SUPPLIER_PAYMENT_CATEGORY)).toBe(SUPPLIER_PAYMENT_CATEGORY);
    expect(paymentCategoryLabel("Kira")).toBe("Kira");
    expect(paymentCategoryLabel(null)).toBe("");
  });

  it("tahsilat başlığını iki yazımıyla da tanır", () => {
    expect(isCollectionCategory(COLLECTION_CATEGORY)).toBe(true);
    expect(isCollectionCategory(COLLECTION_CATEGORY_LABEL)).toBe(true);
    expect(isCollectionCategory(SUPPLIER_PAYMENT_CATEGORY)).toBe(false);
    expect(isCollectionCategory("")).toBe(false);
  });

  it("otomatik açıklama yalnızca cari hareketi başlıklarında yazılır", () => {
    expect(isPaymentCategory(COLLECTION_CATEGORY)).toBe(true);
    expect(isPaymentCategory(SUPPLIER_PAYMENT_CATEGORY)).toBe(true);
    expect(isPaymentCategory("Kira")).toBe(false);
    expect(isPaymentCategory(TRANSFER_CATEGORY)).toBe(false);
    expect(isPaymentCategory(null)).toBe(false);
  });

  it("başlık ve cari adından standart açıklama üretir", () => {
    expect(paymentAutoDescription(COLLECTION_CATEGORY, "ABC Mobilya")).toBe(
      "Müşteri tahsilatı — ABC Mobilya",
    );
    expect(paymentAutoDescription(SUPPLIER_PAYMENT_CATEGORY, "Öz Ahşap")).toBe(
      "Tedarikçi ödemesi — Öz Ahşap",
    );
    // Cari adı yoksa yalnızca başlık yazılır.
    expect(paymentAutoDescription(COLLECTION_CATEGORY, "  ")).toBe("Müşteri tahsilatı");
    expect(paymentAutoDescription("Kira", "ABC Ltd.")).toBe("");
  });

  it("eski Tahsilat / Ödeme açıklamalarını standart ada çevirir", () => {
    expect(paymentDescriptionLabel("Tahsilat — Ali Veli")).toBe("Müşteri tahsilatı — Ali Veli");
    expect(paymentDescriptionLabel("Ödeme — Öz Ahşap")).toBe("Tedarikçi ödemesi — Öz Ahşap");
    expect(paymentDescriptionLabel("Tahsilat")).toBe("Müşteri tahsilatı");
    // Standart metin yeniden yazılmaz (idempotent).
    expect(paymentDescriptionLabel("Müşteri tahsilatı — Ali Veli")).toBe(
      "Müşteri tahsilatı — Ali Veli",
    );
    // Kullanıcının serbest açıklaması korunur.
    expect(paymentDescriptionLabel("Elden tahsilat")).toBe("Elden tahsilat");
    expect(paymentDescriptionLabel("Tahsilat KART 6 TAKSİT")).toBe("Tahsilat KART 6 TAKSİT");
    expect(paymentDescriptionLabel(null)).toBe("");
  });

  it("cari değişince önceki otomatik açıklama yenilenir", () => {
    const previous: FinanceEntryValues = {
      ...fullEntry,
      description: "Müşteri tahsilatı — ABC Mobilya",
    };
    const next = withPaymentDescription({ ...previous, customer_id: "c-2" }, previous, partyNames);
    expect(next.description).toBe("Müşteri tahsilatı — Yeni Cari");
  });

  it("eski otomatik açıklama (Tahsilat — X) cari değişince standart ada çevrilir", () => {
    const previous: FinanceEntryValues = { ...fullEntry, description: "Tahsilat — ABC Mobilya" };
    const next = withPaymentDescription({ ...previous, customer_id: "c-2" }, previous, partyNames);
    expect(next.description).toBe("Müşteri tahsilatı — Yeni Cari");
  });

  it("yalnız başlıktan oluşan eski açıklama cari seçilince standart metne döner", () => {
    const previous: FinanceEntryValues = {
      ...fullEntry,
      customer_id: NO_PARTY,
      description: COLLECTION_CATEGORY,
    };
    const next = withPaymentDescription({ ...previous, customer_id: "c-1" }, previous, partyNames);
    expect(next.description).toBe("Müşteri tahsilatı — ABC Mobilya");
  });

  it("kullanıcının elle yazdığı açıklama korunur", () => {
    const previous: FinanceEntryValues = { ...fullEntry, description: "Elden tahsilat" };
    const next = withPaymentDescription({ ...previous, customer_id: "c-2" }, previous, partyNames);
    expect(next.description).toBe("Elden tahsilat");
  });

  it("carisi olmayan başlıkta otomatik açıklama temizlenir", () => {
    const previous: FinanceEntryValues = {
      ...fullEntry,
      description: "Müşteri tahsilatı — ABC Mobilya",
    };
    const expense: FinanceEntryValues = { ...previous, mode: "expense", category: "Kira" };
    expect(withPaymentDescription(expense, previous, partyNames).description).toBe("");
    const supplier: FinanceEntryValues = {
      ...previous,
      mode: "out",
      direction: "out",
      category: SUPPLIER_PAYMENT_CATEGORY,
      customer_id: NO_PARTY,
      supplier_id: "s-1",
      out_party_kind: "supplier",
    };
    expect(withPaymentDescription(supplier, previous, partyNames).description).toBe(
      "Tedarikçi ödemesi — Öz Ahşap",
    );
  });
});
