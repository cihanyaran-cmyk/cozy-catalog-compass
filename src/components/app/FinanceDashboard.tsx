/**
 * Bilanço & kâr / zarar kokpiti.
 *
 * Raporlar sayfasında yalnızca sekme açıldığında yüklenir (`lazy` + `Suspense`);
 * sorgular da sekme açılmadan çalışmaz. Tüm hesaplar `@/lib/balance-sheet`
 * içindedir; bu dosya yalnızca okur ve gösterir — stok, bakiye veya belge yazmaz.
 */
import { useQuery } from "@tanstack/react-query";
import { Download, Printer } from "lucide-react";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { balanceSheet, incomeStatement, type PnlDocument } from "@/lib/balance-sheet";
import { expenseRowsOf, type ExpenseMovement } from "@/lib/expense-report";
import { formatTL } from "@/lib/format";
import { listPersonnelBalances } from "@/lib/payroll-db";
import { downloadCsv, readPages } from "@/lib/reports";

type ItemRow = {
  quantity: number;
  shipped_qty: number | null;
  line_total: number;
  vat_rate: number;
  products: { purchase_price: number | null } | null;
};

type DocumentRow = {
  id: string;
  total: number;
  subtotal: number | null;
  discount: number | null;
  sale_items: ItemRow[] | null;
};

type TransferRow = { id: string; source_kind: string; target_kind: string };

const nextDay = (date: string) => {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

const trDate = (value: string) => (value ? value.split("-").reverse().join(".") : "");

/** Yüzde gösterimi: 12,3% */
const pct = (value: number) => `${String(Math.round(value * 10) / 10).replace(".", ",")}%`;

/** Cari transferlerinde karşı uç müşteri / tedarikçi mi? (bkz. `ExpenseReport`). */
const transferCounterpartOf = (movement: ExpenseMovement, transfers: TransferRow[]) => {
  if (!movement.ref_id) return null;
  const transfer = transfers.find((t) => t.id === movement.ref_id);
  if (!transfer) return null;
  if (transfer.source_kind === "customer" || transfer.target_kind === "customer") return "customer";
  if (transfer.source_kind === "supplier" || transfer.target_kind === "supplier") return "supplier";
  return null;
};

const toPnlDocument = (row: DocumentRow): PnlDocument => ({
  id: row.id,
  total: row.total,
  subtotal: row.subtotal,
  discount: row.discount,
  sale_items: (row.sale_items ?? []).map((item) => ({
    quantity: item.quantity,
    shipped_qty: item.shipped_qty,
    line_total: item.line_total,
    vat_rate: item.vat_rate,
    purchase_price: item.products?.purchase_price ?? 0,
  })),
});

export default function FinanceDashboard({ from, to }: { from: string; to: string }) {
  const valid = Boolean(from && to && from <= to);
  const report = useQuery({
    queryKey: ["finance-dashboard", from, to],
    enabled: valid,
    queryFn: async () => {
      const start = `${from}T00:00:00+03:00`;
      const end = `${nextDay(to)}T00:00:00+03:00`;
      const [documents, movements, transfers, accounts, customers, suppliers, stock, personnel] =
        await Promise.all([
          readPages<DocumentRow>((a, b) =>
            supabase
              .from("sales")
              .select(
                "id,total,subtotal,discount,sale_items(quantity,shipped_qty,line_total,vat_rate,products(purchase_price))",
              )
              .not("confirmed_at", "is", null)
              .neq("status", "cancelled")
              .neq("doc_type", "quote")
              .is("archived_at", null)
              .gte("confirmed_at", start)
              .lt("confirmed_at", end)
              .order("id")
              .range(a, b),
          ),
          readPages<ExpenseMovement>((a, b) =>
            supabase
              .from("cash_movements")
              .select(
                "id,direction,category,amount,description,created_at,cancelled_at,ref_type,ref_id,cash_accounts(name)",
              )
              .eq("direction", "out")
              .is("cancelled_at", null)
              .gte("created_at", start)
              .lt("created_at", end)
              .order("created_at", { ascending: false })
              .order("id")
              .range(a, b),
          ),
          readPages<TransferRow>((a, b) =>
            supabase
              .from("finance_transfers")
              .select("id,source_kind,target_kind")
              .is("cancelled_at", null)
              .gte("created_at", start)
              .lt("created_at", end)
              .order("id")
              .range(a, b),
          ),
          readPages<{ kind: string; balance: number }>((a, b) =>
            supabase.from("cash_accounts").select("kind,balance").order("id").range(a, b),
          ),
          readPages<{ balance: number }>((a, b) =>
            supabase.from("customers").select("balance").order("id").range(a, b),
          ),
          readPages<{ balance: number }>((a, b) =>
            supabase.from("suppliers").select("balance").order("id").range(a, b),
          ),
          readPages<{ quantity: number; products: { purchase_price: number | null } | null }>((a, b) =>
            supabase
              .from("stock")
              .select("quantity,products(purchase_price)")
              .order("product_id")
              .order("warehouse_id")
              .range(a, b),
          ),
          listPersonnelBalances(),
        ]);
      const expenses = expenseRowsOf(movements, (m) => transferCounterpartOf(m, transfers), {
        from,
        to,
      });
      const statement = incomeStatement({ documents: documents.map(toPnlDocument), expenses });
      const sheet = balanceSheet({
        accounts,
        receivable: customers.reduce((sum, row) => sum + Math.max(0, Number(row.balance)), 0),
        payable: suppliers.reduce((sum, row) => sum + Math.max(0, Number(row.balance)), 0),
        stock: stock.reduce(
          (sum, row) =>
            sum + Math.max(0, Number(row.quantity)) * Number(row.products?.purchase_price ?? 0),
          0,
        ),
        personnel: personnel.reduce((sum, balance) => sum + balance, 0),
      });
      return { statement, sheet };
    },
  });

  const statement = report.data?.statement;
  const sheet = report.data?.sheet;
  const lineAmount = (key: string) =>
    sheet?.assets.find((line) => line.key === key)?.amount ??
    sheet?.liabilities.find((line) => line.key === key)?.amount;
  const money = (value: number | undefined) => (value === undefined ? "—" : formatTL(value));
  const cards: [string, string][] = [
    ["Ciro (KDV dahil)", money(statement?.revenue)],
    ["Ciro (KDV hariç)", money(statement?.netRevenue)],
    ["SMM (alış)", money(statement?.cost)],
    ["Brüt kâr", money(statement?.grossProfit)],
    ["İşletme gideri", money(statement?.operatingExpenses)],
    ["Net kâr", money(statement?.netProfit)],
    ["Kasa + banka", money(sheet?.cashTotal)],
    ["Müşteri alacağı", money(lineAmount("receivable"))],
    ["Tedarikçi borcu", money(lineAmount("payable"))],
    ["Öz kaynak", money(sheet?.equity)],
  ];
  const ladder: [string, number | undefined, string][] = [
    ["Ciro (KDV hariç)", statement?.netRevenue, "Belge toplamı − KDV"],
    ["SMM (satılan malın alışı)", statement?.cost, "Adet × güncel alış fiyatı"],
    ["Brüt kâr", statement?.grossProfit, statement ? pct(statement.grossMarginPct) : ""],
    ["İşletme giderleri", statement?.operatingExpenses, `${statement?.expenseCount ?? 0} işlem`],
    ["Net kâr", statement?.netProfit, statement ? pct(statement.netMarginPct) : ""],
  ];

  function exportCsv() {
    if (!statement) return;
    const rows: (string | number)[][] = [
      ...ladder.map(([label, value]): [string, number] => [label, value ?? 0]),
      ...statement.expenseGroups.map((group): [string, number] => [
        `Gider · ${group.title}`,
        group.total,
      ]),
      ["Gelecek teslim (KDV hariç)", statement.pending.net],
      ["Gelecek teslim alış maliyeti", statement.pending.cost],
      ...(sheet?.assets ?? []).map((line): [string, number] => [`Varlık · ${line.label}`, line.amount]),
      ["Varlık toplamı", sheet?.assetTotal ?? 0],
      ...(sheet?.liabilities ?? []).map((line): [string, number] => [`Borç · ${line.label}`, line.amount]),
      ["Borç toplamı", sheet?.liabilityTotal ?? 0],
      ["Öz kaynak", sheet?.equity ?? 0],
    ];
    downloadCsv(`bilanco_${from}_${to}.csv`, ["Kalem", "Tutar (TL)"], rows);
  }

  const assets = sheet?.assets ?? [];
  const debts = sheet?.liabilities ?? [];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="text-sm text-muted-foreground">
          {trDate(from)} — {trDate(to)} · onaylı {statement?.documentCount ?? 0} belge
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={exportCsv} disabled={!statement}>
            <Download />
            Excel
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer />
            PDF / Yazdır
          </Button>
        </div>
      </div>
      <MoneyTotals values={cards} />
      {report.isError && (
        <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          Rapor yüklenemedi: {(report.error as Error).message}
        </div>
      )}
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border bg-card">
          <h2 className="border-b p-4 font-semibold">Kâr / zarar</h2>
          <Table fit>
            <TableBody>
              {ladder.map(([label, value, note]) => (
                <TableRow key={label}>
                  <TableCell>
                    <div className="font-medium">{label}</div>
                    <div className="text-xs text-muted-foreground">{note}</div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(value)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="border-t p-3 text-xs text-muted-foreground">
            Ciro {money(statement?.revenue)} (KDV dahil), KDV {money(statement?.vat)}, verilen indirim{" "}
            {money(statement?.discount)}
            {statement && statement.bankFees > 0
              ? `, banka masrafı / komisyon ${formatTL(statement.bankFees)}`
              : ""}
            . Net kâr işletme kârıdır; vergi, amortisman ve stok değerleme kaydı tutulmaz.
          </p>
        </section>
        <section className="rounded-lg border bg-card">
          <h2 className="border-b p-4 font-semibold">Bilanço</h2>
          <Table fit>
            <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card">
              <TableRow>
                <TableHead>Varlıklar</TableHead>
                <TableHead className="text-right">Tutar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {assets.map((line) => (
                <TableRow key={line.key}>
                  <TableCell>{line.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatTL(line.amount)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                <TableCell>Varlık toplamı</TableCell>
                <TableCell className="text-right tabular-nums">{money(sheet?.assetTotal)}</TableCell>
              </TableRow>
              {debts.map((line) => (
                <TableRow key={line.key}>
                  <TableCell className="text-muted-foreground">{line.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatTL(line.amount)}</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="text-muted-foreground">Borç toplamı</TableCell>
                <TableCell className="text-right tabular-nums">{money(sheet?.liabilityTotal)}</TableCell>
              </TableRow>
              <TableRow className="font-semibold">
                <TableCell>Öz kaynak (varlık − borç)</TableCell>
                <TableCell className="text-right tabular-nums">{money(sheet?.equity)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </section>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border bg-card">
          <h2 className="border-b p-4 font-semibold">Gider dağılımı</h2>
          <Table fit>
            <TableHeader className="[&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card">
              <TableRow>
                <TableHead>Gider başlığı</TableHead>
                <TableHead className="text-right">Adet</TableHead>
                <TableHead className="text-right">Tutar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {statement?.expenseGroups.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">
                    Bu aralıkta işletme gideri yok.
                  </TableCell>
                </TableRow>
              )}
              {statement?.expenseGroups.map((group) => (
                <TableRow key={group.title}>
                  <TableCell>{group.title}</TableCell>
                  <TableCell className="text-right tabular-nums">{group.count}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatTL(group.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="border-t p-3 text-xs text-muted-foreground">
            Cari ödemeleri, kasa / banka virmanları ve gider olmayan dekontlar (açılış, virman,
            kasa sayım düzeltmesi) gider sayılmaz.
          </p>
        </section>
        <section className="rounded-lg border bg-card">
          <h2 className="border-b p-4 font-semibold">Gelecek teslim havuzu</h2>
          <Table fit>
            <TableBody>
              <TableRow>
                <TableCell>
                  <div className="font-medium">Bekleyen belge</div>
                  <div className="text-xs text-muted-foreground">
                    Sevk edilmemiş {statement?.pending.quantity ?? 0} adet
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {statement?.pending.documentCount ?? 0}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell>
                  <div className="font-medium">Kalan ciro (KDV hariç)</div>
                  <div className="text-xs text-muted-foreground">
                    KDV dahil {money(statement?.pending.revenue)}
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {money(statement?.pending.net)}
                </TableCell>
              </TableRow>
              <TableRow>
                <TableCell>
                  <div className="font-medium">Kalan alış maliyeti</div>
                  <div className="text-xs text-muted-foreground">Teslim edilecek kalemler</div>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {money(statement?.pending.cost)}
                </TableCell>
              </TableRow>
              <TableRow className="font-semibold">
                <TableCell>Beklenen brüt kâr</TableCell>
                <TableCell className="text-right tabular-nums">
                  {money(statement?.pending.grossProfit)}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
          <p className="border-t p-3 text-xs text-muted-foreground">
            Sevk edilen kısım ciroya yazıldığı için havuza girmez; kalan pay kalem bazında oransal
            hesaplanır.
          </p>
        </section>
      </div>
    </>
  );
}
