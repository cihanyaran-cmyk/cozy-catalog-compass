/**
 * Bilanço & kâr / zarar kokpiti hesapları (yalnızca okuma).
 *
 * Gelir tablosu katmanları (`incomeStatement`):
 *  1. **Ciro** — onaylı belgelerin toplamı: KDV dahil, belge indirimi düşülmüş,
 *     nakliye ve montaj dahil (`sales.total`, bkz. `saleTotals`).
 *  2. **KDV** — belge toplamının kalem KDV oranlarına göre ayrışan payı. Nakliye,
 *     montaj ve belge indirimi kalemlerin KDV karışımıyla aynı oranda yansıtılır.
 *  3. **SMM** — satılan kalem adedi × ürün alış fiyatı. Alış fiyatı ürünün güncel
 *     değeridir (stok değerleme kaydı yok), bu yüzden tahmindir.
 *  4. **Brüt kâr** = KDV hariç ciro − SMM.
 *  5. **İşletme giderleri** — `expense-report` süzgecinden geçen kasa / banka
 *     çıkışları; cari ödemeleri ve virmanlar gider değildir. Dekontlarda yalnızca
 *     `Banka masrafı / komisyon` gider sayılır (açılış/devir, virman ve kasa sayım
 *     düzeltmesi gider değil — bkz. `dekont.ts`).
 *  6. **Net kâr** = işletme kârı: vergi, amortisman ve dönem sonu stok değerleme
 *     kaydı tutulmadığı için ayrıca düşülmez.
 *
 * **Gelecek teslim havuzu** — henüz sevk edilmemiş kalemlerin KDV hariç satış
 * tutarı ve alış maliyeti. Kalan pay kalem bazında oransal dağıtılır (aynı mantık:
 * `unshippedValue`); teslim edilen kısım ciroya zaten yazıldığı için havuza girmez.
 *
 * Bu dosya hiçbir stok, bakiye veya belge yazmaz; tüm işlemler mevcut role-checked
 * veritabanı fonksiyonlarından geçmeye devam eder.
 */
import { DEKONT_KIND_CATEGORIES } from "./dekont";
import { groupExpenses, roundMoney, type ExpenseGroup, type ExpenseRow } from "./expense-report";

const num = (value: number | string | null | undefined) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Kâr / zarar hesabına giren satış kalemi (ilişkiden gelen alış fiyatı dahil). */
export type PnlLine = {
  quantity: number | string;
  shipped_qty?: number | string | null;
  line_total: number | string;
  vat_rate: number | string;
  purchase_price?: number | string | null;
};

/** Onaylı satış / sipariş belgesi. */
export type PnlDocument = {
  id?: string;
  total: number | string;
  subtotal?: number | string | null;
  discount?: number | string | null;
  sale_items?: readonly PnlLine[] | null;
};

/** Kalemin KDV hariç tutarı. Oran geçersizse tutar olduğu gibi alınır. */
export function lineNet(line: PnlLine): number {
  const gross = num(line.line_total);
  const rate = num(line.vat_rate);
  if (rate <= -100) return gross;
  return gross / (1 + rate / 100);
}


/** Belgenin ciro, KDV, maliyet ve sevk edilmemiş (kalan) payları. */
export type DocumentMoney = {
  /** Belge toplamı: KDV dahil, indirim sonrası, nakliye + montaj dahil. */
  gross: number;
  /** Aynı toplamın KDV hariç payı. */
  net: number;
  vat: number;
  /** Kalem toplamı (belge indirimi ve nakliye / montaj öncesi, KDV dahil). */
  subtotal: number;
  /** Belge düzeyi indirim. */
  discount: number;
  /** Satılan kalemlerin alış maliyeti (adet × alış fiyatı). */
  cost: number;
  quantity: number;
  shippedQuantity: number;
  /** Sevk edilmemiş adet, KDV dahil tutar, KDV hariç tutar ve maliyeti. */
  pendingQuantity: number;
  pendingGross: number;
  pendingNet: number;
  pendingCost: number;
};

/** Belgeyi ciro / KDV / maliyet / kalan teslim parçalarına ayırır. */
export function documentMoney(doc: PnlDocument): DocumentMoney {
  const lines = doc.sale_items ?? [];
  let subtotal = 0;
  let netItems = 0;
  let cost = 0;
  let quantity = 0;
  let shipped = 0;
  let pendingCost = 0;
  for (const line of lines) {
    const qty = Math.max(0, num(line.quantity));
    const shippedQty = Math.min(qty, Math.max(0, num(line.shipped_qty)));
    const lineTotal = num(line.line_total);
    const unitCost = num(line.purchase_price);
    subtotal += lineTotal;
    netItems += lineNet(line);
    cost += qty * unitCost;
    quantity += qty;
    shipped += shippedQty;
    pendingCost += (qty - shippedQty) * unitCost;
  }
  const gross = roundMoney(num(doc.total));
  // Nakliye / montaj ve belge indirimi kalemlerin KDV karışımıyla oransal ayrışır.
  const net = roundMoney(subtotal > 0 ? (gross * netItems) / subtotal : gross);
  const pendingRatio = quantity > 0 ? Math.min(1, Math.max(0, (quantity - shipped) / quantity)) : 0;
  return {
    gross,
    net,
    vat: roundMoney(gross - net),
    subtotal: roundMoney(subtotal),
    discount: roundMoney(num(doc.discount)),
    cost: roundMoney(cost),
    quantity,
    shippedQuantity: shipped,
    pendingQuantity: roundMoney(quantity - shipped),
    pendingGross: roundMoney(gross * pendingRatio),
    pendingNet: roundMoney(net * pendingRatio),
    pendingCost: roundMoney(pendingCost),
  };
}

/** Gelir tablosu — katman katman kâr / zarar. */
export type IncomeStatement = {
  documentCount: number;
  /** Satılan adet. */
  quantity: number;
  /** Kalem toplamı (indirim öncesi, KDV dahil). */
  subtotal: number;
  /** Verilen belge indirimleri. */
  discount: number;
  /** Ciro (KDV dahil, indirim sonrası). */
  revenue: number;
  vat: number;
  /** Ciro (KDV hariç). */
  netRevenue: number;
  /** SMM — satılan malın alış maliyeti. */
  cost: number;
  grossProfit: number;
  grossMarginPct: number;
  expenseGroups: ExpenseGroup[];
  expenseCount: number;
  operatingExpenses: number;
  /** İşletme giderleri içindeki banka masrafı / komisyon dekontları. */
  bankFees: number;
  operatingProfit: number;
  operatingMarginPct: number;
  /** Vergi / amortisman kaydı olmadığı için işletme kârına eşittir. */
  netProfit: number;
  netMarginPct: number;
  pending: PendingPool;
};

/** Gelecek teslim havuzu: sevk edilmemiş kalemlerin kalan cirosu ve maliyeti. */
export type PendingPool = {
  documentCount: number;
  quantity: number;
  /** KDV dahil kalan tutar (tahsil edilecek ciro). */
  revenue: number;
  /** KDV hariç kalan tutar. */
  net: number;
  /** Kalan kalemlerin alış maliyeti. */
  cost: number;
  /** Kalan işin brüt kâr beklentisi (KDV hariç). */
  grossProfit: number;
};

const percent = (part: number, base: number) => (base > 0 ? roundMoney((part / base) * 100) : 0);

/**
 * Onaylı belgelerden ve işletme giderlerinden gelir tablosu üretir.
 * Giderler `expenseRowsOf` çıktısıdır; cari hareketleri, virmanlar ve gider
 * olmayan dekontlar orada zaten elenir (bkz. `expense-report`).
 */
export function incomeStatement(input: {
  documents: readonly PnlDocument[];
  expenses?: readonly ExpenseRow[];
}): IncomeStatement {
  let subtotal = 0;
  let discount = 0;
  let revenue = 0;
  let net = 0;
  let cost = 0;
  let quantity = 0;
  const pending: PendingPool = {
    documentCount: 0,
    quantity: 0,
    revenue: 0,
    net: 0,
    cost: 0,
    grossProfit: 0,
  };
  for (const doc of input.documents) {
    const money = documentMoney(doc);
    subtotal += money.subtotal;
    discount += money.discount;
    revenue += money.gross;
    net += money.net;
    cost += money.cost;
    quantity += money.quantity;
    if (money.pendingQuantity > 0) {
      pending.documentCount += 1;
      pending.quantity += money.pendingQuantity;
      pending.revenue += money.pendingGross;
      pending.net += money.pendingNet;
      pending.cost += money.pendingCost;
    }
  }
  const expenseGroups = groupExpenses([...(input.expenses ?? [])]);
  const operatingExpenses = roundMoney(
    expenseGroups.reduce((sum, group) => sum + group.total, 0),
  );
  const bankFees = roundMoney(
    expenseGroups.find((group) => group.title === DEKONT_KIND_CATEGORIES.bank_fee)?.total ?? 0,
  );
  const netRevenue = roundMoney(net);
  const costTotal = roundMoney(cost);
  const grossProfit = roundMoney(netRevenue - costTotal);
  const netProfit = roundMoney(grossProfit - operatingExpenses);
  return {
    documentCount: input.documents.length,
    quantity: roundMoney(quantity),
    subtotal: roundMoney(subtotal),
    discount: roundMoney(discount),
    revenue: roundMoney(revenue),
    vat: roundMoney(revenue - netRevenue),
    netRevenue,
    cost: costTotal,
    grossProfit,
    grossMarginPct: percent(grossProfit, netRevenue),
    expenseGroups,
    expenseCount: expenseGroups.reduce((count, group) => count + group.count, 0),
    operatingExpenses,
    bankFees,
    operatingProfit: netProfit,
    operatingMarginPct: percent(netProfit, netRevenue),
    netProfit,
    netMarginPct: percent(netProfit, netRevenue),
    pending: {
      ...pending,
      quantity: roundMoney(pending.quantity),
      revenue: roundMoney(pending.revenue),
      net: roundMoney(pending.net),
      cost: roundMoney(pending.cost),
      grossProfit: roundMoney(pending.net - pending.cost),
    },
  };
}

/** Bilanço hesabına giren kasa / banka / çek-senet hesabı. */
export type AccountBalance = { kind: string; balance: number | string };

/** Bilanço girdileri; cari, stok ve personel bakiyeleri hazır toplanır. */
export type BalanceSheetInput = {
  accounts?: readonly AccountBalance[];
  /** Müşteri alacakları (pozitif bakiyeler). */
  receivable?: number;
  /** Stok değeri (adet × alış fiyatı). */
  stock?: number;
  /** Tedarikçi borçları (pozitif bakiyeler). */
  payable?: number;
  /** Personel / ortak bakiyeleri: (+) işletme borçlu, (−) kişi işletmeye borçlu. */
  personnel?: number;
};

export type BalanceLine = { key: string; label: string; amount: number };

/**
 * İki kolonlu bilanço: varlıklar (kasa, banka, çek/senet, müşteri alacağı, stok)
 * ve borçlar (tedarikçi, personel/ortak). Personel bakiyesi negatifse varlık
 * kalemi olarak yazılır. Öz kaynak = varlık − borç; muhasebe defteri tutulmadığı
 * için denkleştirici kalemdir, `difference` bunu doğrular.
 */
export type BalanceSheet = {
  cash: number;
  bank: number;
  instruments: number;
  /** Kasa + banka. */
  cashTotal: number;
  assets: BalanceLine[];
  assetTotal: number;
  liabilities: BalanceLine[];
  liabilityTotal: number;
  /** Varlık − borç. */
  equity: number;
  /** Müşteri alacağı − tedarikçi borcu (net cari pozisyon). */
  netReceivable: number;
  /** Varlık toplamı − (borç toplamı + öz kaynak); her zaman 0. */
  difference: number;
};

/** Kasa / banka / çek-senet hesaplarını iki kolonlu bilançoya çevirir. */
export function balanceSheet(input: BalanceSheetInput = {}): BalanceSheet {
  let cash = 0;
  let bank = 0;
  let instruments = 0;
  for (const account of input.accounts ?? []) {
    const kind = (account.kind ?? "").trim();
    const amount = num(account.balance);
    if (kind === "cash") cash += amount;
    else if (kind === "bank") bank += amount;
    else instruments += amount;
  }
  cash = roundMoney(cash);
  bank = roundMoney(bank);
  instruments = roundMoney(instruments);
  const receivable = roundMoney(input.receivable ?? 0);
  const stock = roundMoney(input.stock ?? 0);
  const payable = roundMoney(input.payable ?? 0);
  const personnel = roundMoney(input.personnel ?? 0);

  const assets: BalanceLine[] = [
    { key: "cash", label: "Kasa", amount: cash },
    { key: "bank", label: "Banka", amount: bank },
    { key: "instruments", label: "Çek / Senet", amount: instruments },
    { key: "receivable", label: "Müşteri alacakları", amount: receivable },
    { key: "stock", label: "Stok (alış değeri)", amount: stock },
  ];
  const liabilities: BalanceLine[] = [
    { key: "payable", label: "Tedarikçi borçları", amount: payable },
  ];
  if (personnel > 0) {
    liabilities.push({ key: "personnel", label: "Personel / ortak borçları", amount: personnel });
  } else if (personnel < 0) {
    assets.push({
      key: "personnel",
      label: "Personel / ortak alacağı",
      amount: roundMoney(-personnel),
    });
  }

  const assetTotal = roundMoney(assets.reduce((sum, line) => sum + line.amount, 0));
  const liabilityTotal = roundMoney(liabilities.reduce((sum, line) => sum + line.amount, 0));
  const equity = roundMoney(assetTotal - liabilityTotal);
  return {
    cash,
    bank,
    instruments,
    cashTotal: roundMoney(cash + bank),
    assets,
    assetTotal,
    liabilities,
    liabilityTotal,
    equity,
    netReceivable: roundMoney(receivable - payable),
    difference: roundMoney(assetTotal - (liabilityTotal + equity)),
  };
}
