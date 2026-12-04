import { describe, expect, it } from "vitest";
import { DEKONT_CATEGORIES, DEKONT_FALLBACK_CATEGORY, DEKONT_KIND_CATEGORIES } from "./dekont";
import {
  COLLECTION_CATEGORY,
  CUSTOMER_REFUND_CATEGORY,
  FALLBACK_CATEGORY,
  NO_PARTY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
  allowedCategories,
  cleanEntryDescription,
  cleanPartyDescription,
  customerRefundLabel,
  denormalizeEndpointKind,
  derivedCategory,
  hasDirectionChoice,
  hasParty,
  isCashFlowMode,
  isDekontMode,
  modeDirection,
  normalizeEndpointKind,
  partyKind,
  resolveCategory,
  transferCounterpart,
  transferRowTitle,
  uuidFromText,
  withPartyKind,
  type FinanceEntryValues,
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

