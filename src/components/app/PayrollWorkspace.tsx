/**
 * Personel takibi (`/personel-takip`) ve ortaklar (`/ortaklar`) ekranının ortak
 * gövdesi. Kapsam `scope` ile belirlenir; kişi listesi sunucu taraflı arama +
 * sayfalama ile, ekstre ise mevcut tahakkuk/hareketlerden hesaplanır.
 *
 * Yazma işlemleri role-checked veritabanı fonksiyonlarından geçer; modal
 * formlar kod bölme kuralı gereği yalnızca açıldığında yüklenir.
 */
import { Suspense, lazy, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Ban, Download, Plus, Printer, ReceiptText, Trash2, Wallet } from "lucide-react";
import { PageHeader } from "@/components/app/PageHeader";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/lib/auth";
import { formatDate, formatTL } from "@/lib/format";
import { csvCell } from "@/lib/reports";
import {
  PAYROLL_DELETE_BLOCKED,
  PAYROLL_SCOPES,
  balanceCaption,
  buildPayrollStatement,
  hasActivePayrollEntries,
  periodLabel,
  type PayrollScope,
} from "@/lib/payroll";
import {
  cancelPersonnelAccrual,
  cancelPersonnelMovement,
  deletePersonnel,
  listCashAccounts,
  listPersonnel,
  listPersonnelLedger,
  listProfiles,
  type AccrualRecord,
  type MovementRecord,
  type PersonnelRecord,
  type PersonnelStatus,
} from "@/lib/payroll-db";

const PersonnelDialog = lazy(() =>
  import("./PayrollDialogs").then((m) => ({ default: m.PersonnelDialog })),
);
const AccrualDialog = lazy(() =>
  import("./PayrollDialogs").then((m) => ({ default: m.AccrualDialog })),
);
const MovementDialog = lazy(() =>
  import("./PayrollDialogs").then((m) => ({ default: m.MovementDialog })),
);
const CancelDialog = lazy(() =>
  import("./PayrollDialogs").then((m) => ({ default: m.CancelDialog })),
);

const PAGE_SIZE = 50;

/** Seçili kişinin ekstresi: tahakkuk ve hareketler tek sorguda paralel okunur. */
type PersonnelLedger = { accruals: AccrualRecord[]; movements: MovementRecord[] };

export function PayrollWorkspace({ scope }: { scope: PayrollScope }) {
  const info = PAYROLL_SCOPES[scope];
  const { hasRole } = useAuth();
  const isAdmin = hasRole("admin");
  const canWrite = hasRole("accounting");
  const qc = useQueryClient();

  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [status, setStatus] = useState<PersonnelStatus>("active");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<PersonnelRecord | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [dialog, setDialog] = useState<null | "person" | "accrual" | "movement">(null);
  const [editing, setEditing] = useState<PersonnelRecord | null>(null);
  const [cancelTarget, setCancelTarget] = useState<null | {
    kind: "accrual" | "movement";
    id: string;
    label: string;
  }>(null);
  const [deleteTarget, setDeleteTarget] = useState<PersonnelRecord | null>(null);

  // Arama sunucu tarafında çalışsın diye 300 ms beklenir; her tuşta sorgu atmaz.
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(search.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const people = useQuery({
    queryKey: ["payroll-list", scope, term, status, page],
    queryFn: () => listPersonnel({ scope, search: term, status, page }),
  });

  // Liste yenilendiğinde seçili kart tazelenir; seçim yoksa ilk kart seçilir.
  useEffect(() => {
    const rows = people.data?.rows ?? [];
    setSelected((current) => {
      if (!current) return rows[0] ?? null;
      const fresh = rows.find((row) => row.id === current.id);
      return fresh ? { ...current, ...fresh } : current;
    });
  }, [people.data]);

  const personId = selected?.id;
  // Tahakkuk ve hareketler TEK sorguda `Promise.all` ile paralel okunur; ekran
  // iki tur beklemek yerine tek turda dolar.
  const ledger = useQuery({
    queryKey: ["payroll-ledger", personId],
    queryFn: () => listPersonnelLedger(personId as string),
    enabled: Boolean(personId),
  });
  const accounts = useQuery({
    queryKey: ["payroll-accounts"],
    queryFn: listCashAccounts,
    enabled: canWrite,
  });
  const profiles = useQuery({
    queryKey: ["payroll-profiles"],
    queryFn: listProfiles,
    enabled: canWrite && isAdmin,
  });

  const accrualRows = ledger.data?.accruals ?? [];
  const movementRows = ledger.data?.movements ?? [];
  const statement = buildPayrollStatement({
    accruals: accrualRows,
    movements: movementRows,
    from,
    to,
    includeCancelled,
  });
  const rows = people.data?.rows ?? [];
  const count = people.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const ledgerLoading = ledger.isPending;
  const ledgerError = ledger.error;
  // Sunucudaki `delete_personnel` kuralının arayüz karşılığı: aktif satır varsa
  // kart silinemez (kullanıcı boşuna istek atmasın).
  const deleteBlocked = hasActivePayrollEntries(accrualRows, movementRows);

  const cancel = useMutation({
    mutationFn: async (target: { kind: "accrual" | "movement"; id: string }) =>
      target.kind === "accrual"
        ? cancelPersonnelAccrual(target.id)
        : cancelPersonnelMovement(target.id),
    onSuccess: (_data, target) => {
      // İyimser güncelleme: iptal edilen satır yerel önbellekte ANINDA işaretlenir,
      // ekran sunucu yanıtını/yenilemeyi beklemez.
      if (personId) {
        qc.setQueryData<PersonnelLedger>(["payroll-ledger", personId], (current) => {
          if (!current) return current;
          const stamp = new Date().toISOString();
          return target.kind === "accrual"
            ? {
                ...current,
                accruals: current.accruals.map((row) =>
                  row.id === target.id ? { ...row, cancelled_at: stamp } : row,
                ),
              }
            : {
                ...current,
                movements: current.movements.map((row) =>
                  row.id === target.id ? { ...row, cancelled_at: stamp } : row,
                ),
              };
        });
      }
      toast.success("Kayıt iptal edildi");
      qc.invalidateQueries({ queryKey: ["payroll"] });
      setCancelTarget(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /**
   * Kart silme.
   *
   * Sunucu (`delete_personnel`) aktif tahakkuk/hareket varken silmeyi reddeder.
   * Başarılı silmede liste önbelleği iyimser olarak ANINDA güncellenir: kart
   * listeden çıkar, sayaç düşer ve seçim bir sonraki karta kayar; ardından
   * sayfalama/sayı sunucudan tazelenir.
   */
  const remove = useMutation({
    mutationFn: (id: string) => deletePersonnel(id),
    onSuccess: (_data, id) => {
      qc.setQueriesData<{ rows: PersonnelRecord[]; count: number }>(
        { queryKey: ["payroll-list"] },
        (current) =>
          current
            ? {
                rows: current.rows.filter((row) => row.id !== id),
                count: Math.max(0, current.count - 1),
              }
            : current,
      );
      qc.removeQueries({ queryKey: ["payroll-ledger", id] });
      setSelected((current) => {
        if (!current || current.id !== id) return current;
        const cached = qc.getQueryData<{ rows: PersonnelRecord[] }>([
          "payroll-list",
          scope,
          term,
          status,
          page,
        ]);
        return cached?.rows[0] ?? null;
      });
      setDeleteTarget(null);
      toast.success("Kart silindi");
      qc.invalidateQueries({ queryKey: ["payroll"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /** Ekstre: devreden bakiye + dönem satırları + dönem sonu (CSV). */
  function exportCsv() {
    if (!selected) return;
    const head = [
      "Tarih",
      "Tür",
      "Açıklama",
      info.balancePositive + " (tahakkuk)",
      "Ödeme / Kesinti",
      "Yürüyen Bakiye",
    ];
    const opening = ["", "Devreden bakiye", "", "", "", statement.opening].map(csvCell).join(";");
    const lines = statement.rows.map((row) =>
      [
        row.date ? formatDate(row.date) : "",
        row.cancelled ? row.title + " (iptal)" : row.title,
        row.note,
        row.charge || "",
        row.paid || "",
        row.run,
      ]
        .map(csvCell)
        .join(";"),
    );
    const closing = [
      "",
      "Dönem sonu",
      "",
      statement.totalCharge,
      statement.totalPaid,
      statement.closing,
    ]
      .map(csvCell)
      .join(";");
    const blob = new Blob(["\uFEFF" + [head.join(";"), opening, ...lines, closing].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (scope === "partner" ? "ortaklar-" : "personel-") + selected.code + ".csv";
    a.click();
  }

  return (
    <div className="space-y-4 print:space-y-2">
      <PageHeader
        title={info.title}
        description={
          scope === "partner"
            ? "Ortak huzur hakkı, kâr payı, avans ve borç takibi. Kayıtları yalnızca yönetici görür."
            : "Maaş tahakkuku, avans, kesinti ve ödemeler; kasa hareketleri otomatik oluşur."
        }
        actions={
          <>
            {canWrite && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setDialog("person");
                }}
              >
                <Plus />
                {info.createLabel}
              </Button>
            )}
          </>
        }
      />

      {!canWrite && (
        <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Bu ekranı görüntüleyebilirsiniz; tahakkuk ve ödeme girmek için muhasebe yetkisi gerekir.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Input
          className="max-w-xs"
          placeholder={info.person + " ara (ad, kod, telefon)…"}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v as PersonnelStatus);
            setPage(0);
          }}
        >
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Aktif kayıtlar</SelectItem>
            <SelectItem value="passive">Pasif kayıtlar</SelectItem>
            <SelectItem value="all">Tüm kayıtlar</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">{count} kayıt</span>
      </div>

      <MoneyTotals
        values={[
          [
            selected ? balanceCaption(scope, Number(selected.balance)) : "Bakiye",
            formatTL(selected?.balance ?? 0),
          ],
          ["Devreden bakiye", formatTL(statement.opening)],
          ["Dönem tahakkuku", formatTL(statement.totalCharge)],
          ["Dönem ödemesi / kesintisi", formatTL(statement.totalPaid)],
          ["Dönem sonu bakiye", formatTL(statement.closing)],
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        {/* Kişi listesi: sunucu taraflı arama + sayfalama */}
        <div className="min-w-0 self-start rounded-lg border bg-card">
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
            <span className="text-sm font-medium">{info.person} listesi</span>
            <span className="text-xs text-muted-foreground">
              {count === 0
                ? "—"
                : `${page * PAGE_SIZE + 1}–${Math.min(count, (page + 1) * PAGE_SIZE)} / ${count}`}
            </span>
          </div>
          <Table fit>
            <TableHeader>
              <TableRow>
                <TableHead>Kod</TableHead>
                <TableHead>Ad Soyad</TableHead>
                <TableHead className="text-right">Bakiye</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {people.isError && (
                <TableRow>
                  <TableCell colSpan={3} className="py-8 text-center text-sm text-destructive">
                    {(people.error as Error).message}
                  </TableCell>
                </TableRow>
              )}
              {!people.isError && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="py-8 text-center text-sm text-muted-foreground">
                    {people.isPending ? "Yükleniyor…" : "Kayıt bulunamadı."}
                  </TableCell>
                </TableRow>
              )}
              {rows.map((row) => (
                <TableRow
                  key={row.id}
                  onClick={() => setSelected(row)}
                  className={`cursor-pointer ${selected?.id === row.id ? "bg-muted/60" : ""}`}
                >
                  <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                    {row.code}
                  </TableCell>
                  <TableCell className="min-w-0">
                    <div className="truncate font-medium">
                      {row.full_name}
                      {row.active ? "" : " (pasif)"}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{row.phone || "—"}</div>
                  </TableCell>
                  <TableCell
                    className={`whitespace-nowrap text-right tabular-nums ${Number(row.balance) < 0 ? "text-destructive" : ""}`}
                  >
                    {formatTL(row.balance)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Önceki
            </Button>
            <span className="text-xs text-muted-foreground">
              Sayfa {page + 1} / {pages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page + 1 >= pages}
              onClick={() => setPage((p) => Math.min(pages - 1, p + 1))}
            >
              Sonraki
            </Button>
          </div>
        </div>

        {/* Seçili kişinin ekstresi */}
        <div className="min-w-0 rounded-lg border bg-card">
          {!selected ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              Ekstre için listeden bir {info.person.toLocaleLowerCase("tr")} seçin.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {selected.full_name}{" "}
                    <span className="font-mono text-xs text-muted-foreground">{selected.code}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {balanceCaption(scope, Number(selected.balance))}: {formatTL(selected.balance)}
                    {selected.active ? "" : " · pasif kart"}
                    {Number(selected.monthly_amount) > 0
                      ? " · aylık " + formatTL(selected.monthly_amount)
                      : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 print:hidden">
                  {canWrite && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditing(selected);
                          setDialog("person");
                        }}
                      >
                        Kartı düzenle
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => setDeleteTarget(selected)}
                      >
                        <Trash2 />
                        Sil
                      </Button>
                      <Button size="sm" onClick={() => setDialog("accrual")}>
                        <ReceiptText />
                        Tahakkuk
                      </Button>
                      <Button size="sm" onClick={() => setDialog("movement")}>
                        <Wallet />
                        Ödeme / Hareket
                      </Button>
                    </>
                  )}
                  <Button size="sm" variant="outline" onClick={exportCsv}>
                    <Download />
                    Excel
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => window.print()}>
                    <Printer />
                    Yazdır
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-b px-3 py-2 print:hidden">
                <Input
                  className="w-40"
                  type="date"
                  aria-label="Başlangıç tarihi"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
                <Input
                  className="w-40"
                  type="date"
                  aria-label="Bitiş tarihi"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
                {(from || to) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setFrom("");
                      setTo("");
                    }}
                  >
                    Tarihi temizle
                  </Button>
                )}
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    checked={includeCancelled}
                    onCheckedChange={(v) => setIncludeCancelled(v === true)}
                  />
                  İptal edilenleri göster
                </label>
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tarih</TableHead>
                    <TableHead>Tür</TableHead>
                    <TableHead>Açıklama</TableHead>
                    <TableHead className="text-right">Alacak / Tahakkuk</TableHead>
                    <TableHead className="text-right">Ödeme / Kesinti</TableHead>
                    <TableHead className="text-right">Yürüyen Bakiye</TableHead>
                    <TableHead className="w-10 print:hidden" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="bg-muted/40">
                    <TableCell colSpan={3} className="font-medium">
                      Devreden bakiye
                    </TableCell>
                    <TableCell />
                    <TableCell />
                    <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                      {ledgerLoading ? "…" : formatTL(statement.opening)}
                    </TableCell>
                    <TableCell className="print:hidden" />
                  </TableRow>
                  {ledgerError && (
                    <TableRow>
                      <TableCell colSpan={7} className="py-8 text-center text-sm text-destructive">
                        {ledgerError.message}
                      </TableCell>
                    </TableRow>
                  )}
                  {!ledgerError && !ledgerLoading && statement.rows.length === 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-8 text-center text-sm text-muted-foreground"
                      >
                        Seçilen tarih aralığında tahakkuk veya hareket yok.
                      </TableCell>
                    </TableRow>
                  )}
                  {statement.rows.map((row) => (
                    <TableRow
                      key={row.source + row.id}
                      className={row.cancelled ? "opacity-60" : ""}
                    >
                      <TableCell className="whitespace-nowrap">
                        {row.source === "accrual"
                          ? periodLabel(row.date)
                          : row.date
                            ? formatDate(row.date)
                            : "—"}
                      </TableCell>
                      <TableCell
                        className={`whitespace-nowrap ${row.cancelled ? "line-through" : ""}`}
                      >
                        {row.title}
                        {row.cancelled ? " (iptal)" : ""}
                      </TableCell>
                      <TableCell className="min-w-0 max-w-[22rem]">
                        <div
                          className={`truncate ${row.cancelled ? "line-through" : ""}`}
                          title={row.note}
                        >
                          {row.note || "—"}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {row.charge ? formatTL(row.charge) : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {row.paid ? formatTL(row.paid) : "—"}
                      </TableCell>
                      <TableCell
                        className={`whitespace-nowrap text-right tabular-nums ${row.run < 0 ? "text-destructive" : ""}`}
                      >
                        {formatTL(row.run)}
                      </TableCell>
                      <TableCell className="print:hidden">
                        {canWrite && !row.cancelled && (
                          <Button
                            variant="ghost"
                            size="icon"
                            title="İptal et"
                            aria-label={row.title + " kaydını iptal et"}
                            onClick={() =>
                              setCancelTarget({
                                kind: row.source,
                                id: row.id,
                                label: row.title + " · " + formatTL(row.charge || row.paid),
                              })
                            }
                          >
                            <Ban className="h-4 w-4" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!ledgerError && statement.rows.length > 0 && (
                    <TableRow className="bg-muted/20 font-medium">
                      <TableCell colSpan={3}>Dönem sonu</TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {formatTL(statement.totalCharge)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {formatTL(statement.totalPaid)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {formatTL(statement.closing)}
                      </TableCell>
                      <TableCell className="print:hidden" />
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </>
          )}
        </div>
      </div>

      {/* Ağır formlar yalnızca açıldığında yüklenir (kod bölme kuralı). */}
      <Suspense fallback={null}>
        {dialog === "person" && (
          <PersonnelDialog
            scope={scope}
            person={editing}
            profiles={isAdmin ? (profiles.data ?? []) : []}
            open
            onOpenChange={(value) => {
              if (!value) {
                setDialog(null);
                setEditing(null);
              }
            }}
          />
        )}
        {dialog === "accrual" && selected && (
          <AccrualDialog
            person={selected}
            accruals={accrualRows}
            open
            onOpenChange={(value) => {
              if (!value) setDialog(null);
            }}
          />
        )}
        {dialog === "movement" && selected && (
          <MovementDialog
            scope={scope}
            person={selected}
            accounts={accounts.data ?? []}
            open
            onOpenChange={(value) => {
              if (!value) setDialog(null);
            }}
          />
        )}
        {cancelTarget && (
          <CancelDialog
            open
            title="Kaydı iptal et"
            description={
              (scope === "partner"
                ? "Ortak kaydı silinmez, iptal edilir. Varsa bağlı kasa hareketi de iptal edilir ve kasa bakiyesi düzelir: "
                : "Kayıt silinmez, iptal edilir. Varsa bağlı kasa hareketi de iptal edilir ve kasa bakiyesi düzelir: ") +
              cancelTarget.label
            }
            pending={cancel.isPending}
            onConfirm={() => cancel.mutate({ kind: cancelTarget.kind, id: cancelTarget.id })}
            onOpenChange={(value) => {
              if (!value) setCancelTarget(null);
            }}
          />
        )}
        {deleteTarget && (
          <AlertDialog
            open
            onOpenChange={(value) => {
              if (!value && !remove.isPending) setDeleteTarget(null);
            }}
          >
            <AlertDialogContent className="w-[calc(100%-2rem)]">
              <AlertDialogHeader>
                <AlertDialogTitle>{info.person} kartı silinsin mi?</AlertDialogTitle>
                <AlertDialogDescription>
                  {deleteTarget.full_name} ({deleteTarget.code}) kalıcı olarak silinir. Bu işlem geri
                  alınamaz ve denetim kaydına (audit_log) yazılır.
                </AlertDialogDescription>
              </AlertDialogHeader>
              {deleteBlocked && (
                <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {PAYROLL_DELETE_BLOCKED}
                </p>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={remove.isPending}>Vazgeç</AlertDialogCancel>
                <AlertDialogAction
                  className={buttonVariants({ variant: "destructive" })}
                  disabled={deleteBlocked || ledgerLoading || remove.isPending}
                  onClick={(event) => {
                    event.preventDefault();
                    // Ekstre yüklenirken veya aktif hareket varken istek atılmaz.
                    if (!deleteBlocked && !ledgerLoading) remove.mutate(deleteTarget.id);
                  }}
                >
                  {remove.isPending ? "Siliniyor…" : "Sil"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </Suspense>
    </div>
  );
}
