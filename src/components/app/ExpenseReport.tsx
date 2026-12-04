import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Printer, Receipt } from "lucide-react";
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
import { downloadCsv } from "@/lib/reports";
import { formatTL } from "@/lib/format";
import { todayISO } from "@/lib/finance";
import {
  expenseRowsOf,
  expenseTotals,
  groupExpenses,
  type ExpenseCounterpart,
  type ExpenseMovement,
  type ExpenseRow,
} from "@/lib/expense-report";

type TransferRow = { id: string; source_kind: string; target_kind: string };

const monthStart = () => todayISO().slice(0, 8) + "01";
const nextDay = (date: string) => {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const trDay = (date: string) => date.split("-").reverse().join(".");
const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] ?? ch,
  );
const fileSlug = (value: string) =>
  value
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (ch) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[ch] ?? ch)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "gider";
const transferCounterpartOf = (
  movement: ExpenseMovement,
  transfers: TransferRow[],
): ExpenseCounterpart => {
  if (!movement.ref_id) return null;
  const transfer = transfers.find((t) => t.id === movement.ref_id);
  if (!transfer) return null;
  if (transfer.source_kind === "customer" || transfer.target_kind === "customer") return "customer";
  if (transfer.source_kind === "supplier" || transfer.target_kind === "supplier") return "supplier";
  return null;
};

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

/** Tarih aralığındaki kasa / banka giderlerinin başlık bazlı özeti. */
export function ExpenseReport() {
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayISO);
  const [detailTitle, setDetailTitle] = useState<string | null>(null);
  const valid = Boolean(from && to && from <= to);

  const report = useQuery({
    queryKey: ["expense-report", from, to],
    enabled: valid,
    queryFn: async () => {
      const start = from + "T00:00:00+03:00";
      const end = nextDay(to) + "T00:00:00+03:00";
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
      return expenseRowsOf(movements, (m) => transferCounterpartOf(m, transfers), { from, to });
    },
  });

  const rows: ExpenseRow[] = report.data ?? [];
  const groups = groupExpenses(rows);
  const totals = expenseTotals(rows);
  const detailRows = detailTitle ? rows.filter((row) => row.title === detailTitle) : [];
  const detailTotals = expenseTotals(detailRows);
  const range = trDay(from) + " — " + trDay(to);

  function exportSummary() {
    downloadCsv(
      `gider_ozeti_${from}_${to}.csv`,
      ["Gider Başlığı", "İşlem Adedi", "Toplam (TL)"],
      [
        ...groups.map((g) => [g.title, g.count, g.total]),
        ["Genel Toplam", totals.count, totals.total],
      ],
    );
  }

  function printSummary() {
    printTable(
      "Gider Özeti",
      "Tarih aralığı: " + range,
      ["Gider Başlığı", "İşlem Adedi", "Toplam"],
      groups.map((g) => [g.title, String(g.count), formatTL(g.total)]),
      ["Genel Toplam", String(totals.count), formatTL(totals.total)],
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
      "Gider Detayı — " + detailTitle,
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
          <h2 className="font-display text-xl font-semibold">Gider özeti</h2>
          <p className="text-sm text-muted-foreground">
            Yalnızca işletme giderleri (kira, elektrik/su, nakliye, mutfak, maaş, vergi…) başlığa
            göre toplanır. İptal edilen hareketler, kasa/banka virmanları ve cari hareketleri
            (tedarikçi ödemesi, müşteri iadesi) sayılmaz.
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
              onChange={(e) => setFrom(e.target.value)}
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
              onChange={(e) => setTo(e.target.value)}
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
        </div>
      </div>

      {!valid && (
        <p role="alert" className="text-sm text-destructive">
          Başlangıç tarihi bitiş tarihinden sonra olamaz.
        </p>
      )}
      {report.isError && (
        <p role="alert" className="text-sm text-destructive">
          Gider özeti yüklenemedi.
        </p>
      )}

      <MoneyTotals
        values={[
          ["Toplam Gider", formatTL(totals.total)],
          ["Gider Başlığı Sayısı", String(groups.length)],
          ["İşlem Adedi", String(totals.count)],
        ]}
      />

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Gider Başlığı</TableHead>
            <TableHead className="text-right">İşlem Adedi</TableHead>
            <TableHead className="text-right">Toplam</TableHead>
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
              <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                {report.isPending && valid ? "Yükleniyor…" : "Bu tarih aralığında gider yok."}
              </TableCell>
            </TableRow>
          )}
          {groups.length > 0 && (
            <TableRow className="bg-muted/40 font-semibold">
              <TableCell>Genel Toplam</TableCell>
              <TableCell className="text-right tabular-nums">{totals.count}</TableCell>
              <TableCell className="text-right tabular-nums">{formatTL(totals.total)}</TableCell>
              <TableCell />
            </TableRow>
          )}
        </TableBody>
      </Table>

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
