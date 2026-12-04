/**
 * Satış özeti sekmesinin net kartları: dönem toplam tahsilatı, kalan alacağı ve
 * net kârı.
 *
 * Kurallar:
 *  - Ciro ve brüt kâr gelir tablosundan gelir (`incomeStatement`): ciro belge
 *    indirimi düşülmüş, nakliye / montaj dahil; brüt kâr = KDV hariç ciro − SMM
 *    (adet × güncel alış fiyatı).
 *  - Toplam tahsilat yalnızca nakit + kart + havale tutarlarıdır. Diğer
 *    yöntemler kartlara girmez; bilgi olarak `otherCollections` döner.
 *  - Tahsilatlar KDV dahil gerçek ödemelerdir. Bu yüzden kalan alacak, iskonto
 *    düşülmüş ve KDV DAHİL cirodan hesaplanır; KDV hariç ciroyla karşılaştırmak
 *    her dönemi tahsil edilmiş gösterirdi.
 *  - Kalan alacak `max(0, ciro − tahsilat)`; fazla tahsilat (avans / önceki
 *    dönem alacağı) `receivableDifference` ile negatif bildirilir.
 *  - Net kâr = brüt kâr − işletme giderleri − personel giderleri. Personel
 *    giderleri işletme giderlerinin içinde olduğu için ayrı toplanır, iki kez
 *    düşülmez. Cari hareketleri, virmanlar ve ortak ödemeleri gider değildir
 *    (bkz. `expense-report`).
 *
 * Bu modül yalnızca okuma sonuçlarını hesaplar; stok, bakiye veya belge yazmaz.
 */
import { incomeStatement, type PnlDocument } from "./balance-sheet";
import {
  PERSONNEL_EXPENSE_CATEGORY,
  expenseTotalOfTitle,
  roundMoney,
  type ExpenseCounterpart,
  type ExpenseMovement,
  type ExpenseRow,
} from "./expense-report";

const num = (value: number | string | null | undefined) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Tahsilat yöntemi toplamları (`collectionsByMethod` çıktısı). */
export type MethodTotals = {
  cash?: number | string | null;
  card?: number | string | null;
  transfer?: number | string | null;
  other?: number | string | null;
};

/** Satış kalemi satırı; ilişkiden gelen belge bilgisiyle. */
export type SaleItemRow = {
  quantity: number | string;
  shipped_qty?: number | string | null;
  line_total: number | string;
  vat_rate: number | string;
  purchase_price?: number | string | null;
  sales: SaleDocumentRow | null;
};

/** Kalemin bağlı olduğu onaylı satış / sipariş belgesi. */
export type SaleDocumentRow = {
  id: string;
  total: number | string;
  subtotal?: number | string | null;
  discount?: number | string | null;
};

/**
 * Kalem satırlarını belge bazında gruplar: belge indirimi, nakliye ve montaj
 * belge düzeyinde olduğu için ciro her belgede bir kez hesaplanmalıdır.
 */
export function toPnlDocuments(rows: readonly SaleItemRow[]): PnlDocument[] {
  const grouped = new Map<string, { doc: SaleDocumentRow; lines: SaleItemRow[] }>();
  for (const row of rows) {
    const doc = row.sales;
    if (!doc?.id) continue;
    const entry = grouped.get(doc.id) ?? { doc, lines: [] };
    entry.lines.push(row);
    grouped.set(doc.id, entry);
  }
  return [...grouped.values()].map(({ doc, lines }) => ({
    id: doc.id,
    total: num(doc.total),
    subtotal: doc.subtotal ?? lines.reduce((sum, line) => sum + num(line.line_total), 0),
    discount: num(doc.discount),
    sale_items: lines.map((line) => ({
      quantity: line.quantity,
      shipped_qty: line.shipped_qty ?? null,
      line_total: line.line_total,
      vat_rate: line.vat_rate,
      purchase_price: line.purchase_price ?? 0,
    })),
  }));
}

/** Kasa hareketinin bağlı olduğu cari transferi (karşı uç türü için). */
export type TransferRow = { id: string; source_kind: string; target_kind: string };

/**
 * Virman kaydının karşı ucu müşteri / tedarikçi mi? Eski kayıtlarda kategori
 * boş ya da `Virman` iken hareketin gider sayılıp sayılmayacağını belirler
 * (bkz. `expenseTitle`).
 */
export function transferCounterpartOf(
  movement: ExpenseMovement,
  transfers: readonly TransferRow[],
): ExpenseCounterpart {
  if (!movement.ref_id) return null;
  const transfer = transfers.find((t) => t.id === movement.ref_id);
  if (!transfer) return null;
  if (transfer.source_kind === "customer" || transfer.target_kind === "customer") return "customer";
  if (transfer.source_kind === "supplier" || transfer.target_kind === "supplier") return "supplier";
  return null;
}

export type SalesOverview = {
  /** Nakit + kart + havale tahsilatı. */
  totalCollections: number;
  /** Kartlara girmeyen diğer yöntemlerdeki tahsilat. */
  otherCollections: number;
  /** İskonto düşülmüş ciro (KDV dahil) — kalan alacağın tabanı. */
  revenue: number;
  /** İskonto düşülmüş ciro (KDV hariç). */
  netRevenue: number;
  /** `max(0, ciro − tahsilat)`: dönem içinde tahsil edilmemiş tutar. */
  remainingReceivable: number;
  /** `ciro − tahsilat`; negatifse fazla tahsilat var. */
  receivableDifference: number;
  /** Brüt kâr (KDV hariç ciro − SMM). */
  grossProfit: number;
  /** Personel dahil işletme giderleri. */
  operatingExpenses: number;
  /** Personel giderleri (işletme giderlerinin içinde). */
  personnelExpenses: number;
  /** Personel dışındaki işletme giderleri. */
  otherOperatingExpenses: number;
  /** Brüt kâr − işletme giderleri − personel giderleri (zararda negatif). */
  netProfit: number;
};

/**
 * Dönem satış özeti: belgelerden ciro / brüt kâr, gider satırlarından işletme
 * giderleri ve tahsilatlardan toplam tahsilat + kalan alacak.
 */
export function salesOverview(
  input: {
    documents?: readonly PnlDocument[];
    expenses?: readonly ExpenseRow[];
    collections?: MethodTotals;
  } = {},
): SalesOverview {
  const expenses = [...(input.expenses ?? [])];
  const statement = incomeStatement({ documents: input.documents ?? [], expenses });
  const personnelExpenses = expenseTotalOfTitle(expenses, PERSONNEL_EXPENSE_CATEGORY);
  const otherOperatingExpenses = roundMoney(statement.operatingExpenses - personnelExpenses);
  const collections = input.collections ?? {};
  const totalCollections = roundMoney(
    num(collections.cash) + num(collections.card) + num(collections.transfer),
  );
  const receivableDifference = roundMoney(statement.revenue - totalCollections);
  return {
    totalCollections,
    otherCollections: roundMoney(num(collections.other)),
    revenue: statement.revenue,
    netRevenue: statement.netRevenue,
    remainingReceivable: roundMoney(Math.max(0, receivableDifference)),
    receivableDifference,
    grossProfit: statement.grossProfit,
    operatingExpenses: statement.operatingExpenses,
    personnelExpenses,
    otherOperatingExpenses,
    netProfit: roundMoney(statement.grossProfit - otherOperatingExpenses - personnelExpenses),
  };
}
