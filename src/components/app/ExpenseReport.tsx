import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, FileSpreadsheet, Printer, Receipt } from "lucide-react";
import { ExpenseEntryButton } from "@/components/app/ExpenseEntryButton";
import { ExpenseMovementActions } from "@/components/app/ExpenseMovementActions";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { downloadCsv } from "@/lib/reports";
import { formatTL } from "@/lib/format";
import { todayISO } from "@/lib/finance";
import { EXPENSE_NOTE_PREFIX } from "@/lib/finance-entry";
import { readAllRows } from "@/lib/order-summary";
import {
  PERSONNEL_EXPENSE_CATEGORY,
  deferredExpenseRowsOf,
  expenseDay,
  expenseRowsOf,
  expenseSharePercent,
  expenseTotalOfTitle,
  expenseTotals,
  groupExpenses,
  mergeExpenseRows,
  partnerPaymentRowsOf,
  type ExpenseCounterpart,
  type ExpenseDeferredRecord,
  type ExpenseMovement,
  type ExpenseRow,
} from "@/lib/expense-report";

const REPORT_TITLE = "İşletme Giderleri (Masraf) Raporu";
const REPORT_DETAIL_TITLE = "Kategori dağılımı";
const REPORT_RECEIPTS_TITLE = "Gider Hareketleri (Fiş Listesi)";
/** Fiş listesi sayfa boyu: sunucudan dönem toplamı için tamamı okunur, tabloda sayfalanır. */
const RECEIPTS_PAGE_SIZE = 50;
/** Boş / geçersiz alanlar için gösterilen yedek metin. */
const EMPTY_VALUE = "—";

type TransferRow = { id: string; source_kind: string; target_kind: string };

/**
 * Tarih yardımcıları hiçbir zaman çökmez: `null`, `undefined`, boş metin veya
 * bozuk değer geldiğinde boş metin döner ve o gün için sunucu sorgusu kurulmaz.
 * (Eskiden `nextDay` bozuk tarihte `RangeError: Invalid time value`, `trDay` ise
 * `undefined` üzerinde `.split()` hatası atıyordu.)
 */
const isDay = (value: string | null | undefined): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(expenseDay(value));

/** İçinde bulunulan ayın ilk günü; tarih üretilemezse boş kalır (sorgu kurulmaz). */
const monthStart = () => {
  const today = expenseDay(todayISO());
  return isDay(today) ? today.slice(0, 7) + "-01" : "";
};
/** Bitiş gününün ertesi günü; geçersiz günde boş metin döner (sorgu kurulmaz). */
const nextDay = (date?: string | null) => {
  const day = expenseDay(date);
  if (!isDay(day)) return "";
  const parsed = new Date(day + "T00:00:00Z");
  if (Number.isNaN(parsed.getTime())) return "";
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString().slice(0, 10);
};
/** Gün (YYYY-AA-GG) → GG.AA.YYYY; boş / geçersiz değerde "—". */
const trDay = (date?: string | null) => {
  const day = expenseDay(date);
  return isDay(day) ? day.split("-").reverse().join(".") : EMPTY_VALUE;
};
/** Günün başlangıcı (İstanbul); geçersiz günde boş metin döner. */
const dayStart = (date?: string | null) => {
  const day = expenseDay(date);
  return isDay(day) ? day + "T00:00:00+03:00" : "";
};
const escapeHtml = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] ?? ch,
  );
const fileSlug = (value: unknown) =>
  String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (ch) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[ch] ?? ch)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "gider";
const transferCounterpartOf = (
  movement: ExpenseMovement,
  transfers: TransferRow[],
): ExpenseCounterpart => {
  const refId = String(movement.ref_id ?? "");
  if (!refId) return null;
  const transfer = transfers.find((t) => String(t?.id ?? "") === refId);
  if (!transfer) return null;
  const source = String(transfer.source_kind ?? "");
  const target = String(transfer.target_kind ?? "");
  if (source === "customer" || target === "customer") return "customer";
  if (source === "supplier" || target === "supplier") return "supplier";
  return null;
};

/** Cariye işlenen gider kayıtlarında okunan sütunlar (kasa satırı oluşmaz). */
const DEFERRED_PAYMENT_COLUMNS = "id,amount,note,created_at" as const;
const DEFERRED_ADJUSTMENT_COLUMNS = "id,amount,description,created_at" as const;

/**
 * “Ödeme yapılmadı (cariye işle)” seçilerek kaydedilen giderler.
 *
 * Bu giderler kasa / banka hareketi oluşturmaz: müşteri tarafında hesapsız
 * `payments`, tedarikçi tarafında `supplier_balance_adjustments` (artırım) kaydı
 * yazılır ve not `Masraf (Başlık): açıklama` biçiminde saklanır. Kasa tarafında
 * karşılığı olmadığı için rapora doğrudan buradan eklenir; başka cari
 * hareketleri (tahsilat, iade, borç/alacak dekontu) not önekiyle elenir.
 */
async function fetchDeferredExpenses(start: string, end: string): Promise<ExpenseDeferredRecord[]> {
  const [customerSide, supplierSide] = await Promise.all([
    readAllRows<{
      id: string;
      amount: number | string | null;
      note: string | null;
      created_at: string | null;
    }>((from, to) =>
      supabase
        .from("payments")
        .select(DEFERRED_PAYMENT_COLUMNS)
        .is("cancelled_at", null)
        .like("note", EXPENSE_NOTE_PREFIX + "%")
        .gte("created_at", start)
        .lt("created_at", end)
        .order("id")
        .range(from, to),
    ),
    readAllRows<{
      id: string;
      amount: number | string | null;
      description: string | null;
      created_at: string | null;
    }>((from, to) =>
      supabase
        .from("supplier_balance_adjustments")
        .select(DEFERRED_ADJUSTMENT_COLUMNS)
        .eq("direction", "increase")
        .like("description", EXPENSE_NOTE_PREFIX + "%")
        .gte("created_at", start)
        .lt("created_at", end)
        .order("id")
        .range(from, to),
    ),
  ]);
  return [
    ...customerSide.map((row) => ({
      id: row.id,
      amount: row.amount,
      description: row.note,
      created_at: row.created_at,
    })),
    ...supplierSide.map((row) => ({
      id: row.id,
      amount: row.amount,
      description: row.description,
      created_at: row.created_at,
    })),
  ];
}

/** Açılan pencerede tablo yazdırır; pencere engellenirse sessizce çıkar. */
function printTable(
  title: string,
  subtitle: string,
  head: string[],
  body: string[][],
  footer: string[],
) {
  const w = window.open("", "_blank");
  if (!w) return;
  const th = head.map((h) => "<th>" + escapeHtml(h) + "</th>").join("");
  const cells = (row: string[]) =>
    row
      .map(
        (cell, index) =>
          "<td" + (index > 0 ? " style='text-align:right'" : "") + ">" + escapeHtml(cell) + "</td>",
      )
      .join("");
  const bodyHtml = body.map((row) => "<tr>" + cells(row) + "</tr>").join("");
  w.document.write(
    "<html><head><title>" +
      escapeHtml(title) +
      "</title><style>body{font-family:sans-serif;padding:20px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ddd;padding:6px}tfoot td{font-weight:bold;background:#f5f5f5}</style></head><body><h2>" +
      escapeHtml(title) +
      "</h2><p>" +
      escapeHtml(subtitle) +
      "</p><table><thead><tr>" +
      th +
      "</tr></thead><tbody>" +
      (bodyHtml || "<tr><td colspan='" + head.length + "'>Kayıt yok.</td></tr>") +
      "</tbody><tfoot><tr>" +
      cells(footer) +
      "</tr></tfoot></table><script>window.print()<" +
      "/script></body></html>",
  );
  w.document.close();
}

/**
 * Tarih aralığındaki gerçek işletme giderlerinin (masraf) başlık bazlı özeti.
 *
 * Tahsilat, müşteri iadesi, tedarikçi ödemesi, virman, açılış/devir ve sayım
 * farkı dekontları gider sayılmaz. Ortak ödemeleri standart toplama girmez,
 * yalnızca yöneticiye ayrı bilgi satırı olarak gösterilir.
 */
export function ExpenseReport({ embedded = false }: { embedded?: boolean } = {}) {
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayISO);
  const [detailTitle, setDetailTitle] = useState<string | null>(null);
  const [receiptsPage, setReceiptsPage] = useState(0);
  const valid = Boolean(from && to && from <= to);
  const { hasRole } = useAuth();
  const isAdmin = hasRole("admin");
  const canManageExpenses = hasRole("accounting");

  const report = useQuery({
    queryKey: ["expense-report", from, to],
    enabled: valid,
    queryFn: async () => {
      const start = dayStart(from);
      const end = dayStart(nextDay(to));
      // Geçersiz / boş tarih: sorgu kurulmaz, rapor boş döner (ekran çökmez).
      if (!start || !end) return { rows: [] as ExpenseRow[], partnerRows: [] as ExpenseRow[] };
      const movements: ExpenseMovement[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase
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
          .range(offset, offset + 999);
        if (error) throw error;
        movements.push(...((data ?? []) as ExpenseMovement[]));
        if (!data || data.length < 1000) break;
      }
      const transfers =
        (
          await supabase
            .from("finance_transfers")
            .select("id,source_kind,target_kind")
            .is("cancelled_at", null)
            .gte("created_at", start)
            .lt("created_at", end)
            .order("created_at", { ascending: false })
            .limit(5000)
        ).data ?? [];
      const counterpartOf = (m: ExpenseMovement) => transferCounterpartOf(m, transfers);
      // Cariye işlenen (ödemesiz) giderler kasa satırı oluşturmaz; ayrı okunur ve
      // tek listeye eklenir. Her gider tek kaynaktan geldiği için çift sayılmaz.
      const deferredRows = deferredExpenseRowsOf(await fetchDeferredExpenses(start, end), {
        from,
        to,
      });
      return {
        rows: mergeExpenseRows(expenseRowsOf(movements, counterpartOf, { from, to }), deferredRows),
        partnerRows: partnerPaymentRowsOf(movements, counterpartOf, { from, to }),
      };
    },
  });

  const rows: ExpenseRow[] = report.data?.rows ?? [];
  const partnerRows: ExpenseRow[] = report.data?.partnerRows ?? [];
  const groups = groupExpenses(rows);
  const totals = expenseTotals(rows);
  const personnelTotal = expenseTotalOfTitle(rows, PERSONNEL_EXPENSE_CATEGORY);
  const partnerTotals = expenseTotals(partnerRows);
  const detailRows = detailTitle ? rows.filter((row) => row.title === detailTitle) : [];
  const detailTotals = expenseTotals(detailRows);
  const receiptsPageCount = Math.max(1, Math.ceil(rows.length / RECEIPTS_PAGE_SIZE));
  const receiptsPageSafe = Math.min(receiptsPage, receiptsPageCount - 1);
  const receiptsRows = rows.slice(
    receiptsPageSafe * RECEIPTS_PAGE_SIZE,
    receiptsPageSafe * RECEIPTS_PAGE_SIZE + RECEIPTS_PAGE_SIZE,
  );
  const range =
    [trDay(from), trDay(to)].filter((day) => day !== EMPTY_VALUE).join(" — ") ||
    "Tarih aralığı seçilmedi";

  function exportSummary() {
    downloadCsv(
      `isletme_giderleri_${from}_${to}.csv`,
      ["Gider Başlığı", "İşlem Adedi", "Toplam (TL)", "Pay (%)"],
      [
        ...groups.map((g) => [
          g.title,
          g.count,
          g.total,
          expenseSharePercent(g.total, totals.total),
        ]),
        ["Genel Toplam", totals.count, totals.total, 100],
      ],
    );
  }

  function printSummary() {
    printTable(
      REPORT_TITLE,
      "Tarih aralığı: " + range,
      ["Gider Başlığı", "İşlem Adedi", "Toplam", "Pay"],
      groups.map((g) => [
        g.title,
        String(g.count),
        formatTL(g.total),
        "%" + expenseSharePercent(g.total, totals.total).toLocaleString("tr-TR"),
      ]),
      ["Genel Toplam", String(totals.count), formatTL(totals.total), totals.total ? "%100" : "%0"],
    );
  }

  function exportDetail() {
    if (!detailTitle) return;
    downloadCsv(
      `gider_${fileSlug(detailTitle)}_${from}_${to}.csv`,
      ["Tarih", "Hesap", "Açıklama", "Tutar (TL)"],
      [
        ...detailRows.map((row) => [trDay(row.date), row.account, row.description, row.amount]),
        ["Toplam", "", String(detailTotals.count) + " işlem", detailTotals.total],
      ],
    );
  }

  function printDetail() {
    if (!detailTitle) return;
    printTable(
      "İşletme gideri detayı — " + detailTitle,
      "Tarih aralığı: " + range,
      ["Tarih", "Hesap", "Açıklama", "Tutar"],
      detailRows.map((row) => [
        trDay(row.date),
        row.account,
        row.description,
        formatTL(row.amount),
      ]),
      ["Toplam", "", String(detailTotals.count) + " işlem", formatTL(detailTotals.total)],
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-xl">
          {!embedded && <h2 className="font-display text-xl font-semibold">{REPORT_TITLE}</h2>}
          <p className="text-sm text-muted-foreground">
            Yalnızca gerçek işletme giderleri (kira, elektrik/su, nakliye, mutfak, personel, vergi,
            banka masrafı…) başlığa göre toplanır. Tahsilat, müşteri iadesi, tedarikçi ödemesi,
            kasa/banka virmanı, açılış/devir ve sayım farkı dekontları gider sayılmaz; ortak
            ödemeleri standart işletme gideri toplamına girmez.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground" htmlFor="expense-from">
              Başlangıç
            </label>
            <Input
              id="expense-from"
              type="date"
              className="w-40"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setReceiptsPage(0);
              }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground" htmlFor="expense-to">
              Bitiş
            </label>
            <Input
              id="expense-to"
              type="date"
              className="w-40"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setReceiptsPage(0);
              }}
            />
          </div>
          <Button variant="outline" onClick={exportSummary} disabled={!rows.length}>
            <FileSpreadsheet className="h-4 w-4" />
            Excel
          </Button>
          <Button variant="outline" onClick={printSummary} disabled={!rows.length}>
            <Printer className="h-4 w-4" />
            Yazdır
          </Button>
          {canManageExpenses && <ExpenseEntryButton />}
        </div>
      </div>

      {!from || !to ? (
        <p role="alert" className="text-sm text-destructive">
          Rapor için başlangıç ve bitiş tarihi seçin.
        </p>
      ) : (
        !valid && (
          <p role="alert" className="text-sm text-destructive">
            Başlangıç tarihi bitiş tarihinden sonra olamaz.
          </p>
        )
      )}
      {report.isError && (
        <p role="alert" className="text-sm text-destructive">
          İşletme giderleri raporu yüklenemedi.
        </p>
      )}

      <MoneyTotals
        values={[
          ["Toplam İşletme Gideri (₺)", formatTL(totals.total)],
          ["Personel Giderleri (₺)", formatTL(personnelTotal)],
          ["Kayıt / Fiş Sayısı", String(totals.count)],
        ]}
      />

      {isAdmin && partnerTotals.count > 0 && (
        <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          Ortak ödemeleri standart işletme giderine ve yukarıdaki toplama dahil edilmez:{" "}
          {partnerTotals.count} kayıt · {formatTL(partnerTotals.total)} (yalnızca yönetici görür;
          ayrıntı için <span className="font-medium">/ortaklar</span>).
        </p>
      )}

      <div className="space-y-2">
        <h3 className="font-display text-base font-semibold">{REPORT_DETAIL_TITLE}</h3>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Gider Başlığı</TableHead>
              <TableHead className="text-right">İşlem Adedi</TableHead>
              <TableHead className="text-right">Toplam</TableHead>
              <TableHead className="text-right">Pay</TableHead>
              <TableHead className="text-right">Detay</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((group) => (
              <TableRow
                key={group.title}
                className="cursor-pointer"
                onClick={() => setDetailTitle(group.title)}
              >
                <TableCell className="font-medium">
                  <Button
                    variant="link"
                    className="h-auto p-0 text-left font-medium"
                    onClick={() => setDetailTitle(group.title)}
                  >
                    {group.title}
                  </Button>
                </TableCell>
                <TableCell className="text-right tabular-nums">{group.count}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">
                  {formatTL(group.total)}
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">
                  %{expenseSharePercent(group.total, totals.total).toLocaleString("tr-TR")}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={group.title + " detayını aç"}
                    onClick={(event) => {
                      event.stopPropagation();
                      setDetailTitle(group.title);
                    }}
                  >
                    <Receipt className="h-4 w-4" />
                    Detay
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!groups.length && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  {report.isPending && valid
                    ? "Yükleniyor…"
                    : "Bu tarih aralığında işletme gideri yok."}
                </TableCell>
              </TableRow>
            )}
            {groups.length > 0 && (
              <TableRow className="bg-muted/40 font-semibold">
                <TableCell>Genel Toplam</TableCell>
                <TableCell className="text-right tabular-nums">{totals.count}</TableCell>
                <TableCell className="text-right tabular-nums">{formatTL(totals.total)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {totals.total ? "%100" : "%0"}
                </TableCell>
                <TableCell />
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold">{REPORT_RECEIPTS_TITLE}</h3>
            <p className="text-xs text-muted-foreground">
              Seçili dönemdeki gerçek işletme gideri fişleri. Düzenleme ve silme, Kasa &amp; Finans
              ekranındaki akışla aynıdır: hesap bakiyesi otomatik düzeltilir, silinen fiş
              arşivlenir. Personel ve ortak bordro satırları buradan değiştirilemez; düzeltme
              /personel-takip veya /ortaklar ekranından yapılır. Hesabı “Cari kaydı” görünen
              giderler cari ekstresine işlenmiştir: kasa / bankadan ödendiyse ödeme kaydı cari
              ekranında ayrıca oluşur, gider raporunda yalnızca tahakkuk sayılır ve düzeltme cari
              ekranından yapılır.
            </p>
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tarih</TableHead>
              <TableHead>Hesap (Kasa/Banka)</TableHead>
              <TableHead>Gider Başlığı</TableHead>
              <TableHead>Açıklama</TableHead>
              <TableHead className="text-right">Tutar (₺)</TableHead>
              {canManageExpenses && <TableHead className="text-right">İşlemler</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {receiptsRows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="whitespace-nowrap">{trDay(row.date)}</TableCell>
                <TableCell>{row.account || EMPTY_VALUE}</TableCell>
                <TableCell className="font-medium">{row.title || EMPTY_VALUE}</TableCell>
                <TableCell className="max-w-72 whitespace-normal break-words">
                  {row.description || EMPTY_VALUE}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                  {formatTL(row.amount)}
                </TableCell>
                {canManageExpenses && (
                  <TableCell className="text-right">
                    {row.source === "deferred" ? (
                      <span
                        className="text-xs text-muted-foreground"
                        title="Bu gider cari ekstresine işlendi; kasa / bankadan ödendiyse ödeme kaydı cari ekranında ayrıca oluşur. Düzeltme cari ekranından yapılır."
                      >
                        Cari kaydı
                      </span>
                    ) : (
                      <ExpenseMovementActions movementId={row.id} refType={row.refType} />
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow>
                <TableCell
                  colSpan={canManageExpenses ? 6 : 5}
                  className="py-8 text-center text-muted-foreground"
                >
                  {report.isPending && valid
                    ? "Yükleniyor…"
                    : "Bu tarih aralığında işletme gideri fişi yok."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        {rows.length > RECEIPTS_PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground print:hidden">
            <span>
              {rows.length} fiş · sayfa {receiptsPageSafe + 1}/{receiptsPageCount} · her sayfada{" "}
              {RECEIPTS_PAGE_SIZE} kayıt
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={receiptsPageSafe === 0}
                onClick={() => setReceiptsPage(receiptsPageSafe - 1)}
              >
                <ChevronLeft className="h-4 w-4" />
                Önceki
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={receiptsPageSafe >= receiptsPageCount - 1}
                onClick={() => setReceiptsPage(receiptsPageSafe + 1)}
              >
                Sonraki
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <Dialog
        open={Boolean(detailTitle)}
        onOpenChange={(open) => {
          if (!open) setDetailTitle(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{detailTitle} — gider detayı</DialogTitle>
            <DialogDescription>
              {range} aralığında {detailTotals.count} işlem, toplam {formatTL(detailTotals.total)}.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={exportDetail} disabled={!detailRows.length}>
              <FileSpreadsheet className="h-4 w-4" />
              Excel
            </Button>
            <Button variant="outline" onClick={printDetail} disabled={!detailRows.length}>
              <Printer className="h-4 w-4" />
              Yazdır
            </Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tarih</TableHead>
                <TableHead>Hesap</TableHead>
                <TableHead>Açıklama</TableHead>
                <TableHead className="text-right">Tutar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detailRows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap">{trDay(row.date)}</TableCell>
                  <TableCell>{row.account || "—"}</TableCell>
                  <TableCell className="max-w-72 whitespace-normal break-words">
                    {row.description || "—"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                    {formatTL(row.amount)}
                  </TableCell>
                </TableRow>
              ))}
              {!detailRows.length && (
                <TableRow>
                  <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                    Kayıt yok.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </DialogContent>
      </Dialog>
    </section>
  );
}
