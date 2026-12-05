import { AccountSearch } from "@/components/app/AccountSearch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Trash2 } from "lucide-react";
import { CASH_ACCOUNT_LABELS } from "@/lib/cash-workspace";
import {
  DEKONT_KINDS,
  DEKONT_KIND_LABELS,
  dekontCategoryOf,
  dekontDirection,
  dekontNeedsDirection,
  isDekontCategory,
  normalizeDekontKind,
  type DekontKind,
} from "@/lib/dekont";
import {
  COLLECTION_CATEGORY,
  FALLBACK_CATEGORY,
  FINANCE_MODE_LABELS,
  NO_PARTY,
  allowedCategories,
  derivedCategory,
  expenseAccountAllowed,
  expenseCashOnly,
  expenseNeedsAccount,
  expenseSettlement,
  hasDirectionChoice,
  isCashFlowMode,
  isDekontMode,
  isExpenseMode,
  isNoteMode,
  modeDirection,
  normalizeEndpointKind,
  partyKind,
  resolveCategory,
  withPartyKind,
  type ExpenseSettlement,
  type FinanceEntryValues,
  type FinanceMode,
  type FinancePartyKind,
} from "@/lib/finance-entry";

export type EntryDialogAccount = {
  id: string;
  name: string;
  kind: string;
  active: boolean;
  balance?: number | null;
};
export type EntryDialogParty = { id: string; name: string; active?: boolean | null };

export type FinanceEntryLock = {
  mode?: boolean;
  account?: boolean;
  party?: boolean;
  amount?: boolean;
  date?: boolean;
  description?: boolean;
};

export type FinanceEntryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  value: FinanceEntryValues;
  onChange: (next: FinanceEntryValues) => void;
  accounts: EntryDialogAccount[];
  customers: EntryDialogParty[];
  suppliers: EntryDialogParty[];
  categories: string[];
  modes?: FinanceMode[] | undefined;
  lock?: FinanceEntryLock | undefined;
  transferParties?: boolean;
  busy?: boolean;
  submitLabel?: string;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  onDelete?: (() => void) | undefined;
  deleteLabel?: string;
  hint?: React.ReactNode;
};

const ENDPOINT_LABELS = {
  account: "Kasa / Banka",
  customer: "Müşteri",
  supplier: "Tedarikçi",
} as const;

const accountLabel = (a: EntryDialogAccount) => CASH_ACCOUNT_LABELS[a.kind] + " · " + a.name;

export function FinanceEntryDialog({
  open,
  onOpenChange,
  title,
  description = "Kasa, banka ve cari bakiyeler otomatik güncellenir.",
  value,
  onChange,
  accounts,
  customers,
  suppliers,
  categories,
  modes = ["in", "out", "expense", "dekont", "virman", "debit_note", "credit_note"],
  lock,
  transferParties = false,
  busy = false,
  submitLabel = "Kaydet",
  onSubmit,
  onDelete,
  deleteLabel = "Sil",
  hint,
}: FinanceEntryDialogProps) {
  const mode = value.mode;
  const noteMode = isNoteMode(mode);
  const dekontMode = isDekontMode(mode);
  const expenseMode = isExpenseMode(mode);
  /** Gider kaydı da bir kasa hareketidir: başlık serbest seçilir, dekont başlıkları sunulmaz. */
  const cashFlow = isCashFlowMode(mode) || expenseMode;
  const partyType = partyKind(value);
  const autoCategory = isCashFlowMode(mode) && !dekontMode ? derivedCategory(value) : null;
  const categoryOptions = allowedCategories(mode, categories);
  const category = cashFlow ? (autoCategory ?? resolveCategory(value)) : (categoryOptions[0] ?? "");
  /** Carisiz giderde ödeme biçimi seçilemez: her zaman kasadan ödenir. */
  const settlement = expenseSettlement(value);
  const cashOnly = expenseCashOnly(value);
  const needsAccount = !expenseMode || expenseNeedsAccount(value);
  const account = accounts.find((a) => a.id === value.account_id);
  const instrument = ["check", "note"].includes(account?.kind ?? "");
  const dekontKind = normalizeDekontKind(value.category);
  const dekontPair = dekontMode || isDekontCategory(value.category);
  const showDirection = dekontMode && dekontNeedsDirection(dekontKind);
  const endpointKinds: ("account" | "customer" | "supplier")[] = transferParties
    ? ["account", "customer", "supplier"]
    : ["account"];

  const set = (patch: Partial<FinanceEntryValues>) => onChange({ ...value, ...patch });

  function changeMode(nextMode: FinanceMode) {
    const next: FinanceEntryValues = {
      ...value,
      mode: nextMode,
      // Dekontta giriş ve çıkış birlikte kullanılır: seçili yön korunur.
      direction: hasDirectionChoice(nextMode) ? value.direction : modeDirection(nextMode),
    };
    if (nextMode === "virman" && !transferParties) {
      next.source_kind = "account";
      next.target_kind = "account";
      next.source_id = value.source_kind === "account" ? value.source_id : "";
      next.target_id = value.target_kind === "account" ? value.target_id : "";
    }
    if (isDekontMode(nextMode)) {
      // Dekont cari gerektirmez: cari bağlantısı ve otomatik başlık temizlenir.
      next.customer_id = NO_PARTY;
      next.supplier_id = NO_PARTY;
      next.out_party_kind = "none";
      if (!isDekontCategory(next.category)) {
        next.category = dekontCategoryOf(next.direction === "in" ? "incoming" : "outgoing");
      }
    } else if (isDekontCategory(next.category)) {
      // Dekont başlığı cari işlem listesinde görünmez; yön varsayılanına dönülür.
      next.category = next.direction === "in" ? COLLECTION_CATEGORY : FALLBACK_CATEGORY;
    }
    onChange({ ...next, category: resolveCategory(next) });
  }

  function changeDekontKind(kind: DekontKind) {
    const fixed = dekontDirection(kind);
    set({
      category: dekontCategoryOf(kind),
      ...(fixed ? { direction: fixed } : {}),
    });
  }

  function changeCustomer(customerId: string) {
    const next: FinanceEntryValues = { ...value, customer_id: customerId };
    onChange({ ...next, category: resolveCategory(next) });
  }

  function changeSupplier(supplierId: string) {
    const next: FinanceEntryValues = { ...value, supplier_id: supplierId };
    onChange({ ...next, category: resolveCategory(next) });
  }

  /**
   * Gider (Masraf) kaydında cari türü değişimi: müşteri ve tedarikçi aynı anda
   * bağlı kalamaz (`withPartyKind` diğerini temizler). Carisiz gidere dönülürse
   * seçili banka hesabı temizlenir ve ödeme biçimi kasadan ödemeye döner.
   */
  function changeExpenseParty(kind: FinancePartyKind) {
    const next = withPartyKind(value, kind);
    const chosen = accounts.find((a) => a.id === next.account_id);
    const clearAccount = Boolean(chosen) && !expenseAccountAllowed(chosen?.kind, next);
    onChange({
      ...next,
      ...(clearAccount ? { account_id: "" } : {}),
      ...(kind === "none" ? { expense_settlement: "account" as ExpenseSettlement } : {}),
    });
  }

  const accountList = accounts.filter((a) => a.active || a.id === value.account_id);
  const accountOptions = accountList.map((a) => ({ key: a.id, label: accountLabel(a) }));
  /** Carisiz giderde yalnızca kasa hesapları sunulur: banka havalesi yapılamaz. */
  const expenseAccountOptions = accountList
    .filter((a) => expenseAccountAllowed(a.kind, value))
    .map((a) => ({ key: a.id, label: accountLabel(a) }));
  const customerOptions = [
    { key: NO_PARTY, label: "Yok" },
    ...customers
      .filter((c) => c.active !== false || c.id === value.customer_id)
      .map((c) => ({ key: c.id, label: c.name })),
  ];
  const supplierOptions = [
    { key: NO_PARTY, label: "Yok" },
    ...suppliers
      .filter((s) => s.active !== false || s.id === value.supplier_id)
      .map((s) => ({ key: s.id, label: s.name })),
  ];
  const endpointOptions = (kind: string) => {
    const normalized = normalizeEndpointKind(kind);
    if (normalized === "customer") return customers.map((c) => ({ key: c.id, label: c.name }));
    if (normalized === "supplier") return suppliers.map((s) => ({ key: s.id, label: s.name }));
    return accountOptions;
  };

  /** Başlık (kategori) alanı: giriş / çıkış ve gider kayıtlarında ortaktır. */
  const categoryField = (
    <div className="space-y-1">
      <Label>Başlık / Kategori</Label>
      <Select
        value={category}
        disabled={Boolean(busy || Boolean(autoCategory))}
        onValueChange={(next) => set({ category: next })}
      >
        <SelectTrigger aria-label="Başlık / Kategori">
          <SelectValue placeholder="Başlık seçin" />
        </SelectTrigger>
        <SelectContent>
          {(autoCategory && !categoryOptions.includes(autoCategory)
            ? [autoCategory, ...categoryOptions]
            : categoryOptions
          ).map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="finance-mode">İşlem Türü</Label>
              <Select
                value={mode}
                disabled={Boolean(busy || lock?.mode)}
                onValueChange={(v) => changeMode(v as FinanceMode)}
              >
                <SelectTrigger id="finance-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {modes.map((m) => (
                    <SelectItem key={m} value={m}>
                      {FINANCE_MODE_LABELS[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {mode === "virman" ? (
              <>
                <div className="space-y-1">
                  <Label>Kimden (Kaynak Türü)</Label>
                  <Select
                    value={normalizeEndpointKind(value.source_kind)}
                    disabled={Boolean(busy || !transferParties)}
                    onValueChange={(v) => set({ source_kind: v, source_id: "" })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {endpointKinds.map((k) => (
                        <SelectItem key={k} value={k}>
                          {ENDPOINT_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Kimden (Kaynak Hesap / Cari)</Label>
                  <AccountSearch
                    title="Kimden (Kaynak Hesap / Cari)"
                    hideLabel
                    disabled={Boolean(busy || lock?.party)}
                    placeholder="Seçin…"
                    value={value.source_id}
                    onChange={(source_id) => set({ source_id })}
                    options={endpointOptions(value.source_kind)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Kime (Hedef Türü)</Label>
                  <Select
                    value={normalizeEndpointKind(value.target_kind)}
                    disabled={Boolean(busy || !transferParties)}
                    onValueChange={(v) => set({ target_kind: v, target_id: "" })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {endpointKinds.map((k) => (
                        <SelectItem key={k} value={k}>
                          {ENDPOINT_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Kime (Hedef Hesap / Cari)</Label>
                  <AccountSearch
                    title="Kime (Hedef Hesap / Cari)"
                    hideLabel
                    disabled={Boolean(busy || lock?.party)}
                    placeholder="Seçin…"
                    value={value.target_id}
                    onChange={(target_id) => set({ target_id })}
                    options={endpointOptions(value.target_kind)}
                  />
                </div>
              </>
            ) : noteMode ? (
              <>
                <div className="space-y-1">
                  <Label>Cari Türü</Label>
                  <Select
                    value={value.party_kind}
                    disabled={Boolean(busy || lock?.party)}
                    onValueChange={(v) =>
                      set({ party_kind: v as "customer" | "supplier", party_id: "" })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="customer">Müşteri</SelectItem>
                      <SelectItem value="supplier">Tedarikçi</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Cari</Label>
                  <AccountSearch
                    title="Cari"
                    hideLabel
                    disabled={Boolean(busy || lock?.party)}
                    placeholder="Cari seçin…"
                    value={value.party_id}
                    onChange={(party_id) => set({ party_id })}
                    options={
                      value.party_kind === "customer"
                        ? customers.map((c) => ({ key: c.id, label: c.name }))
                        : suppliers.map((s) => ({ key: s.id, label: s.name }))
                    }
                  />
                </div>
              </>
            ) : expenseMode ? (
              <>
                <div className="space-y-1">
                  <Label>Cari (isteğe bağlı)</Label>
                  <Select
                    value={partyType}
                    disabled={Boolean(busy || lock?.party)}
                    onValueChange={(v) => changeExpenseParty(v as FinancePartyKind)}
                  >
                    <SelectTrigger aria-label="Cari türü">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Yok (carisiz gider)</SelectItem>
                      <SelectItem value="customer">Müşteri</SelectItem>
                      <SelectItem value="supplier">Tedarikçi</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {partyType !== "none" && (
                  <div className="space-y-1">
                    <Label>{partyType === "supplier" ? "Tedarikçi" : "Müşteri"}</Label>
                    <AccountSearch
                      title={partyType === "supplier" ? "Tedarikçi" : "Müşteri"}
                      hideLabel
                      disabled={Boolean(busy || lock?.party)}
                      placeholder="Cari seçin…"
                      value={
                        partyType === "supplier"
                          ? value.supplier_id || NO_PARTY
                          : value.customer_id || NO_PARTY
                      }
                      onChange={(id) =>
                        onChange(
                          withPartyKind(
                            value,
                            partyType === "supplier" ? "supplier" : "customer",
                            id,
                          ),
                        )
                      }
                      options={partyType === "supplier" ? supplierOptions : customerOptions}
                    />
                  </div>
                )}
                {partyType !== "none" && (
                  <div className="space-y-1">
                    <Label>Ödeme</Label>
                    <Select
                      value={settlement}
                      disabled={Boolean(busy || lock?.account)}
                      onValueChange={(v) => set({ expense_settlement: v as ExpenseSettlement })}
                    >
                      <SelectTrigger aria-label="Ödeme biçimi">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="account">Kasa / bankadan ödendi</SelectItem>
                        <SelectItem value="deferred">Ödeme yapılmadı (cariye işle)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {needsAccount && (
                  <div className="space-y-1">
                    <Label>Kasa / Banka Hesabı</Label>
                    <AccountSearch
                      title="Kasa / Banka Hesabı"
                      hideLabel
                      disabled={Boolean(busy || lock?.account)}
                      placeholder={cashOnly ? "Kasa seçin…" : "Hesap seçin…"}
                      value={value.account_id}
                      onChange={(account_id) => set({ account_id })}
                      options={expenseAccountOptions}
                    />
                  </div>
                )}
                {categoryField}
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <Label>Kasa / Banka Hesabı</Label>
                  <AccountSearch
                    title="Kasa / Banka Hesabı"
                    hideLabel
                    disabled={Boolean(busy || lock?.account)}
                    placeholder="Hesap seçin…"
                    value={value.account_id}
                    onChange={(account_id) => set({ account_id })}
                    options={accountOptions}
                  />
                </div>
                {!dekontMode && categoryField}
                {dekontMode && (
                  <>
                    <div className="space-y-1">
                      <Label>Dekont türü</Label>
                      <Select
                        value={dekontKind}
                        disabled={Boolean(busy || lock?.mode)}
                        onValueChange={(v) => changeDekontKind(v as DekontKind)}
                      >
                        <SelectTrigger aria-label="Dekont türü">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DEKONT_KINDS.map((kind) => (
                            <SelectItem key={kind} value={kind}>
                              {DEKONT_KIND_LABELS[kind]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {showDirection && (
                      <div className="space-y-1">
                        <Label>Hareket yönü</Label>
                        <Select
                          value={value.direction}
                          disabled={Boolean(busy)}
                          onValueChange={(v) => set({ direction: v as "in" | "out" })}
                        >
                          <SelectTrigger aria-label="Hareket yönü">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="in">Giriş (hesaba para girer)</SelectItem>
                            <SelectItem value="out">Çıkış (hesaptan para çıkar)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div className="space-y-1">
                      <Label htmlFor="dekont-no">Dekont / işlem no</Label>
                      <Input
                        id="dekont-no"
                        maxLength={80}
                        disabled={Boolean(busy)}
                        placeholder="İsteğe bağlı (banka referansı)"
                        value={value.document_no}
                        onChange={(e) => set({ document_no: e.target.value })}
                      />
                    </div>
                  </>
                )}
                {mode === "in" && (
                  <>
                    <div className="space-y-1">
                      <Label>Müşteri (isteğe bağlı)</Label>
                      <AccountSearch
                        title="Müşteri"
                        hideLabel
                        disabled={Boolean(busy || lock?.party)}
                        value={value.customer_id || NO_PARTY}
                        onChange={changeCustomer}
                        options={customerOptions}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Tedarikçi (isteğe bağlı)</Label>
                      <AccountSearch
                        title="Tedarikçi"
                        hideLabel
                        disabled={Boolean(busy || lock?.party)}
                        value={value.supplier_id || NO_PARTY}
                        onChange={changeSupplier}
                        options={supplierOptions}
                      />
                    </div>
                  </>
                )}
                {mode === "out" && (
                  <>
                    <div className="space-y-1">
                      <Label>Cari Türü</Label>
                      <Select
                        value={partyType}
                        disabled={Boolean(busy || lock?.party)}
                        onValueChange={(v) => onChange(withPartyKind(value, v as FinancePartyKind))}
                      >
                        <SelectTrigger aria-label="Cari türü">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Yok (yalnızca gider)</SelectItem>
                          <SelectItem value="customer">Müşteri (iade)</SelectItem>
                          <SelectItem value="supplier">Tedarikçi (ödeme)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>{partyType === "supplier" ? "Tedarikçi" : "Müşteri"}</Label>
                      <AccountSearch
                        title={partyType === "supplier" ? "Tedarikçi" : "Müşteri"}
                        hideLabel
                        disabled={Boolean(busy || lock?.party || partyType === "none")}
                        placeholder={
                          partyType === "none" ? "Önce cari türünü seçin" : "Cari seçin…"
                        }
                        value={
                          partyType === "supplier"
                            ? value.supplier_id || NO_PARTY
                            : value.customer_id || NO_PARTY
                        }
                        onChange={(id) =>
                          onChange(
                            withPartyKind(
                              value,
                              partyType === "supplier" ? "supplier" : "customer",
                              id,
                            ),
                          )
                        }
                        options={partyType === "supplier" ? supplierOptions : customerOptions}
                      />
                    </div>
                  </>
                )}
                {instrument && (
                  <div className="space-y-1">
                    <Label>Vade tarihi</Label>
                    <Input
                      type="date"
                      value={value.due_date}
                      onChange={(e) => set({ due_date: e.target.value })}
                    />
                  </div>
                )}
                {(instrument || (dekontPair && !dekontMode)) && (
                  <div className="space-y-1">
                    <Label>{dekontPair ? "Dekont / işlem no" : "Belge / çek no"}</Label>
                    <Input
                      maxLength={80}
                      value={value.document_no}
                      onChange={(e) => set({ document_no: e.target.value })}
                    />
                  </div>
                )}
              </>
            )}

            <div className="space-y-1">
              <Label htmlFor="finance-date">Tarih</Label>
              <Input
                id="finance-date"
                type="date"
                required
                disabled={Boolean(busy || lock?.date)}
                value={value.date}
                onChange={(e) => set({ date: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="finance-amount">Tutar (₺)</Label>
              <Input
                id="finance-amount"
                type="number"
                required
                min="0.01"
                step="0.01"
                disabled={Boolean(busy || lock?.amount)}
                value={value.amount}
                onChange={(e) => set({ amount: e.target.value })}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="finance-note">Açıklama</Label>
              <Input
                id="finance-note"
                maxLength={400}
                disabled={Boolean(busy || lock?.description)}
                placeholder="İsteğe bağlı açıklama"
                value={value.description}
                onChange={(e) => set({ description: e.target.value })}
              />
            </div>
          </div>
          {autoCategory && !lock?.party && (
            <p className="text-xs text-muted-foreground">
              Seçilen cariye göre başlık otomatik “{autoCategory}” olarak atanır.
            </p>
          )}
          {dekontMode && (
            <p className="text-xs text-muted-foreground">
              Dekont kaydı cari bakiyesi oluşturmaz; yalnızca seçilen kasa / banka hesabının
              bakiyesini günceller. Kâr-zarar raporunda yalnızca “Banka masrafı / komisyon” dekontu
              işletme gideri sayılır.
            </p>
          )}
          {expenseMode && (
            <p className="text-xs text-muted-foreground">
              Carisiz giderlerde banka havalesi yapılamaz, yalnızca Kasa seçilebilir.
              {partyType !== "none" && settlement === "deferred"
                ? " “Ödeme yapılmadı (cariye işle)” seçildiğinde kasa / banka bakiyesi değişmez; gider tutarı seçilen cariye borç olarak işlenir."
                : " Cari seçildiğinde gider tutarı seçilen kasa / banka hesabından düşülür ve cari ekstresine tahakkuk + ödeme olarak işlenir; gider raporunda bir kez sayılır."}
            </p>
          )}
          {hint}
          <div className="sticky -bottom-6 z-10 -mx-6 flex flex-col-reverse gap-2 border-t bg-background px-6 py-3 sm:flex-row sm:justify-end">
            {onDelete && (
              <Button
                type="button"
                variant="destructive"
                className="sm:mr-auto"
                disabled={busy}
                onClick={onDelete}
              >
                <Trash2 />
                {deleteLabel}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Vazgeç
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
