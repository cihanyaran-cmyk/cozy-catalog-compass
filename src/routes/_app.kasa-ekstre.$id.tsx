import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Printer, ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  STATEMENT_SORT_LABELS,
  buildAccountStatement,
  sortStatementRows,
  type StatementSortOrder,
} from "@/lib/account-statement";
import { CASH_ACCOUNT_LABELS, showsCarryRow } from "@/lib/cash-workspace";
import { downloadFormattedExcel } from "@/lib/excel-statement";
import { formatTL, formatDate, formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_app/kasa-ekstre/$id")({
  head: () => ({
    meta: [
      { title: "Hesap Ekstresi — CA MAĞAZA TAKİP" },
      {
        name: "description",
        content: "Kasa / banka hesabı hareketleri ve yürüyen bakiye ekstresi.",
      },
      { property: "og:title", content: "Hesap Ekstresi — CA MAĞAZA TAKİP" },
      { property: "og:description", content: "Kasa / banka hesabı ekstresi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountStatementPage,
});

const accountKindLabel = (kind: string | undefined) =>
  kind ? (CASH_ACCOUNT_LABELS[kind] ?? kind) : "";

/** Ekstre tablosunda sayfa başına satır sayısı (devreden satırı hariç). */
const PAGE_SIZE = 50;

function AccountStatementPage() {
  const { id } = Route.useParams();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  /** Tablo sırası: varsayılan kronolojik muhasebe defteri (eskiden yeniye). */
  const [sortOrder, setSortOrder] = useState<StatementSortOrder>("asc");
  /** Uzun defterler 50 satırlık sayfalara bölünür; devreden satırın yeri de buna bağlıdır. */
  const [page, setPage] = useState(0);

  const account = useQuery({
    queryKey: ["cash_account", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cash_accounts")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const movements = useQuery({
    queryKey: ["cash_account_movements", id],
    queryFn: async () => {
      const result: Tables<"cash_movements">[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase
          .from("cash_movements")
          .select("*")
          .eq("account_id", id)
          .order("created_at")
          .order("id")
          .range(offset, offset + 999);
        if (error) throw error;
        result.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      return result;
    },
  });
  const transfers = useQuery({
    queryKey: ["statement_transfers"],
    queryFn: async () =>
      (
        await supabase
          .from("finance_transfers")
          .select("id,source_kind,source_id,target_kind,target_id,amount,description,created_at")
          .is("cancelled_at", null)
          .order("created_at", { ascending: false })
          .limit(1000)
      ).data ?? [],
  });
  const accounts = useQuery({
    queryKey: ["statement_accounts"],
    queryFn: async () =>
      (await supabase.from("cash_accounts").select("id,name,kind,balance").order("name")).data ??
      [],
  });
  const customers = useQuery({
    queryKey: ["statement_customers"],
    queryFn: async () => (await supabase.from("customers").select("id,full_name")).data ?? [],
  });
  const suppliers = useQuery({
    queryKey: ["statement_suppliers"],
    queryFn: async () => (await supabase.from("suppliers").select("id,name")).data ?? [],
  });

  const names = useMemo(() => {
    const map = new Map<string, string>();
    (accounts.data ?? []).forEach((a) => map.set("cash:" + a.id, a.name));
    (customers.data ?? []).forEach((c) => map.set("customer:" + c.id, c.full_name));
    (suppliers.data ?? []).forEach((s) => map.set("supplier:" + s.id, s.name));
    return map;
  }, [accounts.data, customers.data, suppliers.data]);

  const statement = useMemo(
    () =>
      buildAccountStatement({
        accountId: id,
        movements: movements.data ?? [],
        transfers: transfers.data ?? [],
        accounts: accounts.data ?? [],
        names,
        ...(account.data?.balance === undefined || account.data?.balance === null
          ? {}
          : { currentBalance: account.data.balance }),
        from,
        to,
      }),
    [id, movements.data, transfers.data, accounts.data, names, account.data?.balance, from, to],
  );

  const period = [from ? formatDate(from) : "Başlangıç", to ? formatDate(to) : "Bugün"].join(" — ");
  /** Devreden satırı tarih filtresi veya geçmiş bakiye varken gösterilir. */
  const showCarry = Boolean(from) || statement.opening !== 0;
  const balanceTone = (value: number) =>
    "whitespace-nowrap text-right tabular-nums " +
    (value < 0 ? "font-semibold text-destructive" : "font-medium");
  /** Tablo sırası: varsayılan eskiden yeniye; `run` değerleri kronolojik kalır. */
  const displayRows = sortStatementRows(statement.rows, sortOrder);
  /** Excel / yazdırma çıktısı her zaman kronolojik (eskiden yeniye) sırada. */
  const chronologicalRows = sortStatementRows(statement.rows, "asc");
  /** Tabloda gösterilen sayfa ve toplam sayfa sayısı. */
  const pageCount = Math.max(1, Math.ceil(displayRows.length / PAGE_SIZE));
  /** Filtre sonrası liste kısalırsa son geçerli sayfada kalınır. */
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = displayRows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  /**
   * Devreden bakiye satırı: eskiden yeniye görünümde ilk sayfanın en üstünde,
   * yeniden eskiye görünümde son sayfanın en altında yer alır (kronolojik konumu korunur).
   */
  const showCarryHere = showCarry && showsCarryRow(sortOrder, safePage, pageCount);

  function exportExcel() {
    const acc = account.data;
    downloadFormattedExcel(
      (acc?.name ?? "Hesap") + "_ekstre.xls",
      "Hesap Ekstresi",
      acc?.name ?? "Hesap",
      [accountKindLabel(acc?.kind), from || to ? "Dönem: " + period : ""]
        .filter(Boolean)
        .join(" · "),
      formatTL(statement.closing),
      ["Tarih", "Açıklama", "Giren (₺)", "Çıkan (₺)", "Yürüyen Bakiye (₺)"],
      [
        ["", "Devreden bakiye", "", "", formatTL(statement.opening)],
        ...chronologicalRows.map((row) => [
          formatDateTime(row.date),
          [
            row.title,
            row.counterpart && !row.title.includes(row.counterpart)
              ? "Karşı hesap: " + row.counterpart
              : "",
            row.description,
          ]
            .filter(Boolean)
            .join(" · "),
          row.inAmount ? formatTL(row.inAmount) : "",
          row.outAmount ? formatTL(row.outAmount) : "",
          formatTL(row.run),
        ]),
        [
          "",
          "Dönem sonu",
          formatTL(statement.totalIn),
          formatTL(statement.totalOut),
          formatTL(statement.closing),
        ],
      ],
    );
  }

  /**
   * Yazdırma çıktısı: tablo sırası ne olursa olsun kronolojik (eskiden yeniye).
   * Devreden bakiye en üstte, dönem toplamı en altta yer alır.
   */
  function printStatement() {
    const w = window.open("", "_blank");
    if (!w) return;
    const cell = (value: string | number, index: number) =>
      '<td style="text-align:' +
      (index >= 3 ? "right" : "left") +
      (typeof value === "number" && value < 0 ? ";color:#b91c1c;font-weight:700" : "") +
      '">' +
      (typeof value === "number" ? formatTL(value) : value) +
      "</td>";
    const row = (values: (string | number)[]) =>
      "<tr>" + values.map((value, index) => cell(value, index)).join("") + "</tr>";
    const heads = ["Tarih", "İşlem", "Açıklama", "Giren (₺)", "Çıkan (₺)", "Yürüyen Bakiye (₺)"]
      .map(
        (label, index) =>
          '<th style="text-align:' + (index >= 3 ? "right" : "left") + '">' + label + "</th>",
      )
      .join("");
    const body =
      (showCarry
        ? row([
            from ? formatDate(from) + " öncesi" : "",
            "Devreden Bakiye",
            "",
            "",
            "",
            statement.opening,
          ])
        : "") +
      chronologicalRows
        .map((r) =>
          row([
            formatDateTime(r.date),
            [
              r.title,
              r.counterpart && !r.title.includes(r.counterpart)
                ? "Karşı hesap: " + r.counterpart
                : "",
            ]
              .filter(Boolean)
              .join(" · "),
            r.description || "—",
            r.inAmount || "—",
            r.outAmount || "—",
            r.run,
          ]),
        )
        .join("");
    const foot = row(["", "Dönem Toplamı", "", statement.totalIn, statement.totalOut, statement.closing]);
    const acc = account.data;
    w.document.write(
      "<html><head><title>Hesap Ekstresi</title><style>body{font-family:sans-serif;padding:20px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ddd;padding:6px}tfoot td{background:#f5f5f5;font-weight:700}</style></head><body><h2>" +
        (acc?.name ?? "Hesap") +
        "</h2><p>" +
        [accountKindLabel(acc?.kind), "Dönem: " + period].filter(Boolean).join(" · ") +
        "</p><p>Devreden Bakiye: <b>" +
        formatTL(statement.opening) +
        "</b> | Dönem Girişi: <b>" +
        formatTL(statement.totalIn) +
        "</b> | Dönem Çıkışı: <b>" +
        formatTL(statement.totalOut) +
        "</b> | Dönem Sonu Bakiye: <b>" +
        formatTL(statement.closing) +
        "</b></p><table><thead><tr>" +
        heads +
        "</tr></thead><tbody>" +
        body +
        "</tbody><tfoot>" +
        foot +
        "</tfoot></table><script>window.print()<" +
        "/script></body></html>",
    );
    w.document.close();
  }

  if (account.isPending) return <p className="text-muted-foreground">Yükleniyor…</p>;

  const acc = account.data;
  const loadError = account.isError || movements.isError || accounts.isError;
  /**
   * Devreden bakiye satırı: eskiden yeniye görünümde tablonun en üstünde,
   * yeniden eskiye görünümde en altta yer alır (kronolojik konumu korunur).
   */
  const carryRow = (
    <TableRow className="bg-muted/40 hover:bg-muted/40">
      <TableCell colSpan={3} className="text-sm text-muted-foreground">
        Devreden Bakiye
        {from ? ` (${formatDate(from)} öncesi)` : " (önceki hareketler)"}
      </TableCell>
      <TableCell className="text-right text-muted-foreground">—</TableCell>
      <TableCell className="text-right text-muted-foreground">—</TableCell>
      <TableCell className={balanceTone(statement.opening)}>
        {formatTL(statement.opening)}
      </TableCell>
    </TableRow>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link to="/kasa" className="text-sm text-muted-foreground hover:text-foreground">
          ← Kasa &amp; Finans
        </Link>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={printStatement}>
            <Printer className="h-4 w-4" />
            Yazdır
          </Button>
          <Button variant="outline" onClick={exportExcel}>
            <Download className="h-4 w-4" />
            Excel
          </Button>
        </div>
      </div>

      {!acc ? (
        <p className="text-muted-foreground">Hesap bulunamadı.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl font-semibold">{acc.name}</h1>
              <p className="text-sm text-muted-foreground">
                {accountKindLabel(acc.kind)}
                {acc.active ? "" : " · Pasif"}
              </p>
            </div>
            <div className="text-right">
              <div className="text-sm text-muted-foreground">Güncel bakiye</div>
              <div className="font-display text-3xl font-semibold">{formatTL(acc.balance)}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 print:hidden">
            <div className="space-y-1">
              <Label htmlFor="ekstre-from">Başlangıç</Label>
              <Input
                id="ekstre-from"
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPage(0);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ekstre-to">Bitiş</Label>
              <Input
                id="ekstre-to"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPage(0);
                }}
              />
            </div>
            {(from || to) && (
              <Button
                variant="ghost"
                onClick={() => {
                  setFrom("");
                  setTo("");
                  setPage(0);
                }}
              >
                Temizle
              </Button>
            )}
          </div>

          <p className="text-sm text-muted-foreground">
            Dönem: {period}
            {from || to ? "" : " · Tüm hareketler"}
          </p>

          {loadError && (
            <p role="alert" className="text-destructive">
              Ekstre bilgileri eksik yüklenebildi.
            </p>
          )}

          <MoneyTotals
            values={[
              ["Devreden Bakiye", formatTL(statement.opening)],
              ["Dönem Girişi", formatTL(statement.totalIn)],
              ["Dönem Çıkışı", formatTL(statement.totalOut)],
              ["Dönem Sonu Bakiye", formatTL(statement.closing)],
              ["Hareket Sayısı", String(statement.rows.length)],
            ]}
          />

          <div className="rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <div className="flex items-center gap-1">
                      <span>Tarih</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        aria-label={
                          "Tarih sırası: " +
                          STATEMENT_SORT_LABELS[sortOrder] +
                          " (değiştirmek için tıklayın)"
                        }
                        title={"Tarih: " + STATEMENT_SORT_LABELS[sortOrder] + " · sırayı değiştir"}
                        onClick={() => {
                          setSortOrder((order) => (order === "asc" ? "desc" : "asc"));
                          setPage(0);
                        }}
                      >
                        {sortOrder === "asc" ? (
                          <ArrowUpNarrowWide className="h-4 w-4" />
                        ) : (
                          <ArrowDownWideNarrow className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </TableHead>
                  <TableHead>İşlem</TableHead>
                  <TableHead>Açıklama</TableHead>
                  <TableHead className="text-right">Giren (₺)</TableHead>
                  <TableHead className="text-right">Çıkan (₺)</TableHead>
                  <TableHead className="text-right">Yürüyen Bakiye (₺)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.isPending && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      Yükleniyor…
                    </TableCell>
                  </TableRow>
                )}
                {!movements.isPending && showCarryHere && sortOrder === "asc" && carryRow}
                {!movements.isPending && statement.rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      Bu dönemde hareket yok.
                    </TableCell>
                  </TableRow>
                )}
                {pageRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(row.date)}
                    </TableCell>
                    <TableCell>
                      <div>{row.title}</div>
                      {row.counterpart && !row.title.includes(row.counterpart) && (
                        <div className="text-xs text-muted-foreground">
                          Karşı hesap: {row.counterpart}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="max-w-60 whitespace-normal break-words">
                      {row.description || "—"}
                    </TableCell>
                    <TableCell
                      className={
                        "whitespace-nowrap text-right tabular-nums " +
                        (row.inAmount ? "font-medium text-success" : "text-muted-foreground")
                      }
                    >
                      {row.inAmount ? formatTL(row.inAmount) : "—"}
                    </TableCell>
                    <TableCell
                      className={
                        "whitespace-nowrap text-right tabular-nums " +
                        (row.outAmount ? "font-medium text-destructive" : "text-muted-foreground")
                      }
                    >
                      {row.outAmount ? formatTL(row.outAmount) : "—"}
                    </TableCell>
                    <TableCell className={balanceTone(row.run)}>{formatTL(row.run)}</TableCell>
                  </TableRow>
                ))}
                {!movements.isPending && showCarryHere && sortOrder === "desc" && carryRow}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3} className="text-sm">
                    Dönem Toplamı ({statement.rows.length} hareket)
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-success">
                    {formatTL(statement.totalIn)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-destructive">
                    {formatTL(statement.totalOut)}
                  </TableCell>
                  <TableCell className={balanceTone(statement.closing)}>
                    {formatTL(statement.closing)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            Satırlar varsayılan olarak eskiden yeniye (kronolojik) sıralanır; Tarih başlığındaki
            düğmeyle yeniden eskiye çevrilebilir. Yürüyen Bakiye kolonu her hareketin ardından
            oluşan toplamı gösterir, bu nedenle en son tarihli satırın bakiyesi Dönem Sonu Bakiye ile
            aynıdır. Devreden bakiye satırı kronolojik yerinde (eskiden yeniye görünümde en üstte,
            yeniden eskiye görünümde en altta) görünür. Excel ve yazdırma çıktıları her zaman
            eskiden yeniye sıralanır ve tüm hareketleri kapsar.
          </p>
          {displayRows.length > PAGE_SIZE && (
            <div className="flex items-center justify-end gap-3">
              <Button
                variant="outline"
                disabled={safePage === 0}
                onClick={() => setPage(Math.max(0, safePage - 1))}
              >
                Önceki
              </Button>
              <span className="text-sm">
                {safePage + 1} / {pageCount}
              </span>
              <Button
                variant="outline"
                disabled={(safePage + 1) * PAGE_SIZE >= displayRows.length}
                onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))}
              >
                Sonraki
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
