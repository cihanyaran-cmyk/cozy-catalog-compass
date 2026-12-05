/**
 * Kasa / banka hesabı ekstresi (hesap detay) hesapları.
 * Sayfa ile Excel / yazdırma çıktısı aynı satırları kullanır; yürüyen bakiye
 * hesabın güncel bakiyesiyle hizalanır (iptal edilen hareketler sayılmaz).
 */
import { inDayRange } from "./customer-collections";
import {
  cleanEntryDescription,
  isPaymentCategory,
  paymentCategoryLabel,
  paymentDescriptionLabel,
  transferCounterpart,
  transferRowTitle,
  uuidFromText,
  type TransferLike,
} from "./finance-entry";

export type StatementAccount = {
  id: string;
  name: string;
  kind: string;
  balance?: number | string | null;
};

export type StatementMovement = {
  id: string;
  account_id: string;
  direction: string;
  amount: number | string;
  category?: string | null;
  description?: string | null;
  created_at?: string | null;
  ref_type?: string | null;
  ref_id?: string | null;
  cancelled_at?: string | null;
};

export type StatementTransfer = TransferLike & { description?: string | null };

/** `"cash:<id>"`, `"customer:<id>"`, `"supplier:<id>"` anahtarlarıyla ad çözümü. */
export type StatementNames = ReadonlyMap<string, string>;

export type AccountStatementRow = {
  id: string;
  date: string;
  title: string;
  /** Virman satırlarında karşı hesabın adı (biliniyorsa). */
  counterpart?: string;
  description: string;
  inAmount: number;
  outAmount: number;
  run: number;
  isTransfer: boolean;
};

export type AccountStatement = {
  rows: AccountStatementRow[];
  opening: number;
  closing: number;
  totalIn: number;
  totalOut: number;
};

/** Ekstre tablosu sıralaması: `asc` eskiden yeniye (varsayılan), `desc` yeniden eskiye. */
export type StatementSortOrder = "asc" | "desc";

export const STATEMENT_SORT_LABELS: Record<StatementSortOrder, string> = {
  asc: "Eskiden yeniye",
  desc: "Yeniden eskiye",
};

/**
 * Ekstre satırlarını seçilen yönde dizer. `run` (yürüyen bakiye) değerleri
 * kronolojik hesaplandığı için sıra değişse de aynı kalır.
 */
export function sortStatementRows<T extends AccountStatementRow>(
  rows: readonly T[],
  order: StatementSortOrder = "asc",
): T[] {
  return order === "desc" ? [...rows].reverse() : [...rows];
}

const money = (value: number) => Math.round(value * 100) / 100;
const effectOf = (movement: StatementMovement) =>
  (movement.direction === "in" ? 1 : -1) * Number(movement.amount ?? 0);

/** Hareketin bağlı olduğu virmanı bulur (yeni kayıtlarda `ref_id`, eskilerde açıklamadaki kimlik). */
export function statementTransferFor(
  movement: StatementMovement,
  transfers: ReadonlyMap<string, StatementTransfer>,
): StatementTransfer | null {
  const ref = movement.ref_type ?? "";
  const id =
    ref.startsWith("virman") && movement.ref_id
      ? movement.ref_id
      : uuidFromText(movement.description);
  if (!id) return null;
  return transfers.get(id) ?? null;
}

/**
 * Hesap ekstresi satırlarını üretir.
 * `currentBalance` verilirse bakiye serisi hesap kartındaki tutarla kapanır.
 */
export function buildAccountStatement({
  accountId,
  movements,
  transfers = [],
  accounts = [],
  names = new Map<string, string>(),
  currentBalance,
  from = "",
  to = "",
}: {
  accountId: string;
  movements: readonly StatementMovement[];
  transfers?: readonly StatementTransfer[];
  accounts?: readonly StatementAccount[];
  names?: StatementNames;
  currentBalance?: number | string | null;
  from?: string;
  to?: string;
}): AccountStatement {
  const accountMap = new Map(accounts.map((account) => [account.id, account]));
  const transferMap = new Map(transfers.map((transfer) => [String(transfer.id), transfer]));
  const ordered = movements
    .filter((movement) => movement.account_id === accountId && !movement.cancelled_at)
    .sort(
      (a, b) =>
        new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime() ||
        a.id.localeCompare(b.id),
    );
  const totalEffect = money(ordered.reduce((sum, movement) => sum + effectOf(movement), 0));
  const balance =
    currentBalance === null || currentBalance === undefined ? Number.NaN : Number(currentBalance);
  const offset = Number.isFinite(balance) ? money(balance - totalEffect) : 0;

  const rows: AccountStatementRow[] = [];
  let running = offset;
  let opening = offset;
  let totalIn = 0;
  let totalOut = 0;

  for (const movement of ordered) {
    running = money(running + effectOf(movement));
    const date = movement.created_at ?? "";
    if (from && date && !inDayRange(date, from, "")) {
      // Aralık öncesi hareketler yalnızca devreden bakiyeyi oluşturur.
      opening = running;
      continue;
    }
    if (to && date && !inDayRange(date, "", to)) {
      if (new Date(date) > new Date(to + "T23:59:59+03:00")) break;
      continue;
    }

    const transfer = statementTransferFor(movement, transferMap);
    const other = transfer ? transferCounterpart(transfer, movement.account_id) : null;
    const otherKind = other
      ? other.kind === "cash"
        ? (accountMap.get(other.id)?.kind ?? "cash")
        : other.kind
      : "";
    const title = transfer
      ? transferRowTitle({
          ownKind: accountMap.get(movement.account_id)?.kind,
          direction: movement.direction,
          otherKind,
          otherName: other ? names.get(other.kind + ":" + other.id) : "",
        })
      : paymentCategoryLabel(movement.category) ||
        (movement.direction === "in" ? "Giriş" : "Çıkış");
    const counterpart = other ? (names.get(other.kind + ":" + other.id) ?? "") : "";
    const amount = Number(movement.amount ?? 0);
    if (movement.direction === "in") totalIn = money(totalIn + amount);
    else totalOut = money(totalOut + amount);
    rows.push({
      id: movement.id,
      date,
      title,
      counterpart,
      description: transfer
        ? cleanEntryDescription(movement.description)
        : isPaymentCategory(movement.category)
          ? paymentDescriptionLabel(String(movement.description ?? "").trim())
          : String(movement.description ?? "").trim(),
      inAmount: movement.direction === "in" ? amount : 0,
      outAmount: movement.direction === "out" ? amount : 0,
      run: running,
      isTransfer: Boolean(transfer),
    });
  }

  const last = rows[rows.length - 1];
  return {
    rows,
    opening,
    closing: last ? last.run : money(opening),
    totalIn,
    totalOut,
  };
}
