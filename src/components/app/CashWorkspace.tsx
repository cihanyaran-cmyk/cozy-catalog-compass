import { MoneyTotals } from "@/components/app/MoneyTotals";
import { FinanceEntryDialog } from "@/components/app/FinanceEntryDialog";
import { ExpenseReport } from "@/components/app/ExpenseReport";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Landmark,
  Wallet,
  FileText,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Plus,
  Pencil,
  Trash2,
  Search,
  X,
  Printer,
  Receipt,
  Settings2,
  Download,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import {
  CASH_ACCOUNT_LABELS,
  LEDGER_SORT_LABELS,
  carryBalance,
  chronologicalLines,
  closingBalance,
  expenseCategoryNames,
  movementDay,
  movementMatches,
  periodTotals,
  runningBalances,
  showsCarryRow,
  sortLedgerLines,
  validCashAmount,
  type LedgerSortOrder,
} from "@/lib/cash-workspace";
import {
  COLLECTION_CATEGORY,
  COLLECTION_CATEGORY_LABEL,
  CUSTOMER_REFUND_CATEGORY,
  FALLBACK_CATEGORY,
  NO_PARTY,
  SUPPLIER_PAYMENT_CATEGORY,
  TRANSFER_CATEGORY,
  cleanEntryDescription,
  expenseEntryError,
  hasParty,
  isCollectionCategory,
  isDekontMode,
  isExpenseMode,
  isNoteMode,
  isPaymentCategory,
  partyKind,
  paymentAutoDescription,
  paymentCategoryLabel,
  paymentDescriptionLabel,
  resolveCategory,
  transferCounterpart,
  transferRowTitle,
  uuidFromText,
  type FinanceEntryValues,
  type FinanceMode,
} from "@/lib/finance-entry";
import { expensePostMessage, expensePostPlan, runExpensePost } from "@/lib/expense-post";
import { isDekontCategory } from "@/lib/dekont";
import { formatTL, formatDate, formatDateTime } from "@/lib/format";
import { PAYROLL_CASH_LOCK_NOTE, isPayrollCashRef } from "@/lib/payroll";
import { downloadCsv } from "@/lib/reports";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Movement = Tables<"cash_movements">;
const todayStr = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
const dayOf = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) : todayStr();
const emptyForm: FinanceEntryValues = {
  mode: "in",
  account_id: "",
  direction: "in",
  category: COLLECTION_CATEGORY,
  amount: "",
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
  date: todayStr(),
};
const sections = [
  { key: "bank", label: "Banka", icon: Landmark },
  { key: "cash", label: "Kasa", icon: Wallet },
  { key: "instruments", label: "Çek / Senet", icon: FileText },
  { key: "in", label: "Girenler", icon: ArrowDownLeft },
  { key: "out", label: "Çıkanlar", icon: ArrowUpRight },
  { key: "expenses", label: "İşletme Giderleri", icon: Receipt },
  { key: "manage", label: "Hesap & Başlık Yönetimi", icon: Settings2 },
];

/** Hareket listesi (özet kartları, filtreler, tablo) yalnızca bu sekmelerde görünür. */
const ledgerSections = ["bank", "cash", "instruments", "in", "out"];

export function CashWorkspace() {
  const qc = useQueryClient();
  const canWrite = useAuth().hasRole("accounting");
  const [section, setSection] = useState("bank");
  const [accountFilter, setAccountFilter] = useState("all");
  const [searchText, setSearchText] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [onlyPartyMoves, setOnlyPartyMoves] = useState(false);
  /** Defter sırası: varsayılan eskiden yeniye (kronolojik muhasebe defteri). */
  const [sortOrder, setSortOrder] = useState<LedgerSortOrder>("asc");
  const [form, setForm] = useState(emptyForm);
  const [accountForm, setAccountForm] = useState({ name: "", kind: "cash" });
  const [categoryName, setCategoryName] = useState("");
  const [editing, setEditing] = useState<Movement | null>(null);
  const [deleting, setDeleting] = useState<Movement | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);
  // Hesap ve gider başlığı yönetimi
  const [accountDialog, setAccountDialog] = useState<{
    account: Tables<"cash_accounts">;
    name: string;
    kind: string;
  } | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<Tables<"cash_accounts"> | null>(null);
  const [categoryDialog, setCategoryDialog] = useState<{ name: string; next: string } | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<string | null>(null);
  const [manageBusy, setManageBusy] = useState(false);

  const accounts = useQuery({
    queryKey: ["cash_accounts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("cash_accounts").select("*").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const transfers = useQuery({
    queryKey: ["finance_transfers", "workspace"],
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
  const customers = useQuery({
    queryKey: ["finance-customers"],
    queryFn: async () =>
      (await supabase.from("customers").select("id,full_name,balance,active").order("full_name"))
        .data ?? [],
  });
  const suppliers = useQuery({
    queryKey: ["finance-suppliers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("suppliers")
        .select("id,name,active")
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const categories = useQuery({
    queryKey: ["expense-categories"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("expense_categories")
        .select("name")
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const custPayments = useQuery({
    queryKey: ["payments", "workspace"],
    queryFn: async () =>
      (
        await supabase
          .from("payments")
          .select("id,customer_id,sale_id,amount,note,created_at")
          .is("cancelled_at", null)
          .order("created_at", { ascending: false })
          .limit(1000)
      ).data ?? [],
  });
  const moves = useQuery({
    queryKey: ["cash_movements", "workspace"],
    queryFn: async () => {
      const result: Movement[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase
          .from("cash_movements")
          .select("*")
          .is("cancelled_at", null)
          .order("created_at", { ascending: false })
          .order("id")
          .range(offset, offset + 999);
        if (error) throw error;
        result.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      return result;
    },
  });
  const accountMap = new Map(accounts.data?.map((a) => [a.id, a]));
  const supplierMap = new Map(suppliers.data?.map((s) => [s.id, s.name]));
  const customerMap = new Map(customers.data?.map((c) => [c.id, c.full_name]));

  const partyNameForMove = (m: Movement) => {
    if (m.supplier_id) return supplierMap.get(m.supplier_id) || "—";
    const desc = String(m.description || "");
    const mTime = new Date(m.created_at || 0).getTime();
    const tr = (transfers.data ?? []).find(
      (t) =>
        desc.includes(t.id) ||
        (m.ref_id && t.id === m.ref_id) ||
        (Number(t.amount) === Number(m.amount) &&
          Math.floor(Math.abs(new Date(t.created_at || 0).getTime() - mTime) / 86400000) === 0 &&
          (t.source_kind === "customer" || t.target_kind === "customer")),
    );
    if (tr) {
      if (tr.source_kind === "customer") return customerMap.get(tr.source_id) || "—";
      if (tr.target_kind === "customer") return customerMap.get(tr.target_id) || "—";
      if (tr.source_kind === "supplier") return supplierMap.get(tr.source_id) || "—";
      if (tr.target_kind === "supplier") return supplierMap.get(tr.target_id) || "—";
    }
    if (m.direction === "in") {
      const py = (custPayments.data ?? []).find(
        (p) =>
          (m.ref_id && p.id === m.ref_id) ||
          (Number(p.amount) === Number(m.amount) &&
            Math.floor(Math.abs(new Date(p.created_at || 0).getTime() - mTime) / 86400000) === 0),
      );
      if (py?.customer_id) return customerMap.get(py.customer_id) || "—";
    }
    const matchedCust = (customers.data ?? []).find(
      (c) =>
        c.full_name &&
        desc.toLocaleLowerCase("tr-TR").includes(c.full_name.toLocaleLowerCase("tr-TR")),
    );
    return matchedCust ? matchedCust.full_name : "—";
  };

  // Virman satırında paranın geldiği / gittiği karşı hesabı adıyla göstermek için.
  const transferFor = (m: Movement | null) => {
    if (!m) return null;
    const ref = m.ref_type ?? "";
    if (!ref.startsWith("virman")) return null;
    const id = m.ref_id ?? uuidFromText(m.description);
    return (transfers.data ?? []).find((t) => t.id === id) ?? null;
  };
  const endpointName = (kind?: string | null, id?: string | null) => {
    if (!kind || !id) return "";
    if (kind === "cash") return accountMap.get(id)?.name ?? "";
    if (kind === "customer") return customerMap.get(id) ?? "";
    if (kind === "supplier") return supplierMap.get(id) ?? "";
    return "";
  };
  const moveKindLabel = (m: Movement) =>
    accountMap.get(m.account_id)?.kind === "bank"
      ? m.direction === "in"
        ? "Gelen Havale"
        : "Giden Havale"
      : m.direction === "in"
        ? "Giriş"
        : "Çıkış";
  const transferLabelFor = (m: Movement) => {
    const transfer = transferFor(m);
    if (transfer) {
      const other = transferCounterpart(transfer, m.account_id);
      // Karşı hesap adı Açıklama sütununda ayrı satırda gösterilir.
      return transferRowTitle({
        ownKind: accountMap.get(m.account_id)?.kind,
        direction: m.direction,
        otherKind:
          other?.kind === "cash" ? (accountMap.get(other.id)?.kind ?? "cash") : (other?.kind ?? ""),
      });
    }
    if ((m.ref_type ?? "").startsWith("virman")) {
      return m.direction === "in" ? "Virman Girişi" : "Virman Çıkışı";
    }
    return "";
  };
  // Açıklama sütununda virmanın karşı hesabını ayrıca yazmak için.
  const transferCounterpartName = (m: Movement) => {
    const transfer = transferFor(m);
    if (!transfer) return "";
    const other = transferCounterpart(transfer, m.account_id);
    return other ? endpointName(other.kind, other.id) : "";
  };

  const cleanMoveDesc = (raw: string | null) => cleanEntryDescription(raw);

  /**
   * Formdaki cari hareketinin standart otomatik açıklaması
   * (`Müşteri tahsilatı — ABC Mobilya` / `Tedarikçi ödemesi — Öz Ahşap`);
   * cari hareketi olmayan başlıklarda boş döner.
   */
  const autoNoteFor = (category: string) =>
    paymentAutoDescription(
      category,
      isCollectionCategory(category)
        ? (customerMap.get(form.customer_id) ?? "")
        : (supplierMap.get(form.supplier_id) ?? ""),
    );

  const selectedAccounts = (accounts.data ?? []).filter(
    (a) => section === "in" || section === "out" || movementMatches(section, a.kind, "in"),
  );
  const q = searchText.trim().toLocaleLowerCase("tr-TR");
  const hasDate = Boolean(dateFrom || dateTo);

  /** Sekme, hesap, cari ve arama filtresi; tarih aralığı ayrı uygulanır. */
  const scopedRows = (moves.data ?? []).filter((m) => {
    if (!movementMatches(section, accountMap.get(m.account_id)?.kind ?? "", m.direction))
      return false;
    if (accountFilter !== "all" && m.account_id !== accountFilter) return false;
    const party = partyNameForMove(m);
    if ((hasDate || onlyPartyMoves) && party === "—") return false;
    if (q) {
      const hay = [
        accountMap.get(m.account_id)?.name || "",
        party,
        transferLabelFor(m),
        transferCounterpartName(m),
        cleanMoveDesc(m.description),
        paymentCategoryLabel(m.category),
        m.document_no || "",
        m.amount,
      ]
        .join(" ")
        .toLocaleLowerCase("tr-TR");
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  /** Başlangıç tarihinden önceki net toplam: tablonun ilk satırı (Devreden Bakiye). */
  const carry = carryBalance(scopedRows, dateFrom);
  const rows = sortLedgerLines(
    scopedRows.filter((m) => {
      const day = movementDay(m.created_at);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      return true;
    }),
    sortOrder,
  );
  /** Excel (CSV) ve yazdırma çıktısı: tablo sırası ne olursa olsun eskiden yeniye. */
  const exportRows = chronologicalLines(rows);

  const totals = periodTotals(rows);
  const secIn = totals.totalIn;
  const secOut = totals.totalOut;
  /** Devreden satırı yalnızca tarih filtresi veya geçmiş hareket varken gösterilir. */
  const showCarry = Boolean(dateFrom) || carry !== 0;
  const closeBalance = closingBalance(carry, totals);
  /** Satır bazlı yürüyen bakiye; devreden bakiyenin üzerine eklenir. */
  const runById = runningBalances(rows, carry);
  const balanceTone = (value: number | undefined) =>
    "whitespace-nowrap text-right tabular-nums " +
    ((value ?? 0) < 0 ? "font-semibold text-destructive" : "font-medium");
  /**
   * Tablo, CSV ve yazdırma çıktısında aynı başlık / açıklama metni kullanılır.
   * Eski kayıtların `Tahsilat` başlığı standart `Müşteri tahsilatı` adıyla gösterilir.
   */
  const lineTitle = (m: Movement) =>
    [transferLabelFor(m) || moveKindLabel(m), paymentCategoryLabel(m.category)]
      .filter(Boolean)
      .join(" · ");
  const lineNote = (m: Movement) => {
    const label = transferLabelFor(m);
    const other = transferCounterpartName(m);
    const cleaned = cleanMoveDesc(m.description);
    // Cari hareketinde açıklama da standart ada çevrilir (`Müşteri tahsilatı — X`).
    const note = isPaymentCategory(m.category) ? paymentDescriptionLabel(cleaned) : cleaned;
    if (!label) return note || paymentCategoryLabel(m.category) || "";
    return [other && !label.includes(other) ? "Karşı hesap: " + other : "", note]
      .filter(Boolean)
      .join(" · ");
  };
  const visible = rows.slice(page * 50, (page + 1) * 50);
  /** Sayfa sayısı: sayfalama düğmeleri ve devreden satırın yeri bununla belirlenir. */
  const pageCount = Math.max(1, Math.ceil(rows.length / 50));
  /**
   * Devreden bakiye satırı: eskiden yeniye görünümde tablonun en üstünde,
   * yeniden eskiye görünümde en altta yer alır (kronolojik konumu korunur);
   * çok sayfalı listede yalnızca kronolojik olarak doğru sayfada gösterilir.
   */
  const showCarryHere = showCarry && showsCarryRow(sortOrder, page, pageCount);
  const carryRow = (
    <TableRow key="carry" className="bg-muted/40 hover:bg-muted/40">
      <TableCell colSpan={5} className="text-sm text-muted-foreground">
        Devreden Bakiye
        {dateFrom ? ` (${formatDate(dateFrom)} öncesi)` : " (önceki hareketler)"}
      </TableCell>
      <TableCell className="text-right text-muted-foreground">—</TableCell>
      <TableCell className="text-right text-muted-foreground">—</TableCell>
      <TableCell className={balanceTone(carry)}>{formatTL(carry)}</TableCell>
      {canWrite && <TableCell />}
    </TableRow>
  );
  const catNames = expenseCategoryNames([
    COLLECTION_CATEGORY,
    SUPPLIER_PAYMENT_CATEGORY,
    ...(categories.data ?? []).map((c) => c.name),
    ...(editing ? [editing.category] : []),
  ]).filter((c) => c !== TRANSFER_CATEGORY);
  const editTransfer = transferFor(editing);
  const isTransferEdit = Boolean(
    editing && (editTransfer || editing.ref_type === "virman_internal"),
  );
  const isCashTransferEdit = Boolean(
    isTransferEdit &&
    (editTransfer
      ? editTransfer.source_kind === "cash" && editTransfer.target_kind === "cash"
      : true),
  );
  const editTitle = !editing
    ? "Finansal İşlem Ekle"
    : isCashTransferEdit
      ? "Virmanı Düzenle"
      : isDekontCategory(editing.category)
        ? "Kasa / Banka Dekontu Düzenle"
        : accountMap.get(editing.account_id)?.kind === "bank"
          ? editing.direction === "in"
            ? "Gelen Havale Düzenle"
            : "Giden Havale Düzenle"
          : editing.direction === "in"
            ? "Giriş / Tahsilat Düzenle"
            : "Çıkış / Ödeme Düzenle";
  const dialogModes: FinanceMode[] | undefined = editing
    ? isCashTransferEdit
      ? ["virman"]
      : isDekontCategory(editing.category)
        ? ["dekont"]
        : ["in", "out"]
    : undefined;
  const isInstrument = ["check", "note"].includes(accountMap.get(form.account_id)?.kind ?? "");
  const error = accounts.isError || moves.isError || suppliers.isError || categories.isError;
  function printStatement() {
    const w = window.open("", "_blank");
    if (!w) return;
    // Tablo, CSV ve yazdırma aynı üç kolonlu defter düzenini kullanır.
    const cell = (value: string | number, right: boolean, negative: boolean) =>
      '<td style="text-align:' +
      (right ? "right" : "left") +
      (negative ? ";color:#b91c1c;font-weight:700" : "") +
      '">' +
      (typeof value === "number" ? formatTL(value) : value) +
      "</td>";
    const row = (values: (string | number)[]) =>
      "<tr>" +
      values
        .map((value, index) => cell(value, index >= 5, typeof value === "number" && value < 0))
        .join("") +
      "</tr>";
    const body =
      (showCarry
        ? row([
            "",
            "",
            "Devreden Bakiye" + (dateFrom ? " (" + formatDate(dateFrom) + " öncesi)" : ""),
            "",
            "",
            "—",
            "—",
            carry,
          ])
        : "") +
      exportRows
        .map((m) =>
          row([
            formatDateTime(m.created_at),
            accountMap.get(m.account_id)?.name || "",
            lineTitle(m),
            partyNameForMove(m),
            lineNote(m),
            m.direction === "in" ? m.amount : "—",
            m.direction === "out" ? m.amount : "—",
            runById.get(m.id) ?? carry,
          ]),
        )
        .join("");
    const heads = [
      "Tarih",
      "Hesap",
      "Tür / Başlık",
      "Cari",
      "Açıklama",
      "Giren",
      "Çıkan",
      "Yürüyen Bakiye",
    ]
      .map(
        (label, index) =>
          '<th style="text-align:' + (index >= 5 ? "right" : "left") + '">' + label + "</th>",
      )
      .join("");
    const foot = row(["", "", "Dönem Toplamı", "", "", secIn, secOut, closeBalance]);
    w.document.write(
      "<html><head><title>Ekstre</title><style>body{font-family:sans-serif;padding:20px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ddd;padding:6px}tfoot td{background:#f5f5f5;font-weight:700}</style></head><body><h2>Kasa & Finans Ekstresi</h2><p>Devreden Bakiye: <b>" +
        formatTL(carry) +
        "</b> | Giren: <b>" +
        formatTL(secIn) +
        "</b> | Çıkan: <b>" +
        formatTL(secOut) +
        "</b> | Dönem Sonu Bakiye: <b>" +
        formatTL(closeBalance) +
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

  /** CSV indirme: tablo ile aynı kolonlar, BOM + ';' ayracı ile Excel uyumlu. */
  function exportCsv() {
    const head = [
      "Tarih",
      "Hesap",
      "Tür / Başlık",
      "Cari (Müşteri / Tedarikçi)",
      "Açıklama",
      "Giren (₺)",
      "Çıkan (₺)",
      "Yürüyen Bakiye (₺)",
    ];
    const list: (string | number)[][] = [];
    if (showCarry) {
      list.push([
        dateFrom ? formatDate(dateFrom) + " öncesi" : "",
        "",
        "Devreden Bakiye",
        "",
        "",
        "",
        "",
        carry,
      ]);
    }
    for (const m of exportRows) {
      list.push([
        formatDateTime(m.created_at),
        accountMap.get(m.account_id)?.name || "",
        lineTitle(m),
        partyNameForMove(m),
        lineNote(m),
        m.direction === "in" ? m.amount : "",
        m.direction === "out" ? m.amount : "",
        runById.get(m.id) ?? carry,
      ]);
    }
    list.push(["", "", "Dönem Toplamı", "", "", secIn, secOut, closeBalance]);
    const suffix = (dateFrom ? "_" + dateFrom : "") + (dateTo ? "_" + dateTo : "");
    downloadCsv(`kasa-hareketleri${suffix}.csv`, head, list);
  }

  function startNew() {
    setEditing(null);
    const isOut = section === "out";
    setForm({
      ...emptyForm,
      mode: isOut ? "out" : "in",
      direction: isOut ? "out" : "in",
      category: isOut ? FALLBACK_CATEGORY : COLLECTION_CATEGORY,
      account_id:
        (accountFilter !== "all" ? accountFilter : selectedAccounts.find((a) => a.active)?.id) ??
        "",
      date: todayStr(),
    });
    setOpen(true);
  }

  function startEdit(m: Movement) {
    // Personel/ortak ödemeleri kasa ekranından düzenlenemez: kişi bakiyesi,
    // avans ve kasa satırı birlikte iptal edilmelidir (tek DB işlemi).
    if (isPayrollCashRef(m.ref_type)) {
      toast.error(PAYROLL_CASH_LOCK_NOTE);
      return;
    }
    setEditing(m);
    const base: FinanceEntryValues = {
      ...emptyForm,
      account_id: m.account_id,
      date: dayOf(m.created_at),
    };
    const tr = transferFor(m);
    if (tr) {
      const cashToCash = tr.source_kind === "cash" && tr.target_kind === "cash";
      if (cashToCash) {
        setForm({
          ...base,
          mode: "virman",
          source_kind: "account",
          source_id: tr.source_id,
          target_kind: "account",
          target_id: tr.target_id,
          amount: String(tr.amount),
          description: cleanEntryDescription(tr.description) || tr.description || "Virman",
          date: dayOf(tr.created_at ?? m.created_at),
        });
      } else {
        const outgoing = tr.source_kind === "cash";
        const next: FinanceEntryValues = {
          ...base,
          mode: outgoing ? "out" : "in",
          direction: outgoing ? "out" : "in",
          account_id: outgoing ? tr.source_id : tr.target_id,
          customer_id:
            tr.source_kind === "customer"
              ? tr.source_id
              : tr.target_kind === "customer"
                ? tr.target_id
                : NO_PARTY,
          supplier_id:
            tr.source_kind === "supplier"
              ? tr.source_id
              : tr.target_kind === "supplier"
                ? tr.target_id
                : NO_PARTY,
          amount: String(tr.amount),
          description: cleanEntryDescription(tr.description),
          date: dayOf(tr.created_at ?? m.created_at),
        };
        setForm({ ...next, category: resolveCategory(next) });
      }
      setOpen(true);
      return;
    }
    const linkedPayment =
      m.ref_type === "payment"
        ? (custPayments.data ?? []).find((p) => p.id === m.ref_id)
        : undefined;
    const partyName = partyNameForMove(m);
    const foundCustomer = (customers.data ?? []).find((c) => c.full_name === partyName);
    // Dekont kaydı cari taşımaz: düzenleme dekont modunda ve başlığı korunarak açılır.
    // Gider fişlerinde de mevcut gider başlığı korunur; aksi halde düzeltme kaydı
    // sessizce `Diğer` başlığına düşer ve gider raporu yanlış gruplar.
    const dekont = isDekontCategory(m.category);
    const next: FinanceEntryValues = {
      ...base,
      mode: dekont ? "dekont" : m.direction === "in" ? "in" : "out",
      direction: m.direction === "in" ? "in" : "out",
      category: m.category ?? "",
      customer_id: dekont
        ? NO_PARTY
        : (linkedPayment?.customer_id ??
          (m.direction === "in" ? (foundCustomer?.id ?? NO_PARTY) : NO_PARTY)),
      supplier_id: dekont ? NO_PARTY : (m.supplier_id ?? NO_PARTY),
      amount: String(m.amount),
      description: linkedPayment
        ? paymentDescriptionLabel(linkedPayment.note ?? "")
        : isPaymentCategory(m.category)
          ? paymentDescriptionLabel(cleanEntryDescription(m.description))
          : cleanEntryDescription(m.description),
      due_date: m.due_date ?? "",
      document_no: m.document_no ?? "",
    };
    setForm({ ...next, category: resolveCategory(next) });
    setOpen(true);
  }

  async function revise(m: Movement, cancel: boolean, nextDesc?: string) {
    const supplier = cancel ? m.supplier_id : hasParty(form.supplier_id) ? form.supplier_id : null;
    const due = cancel ? m.due_date : form.due_date;
    const document = cancel ? m.document_no : form.document_no;
    return supabase.rpc("revise_cash_movement", {
      _id: m.id,
      _account: cancel ? m.account_id : form.account_id,
      _direction: cancel ? m.direction : form.direction,
      _amount: cancel ? Number(m.amount) : Number(form.amount),
      _category: cancel ? m.category : resolveCategory(form),
      _description: cancel ? (m.description ?? "") : (nextDesc ?? form.description),
      ...(supplier ? { _supplier: supplier } : {}),
      ...(due ? { _due: due } : {}),
      ...(document ? { _document: document } : {}),
      _cancel: cancel,
    });
  }

  /** Tarih düzeltmeleri yalnızca yetki kontrolü yapan veritabanı fonksiyonlarıyla yapılır. */
  async function setEntryDate(
    kind: "cash" | "payment" | "supplier_payment" | "transfer",
    id: string,
    date: string,
  ) {
    if (!id || !date) return;
    const res =
      kind === "cash"
        ? await supabase.rpc("set_cash_movement_date", { _id: id, _date: date })
        : kind === "transfer"
          ? await supabase.rpc("set_transfer_date", { _id: id, _date: date })
          : await supabase.rpc("set_payment_entry_date", { _kind: kind, _id: id, _date: date });
    if (res.error) toast.error("Kayıt yapıldı ama tarih değiştirilemedi: " + res.error.message);
  }

  /** Müşteri tahsilatı: payments kaydı kasa hareketini ve cari alacağını tetikler. */
  async function postCollection(customerId: string, saleId: string | null, amount: number) {
    const accountKind = accountMap.get(form.account_id)?.kind ?? "";
    const { data, error } = await supabase
      .from("payments")
      .insert({
        customer_id: customerId,
        sale_id: saleId,
        account_id: form.account_id || null,
        amount,
        method: accountKind === "cash" ? "cash" : "transfer",
        note:
          form.description.trim() ||
          paymentAutoDescription(COLLECTION_CATEGORY, customerMap.get(customerId) ?? ""),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    if (data) await setEntryDate("payment", data.id, form.date);
  }

  /** Tedarikçi ödemesi: supplier_payments kaydı bakiyeyi ve kasa çıkışını tetikler. */
  async function postSupplierPayment(supplierId: string, amount: number) {
    const { data, error } = await supabase
      .from("supplier_payments")
      .insert({
        supplier_id: supplierId,
        account_id: form.account_id,
        amount,
        note:
          form.description.trim() ||
          paymentAutoDescription(SUPPLIER_PAYMENT_CATEGORY, supplierMap.get(supplierId) ?? ""),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    if (data) await setEntryDate("supplier_payment", data.id, form.date);
  }

  /**
   * Müşteri iadesi: `post_finance_transfer(kasa → müşteri)` tek işlemde kasa
   * çıkışını ve cari alacak kaydını oluşturur; düzenleme / silme mevcut
   * virman kurallarıyla yapılır.
   */
  async function postCustomerRefund(customerId: string, amount: number) {
    const note = form.description.trim() || CUSTOMER_REFUND_CATEGORY;
    const posted = await supabase.rpc("post_finance_transfer", {
      _source_kind: "cash",
      _source_id: form.account_id,
      _target_kind: "customer",
      _target_id: customerId,
      _amount: amount,
      _description: note,
    });
    if (posted.error) throw new Error(posted.error.message);
    if (posted.data) await setEntryDate("transfer", posted.data, form.date);
  }

  /** Carisi olmayan kasa / banka hareketi. */
  async function postCashMovement(amount: number, category: string, description?: string) {
    const { data, error } = await supabase
      .from("cash_movements")
      .insert({
        account_id: form.account_id,
        direction: form.direction,
        amount,
        category,
        supplier_id: hasParty(form.supplier_id) ? form.supplier_id : null,
        due_date: form.due_date || null,
        document_no: form.document_no.trim() || null,
        description: (description ?? form.description).trim() || category,
        ...(form.date ? { created_at: new Date(form.date + "T12:00:00").toISOString() } : {}),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    if (data) await setEntryDate("cash", data.id, form.date);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(form.amount);
    if (form.mode === "virman") {
      if (
        !form.source_id ||
        !form.target_id ||
        (form.source_kind === form.target_kind && form.source_id === form.target_id) ||
        !validCashAmount(amount)
      ) {
        toast.error("Kimden, kime ve geçerli tutar girin.");
        return;
      }
    } else if (isNoteMode(form.mode)) {
      if (!editing && (!form.party_id || !validCashAmount(amount))) {
        toast.error("Cari ve geçerli tutar girin.");
        return;
      }
    } else if (isExpenseMode(form.mode)) {
      // Gider: carisiz ⇒ yalnızca kasa; carili ⇒ kasa / banka ya da cariye işleme.
      const problem = expenseEntryError(form, amount, accounts.data ?? []);
      if (problem) {
        toast.error(problem);
        return;
      }
    } else if (!validCashAmount(amount)) {
      toast.error("Tutar sıfırdan büyük olmalı.");
      return;
    } else if (!form.account_id) {
      toast.error("Kasa / banka hesabı seçin.");
      return;
    } else if (
      form.mode === "out" &&
      partyKind(form) === "customer" &&
      !hasParty(form.customer_id)
    ) {
      toast.error("Müşteri seçin veya cari türünü 'Yok' yapın.");
      return;
    } else if (
      form.mode === "out" &&
      partyKind(form) === "supplier" &&
      !hasParty(form.supplier_id)
    ) {
      toast.error("Tedarikçi seçin veya cari türünü 'Yok' yapın.");
      return;
    }
    setBusy(true);
    try {
      if (form.mode === "virman") await saveTransfer(amount);
      else if (isNoteMode(form.mode)) await saveNote(amount);
      else if (editing) await saveEdit(amount);
      else await saveNew(amount);
      setOpen(false);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "İşlem kaydedilemedi.");
    } finally {
      setBusy(false);
    }
  }

  /** Kasa ↔ banka transferi: tek yetkili kayıt yolu `post_finance_transfer`. */
  async function saveTransfer(amount: number) {
    const note = form.description.trim() || TRANSFER_CATEGORY;
    if (editing) {
      const transferId = editTransfer?.id ?? editing.ref_id;
      if (!transferId) throw new Error("Virman kaydı bulunamadı.");
      const cancelled = await supabase.rpc("revise_transfer", {
        _id: transferId,
        _amount: Number(editTransfer?.amount ?? editing.amount),
        _description: editTransfer?.description ?? TRANSFER_CATEGORY,
        _cancel: true,
      });
      if (cancelled.error) throw new Error(cancelled.error.message);
    }
    const posted = await supabase.rpc("post_finance_transfer", {
      _source_kind: "cash",
      _source_id: form.source_id,
      _target_kind: "cash",
      _target_id: form.target_id,
      _amount: amount,
      _description: note,
    });
    if (posted.error) throw new Error(posted.error.message);
    if (posted.data) await setEntryDate("transfer", posted.data, form.date);
    toast.success(editing ? "Virman güncellendi" : "Virman kaydedildi; hesaplar güncellendi");
  }

  /** Borç / alacak dekontu: cari bakiyesi `*_balance_adjustments` kaydıyla değişir. */
  async function saveNote(amount: number) {
    const isIncrease = form.mode === "debit_note";
    const table =
      form.party_kind === "customer"
        ? "customer_balance_adjustments"
        : "supplier_balance_adjustments";
    const column = form.party_kind === "customer" ? "customer_id" : "supplier_id";
    // `customer_balance_adjustments` üretilen veritabanı tiplerinde yok; tablo adı dinamik.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.from as any)(table).insert({
      [column]: form.party_id,
      direction: isIncrease ? "increase" : "decrease",
      amount,
      description: (isIncrease ? "Borç Dekontu: " : "Alacak Dekontu: ") + form.description.trim(),
    });
    if (error) throw new Error(error.message);
    toast.success(isIncrease ? "Borç dekontu işlendi" : "Alacak dekontu işlendi");
  }

  /**
   * Gider (Masraf) kaydı — tek gider, tek kayıt (bkz. `expensePostPlan`):
   * - Carisiz gider yalnızca `cash_movements` çıkışı yazar; başlık gider
   *   başlığıdır, böylece gider raporu tutarı bir kez sayar.
   * - Cari seçilen gider cari ekstresine tahakkuk olarak işlenir: tedarikçide
   *   `supplier_balance_adjustments` artırımı, müşteride hesapsız `payments`.
   *   Açıklama `Masraf (Başlık): açıklama` biçiminde saklanır (bkz. `parseExpenseNote`).
   * - Kasa / bankadan ödendiyse ayrıca mahsuplaşma yazılır (tedarikçide
   *   `supplier_payments`, müşteride `post_finance_transfer`). Bu kayıtların
   *   başlığı `Tedarikçi ödemesi` / `Virman` olduğu için gider sayılmaz;
   *   gider raporu yalnızca tahakkuk kaydını toplar, aksi halde tutar çift sayılırdı.
   */
  async function saveExpense(amount: number) {
    const kind = partyKind(form);
    const account = accountMap.get(form.account_id);
    const steps = expensePostPlan(form, {
      accountName: account?.name ?? "",
      customerName: kind === "customer" ? (customerMap.get(form.customer_id) ?? "") : "",
      supplierName: kind === "supplier" ? (supplierMap.get(form.supplier_id) ?? "") : "",
    });
    const warnings = await runExpensePost(steps, {
      amount,
      accountId: form.account_id,
      partyId: kind === "customer" ? form.customer_id : form.supplier_id,
      date: form.date,
      accountKind: account?.kind ?? null,
    });
    for (const warning of warnings) toast.error(warning);
    toast.success(expensePostMessage(steps, account?.kind));
  }

  /** Yeni hareket: cari varsa cari kaydı, yoksa doğrudan kasa hareketi oluşur. */
  async function saveNew(amount: number) {
    if (isExpenseMode(form.mode)) {
      await saveExpense(amount);
      return;
    }
    const category = resolveCategory(form);
    if (isDekontMode(form.mode)) {
      // Dekont cari bakiyesi oluşturmaz: yalnızca kasa / banka hareketi yazılır.
      await postCashMovement(amount, category);
      toast.success("Dekont kaydedildi; kasa / banka bakiyesi güncellendi");
      return;
    }
    const customer = hasParty(form.customer_id)
      ? (customers.data ?? []).find((c) => c.id === form.customer_id)
      : undefined;
    const supplier = hasParty(form.supplier_id)
      ? (suppliers.data ?? []).find((s) => s.id === form.supplier_id)
      : undefined;
    if (form.direction === "in" && customer) {
      await postCollection(customer.id, null, amount);
      toast.success(
        "Tahsilat kaydedildi; başlık " + COLLECTION_CATEGORY_LABEL + ", cari ve kasa güncellendi",
      );
      return;
    }
    if (form.direction === "out" && customer) {
      await postCustomerRefund(customer.id, amount);
      toast.success(
        "Müşteri iadesi kaydedildi; başlık " +
          CUSTOMER_REFUND_CATEGORY +
          ", cari alacağı ve kasa güncellendi",
      );
      return;
    }
    if (form.direction === "out" && supplier) {
      await postSupplierPayment(supplier.id, amount);
      toast.success("Tedarikçi ödemesi kaydedildi; başlık Tedarikçi ödemesi");
      return;
    }
    await postCashMovement(amount, category);
    toast.success("Hareket kaydedildi");
  }

  /** Düzenleme: bağlı kayıtta hesap / yön / cari değişimi iptal + yeniden kayıt ile yapılır. */
  async function saveEdit(amount: number) {
    const m = editing!;
    // Savunma katmanı: kilitli satır düzenleme akışına hiç girmemeli.
    if (isPayrollCashRef(m.ref_type)) throw new Error(PAYROLL_CASH_LOCK_NOTE);
    const category = resolveCategory(form);
    // Cari hareketinde açıklama boş bırakılırsa standart metin yazılır.
    const note = form.description.trim() || autoNoteFor(category) || category;
    const refType = m.ref_type ?? "";

    const linkedId = m.ref_id ?? "";
    if (refType && !refType.startsWith("virman") && !linkedId) {
      throw new Error("Bağlı finans kaydı bulunamadı.");
    }
    // Müşteri iadesi yalnızca yeni kayıtta cari defterine işlenir. Mevcut kasa
    // çıkışına müşteri bağlanırsa yalnızca başlığı değişir, cari bakiyesi
    // güncellenmez; bu yüzden düzenleme sırasında engellenir.
    if (!refType && form.direction === "out" && hasParty(form.customer_id)) {
      throw new Error(
        "Mevcut kasa hareketine müşteri bağlanamaz; kaydı silip 'Müşteri (iade)' ile yeniden oluşturun.",
      );
    }

    if (refType.startsWith("virman")) {
      if (editTransfer) {
        const cancelled = await supabase.rpc("revise_transfer", {
          _id: editTransfer.id,
          _amount: Number(editTransfer.amount),
          _description: editTransfer.description,
          _cancel: true,
        });
        if (cancelled.error) throw new Error(cancelled.error.message);
      } else {
        const cancelled = await revise(m, true);
        if (cancelled.error) throw new Error(cancelled.error.message);
      }
      await saveNew(amount);
      return;
    }

    const linkedPayment =
      refType === "payment" ? (custPayments.data ?? []).find((p) => p.id === m.ref_id) : undefined;
    const customer = hasParty(form.customer_id)
      ? (customers.data ?? []).find((c) => c.id === form.customer_id)
      : undefined;
    const nextSupplier = form.supplier_id || NO_PARTY;
    const supplierChanged = nextSupplier !== (m.supplier_id ?? NO_PARTY);
    const partyChanged =
      refType === "payment"
        ? Boolean(customer && linkedPayment && linkedPayment.customer_id !== customer.id)
        : refType === "supplier_payment"
          ? supplierChanged
          : false;
    const needsRepost =
      Boolean(refType) &&
      (form.account_id !== m.account_id || form.direction !== m.direction || partyChanged);

    if (needsRepost) {
      if (refType === "payment") {
        const cancelled = await supabase.rpc("cancel_payment", {
          _kind: "customer",
          _id: linkedId,
        });
        if (cancelled.error) throw new Error(cancelled.error.message);
        if (!customer) throw new Error("Müşteri seçin.");
        await postCollection(customer.id, linkedPayment?.sale_id ?? null, amount);
      } else {
        const cancelled = await supabase.rpc("cancel_payment", {
          _kind: "supplier",
          _id: linkedId,
        });
        if (cancelled.error) throw new Error(cancelled.error.message);
        const supplierId = hasParty(form.supplier_id) ? form.supplier_id : m.supplier_id;
        if (!supplierId) throw new Error("Tedarikçi seçin.");
        await postSupplierPayment(supplierId, amount);
      }
      toast.success("Hareket güncellendi; eski kayıt iptal edilip yenisi işlendi");
      return;
    }

    const revised = await revise(m, false, note);
    if (revised.error) throw new Error(revised.error.message);
    if (refType === "payment") await setEntryDate("payment", m.ref_id ?? "", form.date);
    else if (refType === "supplier_payment")
      await setEntryDate("supplier_payment", m.ref_id ?? "", form.date);
    else await setEntryDate("cash", m.id, form.date);
    toast.success("Hareket güncellendi");
  }

  async function remove() {
    if (!deleting) return;
    if (isPayrollCashRef(deleting.ref_type)) {
      // Kasa satırı tek başına silinemez; kişi bakiyesi ve avans da düzelmeli.
      toast.error(PAYROLL_CASH_LOCK_NOTE);
      setDeleting(null);
      return;
    }
    setBusy(true);
    try {
      const { error } = await revise(deleting, true);
      if (error) throw error;
      toast.success("Hareket silindi");
      setDeleting(null);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Hareket silinemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function addAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase
      .from("cash_accounts")
      .insert({ name: accountForm.name.trim(), kind: accountForm.kind });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setAccountForm({ name: "", kind: accountForm.kind });
    toast.success("Hesap eklendi");
    await qc.invalidateQueries({ queryKey: ["cash_accounts"] });
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    const name = categoryName.trim();
    if (!name) return;
    setBusy(true);
    const { error } = await supabase.from("expense_categories").insert({ name });
    setBusy(false);
    if (error) {
      toast.error(error.code === "23505" ? "Bu gider başlığı zaten var." : error.message);
      return;
    }
    setCategoryName("");
    toast.success("Gider başlığı eklendi");
    await qc.invalidateQueries({ queryKey: ["expense-categories"] });
  }

  /** SQL dosyası henüz çalıştırılmadıysa anlaşılır bir uyarı döner. */
  function manageError(error: { message?: string } | null, fallback: string) {
    const message = error?.message ?? "";
    if (/could not find the function|does not exist|schema cache/i.test(message)) {
      return (
        "Bu işlem için veritabanı güncellemesi gerekli: sql/finance-expense-admin.sql " +
        "dosyasını Supabase SQL Editor'de bir kez çalıştırın."
      );
    }
    return message || fallback;
  }

  /** Kaç hareket bu gider başlığını kullanıyor? */
  const categoryUsage = (name: string) =>
    (moves.data ?? []).filter((m) => (m.category ?? "") === name).length;
  /** Kaç hareket bu hesapta kayıtlı? */
  const accountUsage = (id: string) => (moves.data ?? []).filter((m) => m.account_id === id).length;

  /** Hesap adı / türü düzenlenir; bakiye ve geçmiş hareketler değişmez. */
  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!accountDialog) return;
    const name = accountDialog.name.trim();
    if (!name) {
      toast.error("Hesap adı girin.");
      return;
    }
    setManageBusy(true);
    const { error } = await supabase
      .from("cash_accounts")
      .update({ name, kind: accountDialog.kind })
      .eq("id", accountDialog.account.id);
    setManageBusy(false);
    if (error) {
      toast.error(error.code === "23505" ? "Bu hesap adı zaten var." : error.message);
      return;
    }
    setAccountDialog(null);
    toast.success("Hesap güncellendi");
    await qc.invalidateQueries({ queryKey: ["cash_accounts"] });
  }

  /** Hareketi olmayan hesap silinir; silinemezse pasife alma önerilir. */
  async function removeAccount() {
    if (!deletingAccount) return;
    setManageBusy(true);
    try {
      // `delete_cash_account` üretilen tiplerde yok; yetki denetimini fonksiyon yapar.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.rpc as any)("delete_cash_account", {
        _id: deletingAccount.id,
      });
      if (error) throw new Error(error.message);
      toast.success("Hesap silindi");
      setDeletingAccount(null);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(
        manageError(err instanceof Error ? { message: err.message } : null, "Hesap silinemedi."),
      );
    } finally {
      setManageBusy(false);
    }
  }

  /** Hesabı pasife alır / yeniden açar; geçmiş hareketler korunur. */
  async function setAccountActive(account: Tables<"cash_accounts">, active: boolean) {
    setManageBusy(true);
    const { error } = await supabase.from("cash_accounts").update({ active }).eq("id", account.id);
    setManageBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setDeletingAccount(null);
    toast.success(active ? "Hesap yeniden açıldı" : "Hesap pasife alındı");
    await qc.invalidateQueries({ queryKey: ["cash_accounts"] });
  }

  /** Gider başlığı yeniden adlandırılır; mevcut hareketler de yeni başlığa taşınır. */
  async function renameCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!categoryDialog) return;
    const old = categoryDialog.name;
    const next = categoryDialog.next.trim();
    if (!next || next === old) {
      setCategoryDialog(null);
      return;
    }
    setManageBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.rpc as any)("rename_expense_category", {
      _old: old,
      _new: next,
    });
    setManageBusy(false);
    if (error) {
      toast.error(manageError(error, "Gider başlığı güncellenemedi."));
      return;
    }
    setCategoryDialog(null);
    toast.success("Gider başlığı güncellendi; hareketler yeni başlığa taşındı");
    await qc.invalidateQueries();
  }

  /** Gider başlığı silinir; kullanımdaki hareketler `Diğer` başlığına taşınır. */
  async function removeCategory() {
    if (!deletingCategory) return;
    setManageBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.rpc as any)("delete_expense_category", {
      _name: deletingCategory,
    });
    setManageBusy(false);
    if (error) {
      toast.error(manageError(error, "Gider başlığı silinemedi."));
      return;
    }
    toast.success("Gider başlığı silindi");
    setDeletingCategory(null);
    await qc.invalidateQueries();
  }
  /** Gider özeti ve yönetim sekmelerinde hareket listesi gizlenir. */
  const showLedger = ledgerSections.includes(section);
  return (
    <section className="space-y-5">
      <Tabs
        value={section}
        onValueChange={(v) => {
          setSection(v);
          setAccountFilter("all");
          setPage(0);
        }}
      >
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1">
          {sections
            .filter((s) => s.key !== "manage" || canWrite)
            .map((s) => (
              <TabsTrigger key={s.key} value={s.key} className="gap-2 py-2">
                <s.icon className="h-4 w-4" />
                {s.label}
              </TabsTrigger>
            ))}
        </TabsList>
      </Tabs>
      {section === "expenses" && <ExpenseReport />}
      {error && (
        <p role="alert" className="text-destructive">
          Finans bilgileri yüklenemedi.
        </p>
      )}
      {(section === "bank" || section === "cash" || section === "instruments") &&
        (selectedAccounts.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {selectedAccounts.map((a) => (
              <Link
                key={a.id}
                to="/kasa-ekstre/$id"
                params={{ id: a.id }}
                className="group rounded-lg border bg-card px-3 py-2.5 transition hover:border-primary/60 hover:bg-muted/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs text-muted-foreground">
                      {CASH_ACCOUNT_LABELS[a.kind]}
                      {a.active ? "" : " · Pasif"}
                    </div>
                    <div className="truncate font-medium">{a.name}</div>
                  </div>
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                </div>
                <div className="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums tracking-tight">
                  {formatTL(a.balance)}
                </div>
                <div className="text-xs text-muted-foreground">Ekstre ve hareketler</div>
              </Link>
            ))}
          </div>
        ) : (
          !accounts.isPending && (
            <p className="text-sm text-muted-foreground">Bu başlıkta hesap yok.</p>
          )
        ))}
      {showLedger && (
        <>
          <MoneyTotals
            values={[
              [
                section === "bank" ? "Gelen Havale Toplamı" : "Giriş / Tahsilat Toplamı",
                formatTL(secIn),
              ],
              [
                section === "bank" ? "Giden Havale Toplamı" : "Çıkış / Ödeme Toplamı",
                formatTL(secOut),
              ],
              ["Net Fark (Gelen − Giden)", formatTL(secIn - secOut)],
              ["Listelenen Hareket Sayısı", String(rows.length)],
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-semibold">
              {sections.find((s) => s.key === section)?.label} hareketleri
            </h2>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={exportCsv} disabled={!rows.length && !showCarry}>
                <Download className="h-4 w-4" />
                CSV İndir
              </Button>
              <Button variant="outline" onClick={printStatement}>
                <Printer className="h-4 w-4" />
                Ekstre Yazdır
              </Button>
              <Select
                value={accountFilter}
                onValueChange={(v) => {
                  setAccountFilter(v);
                  setPage(0);
                }}
              >
                <SelectTrigger className="w-48" aria-label="Hesap filtresi">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tüm hesaplar</SelectItem>
                  {selectedAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {canWrite && (
                <Button onClick={startNew} disabled={accounts.isPending || error}>
                  <Plus />
                  Hareket ekle
                </Button>
              )}
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder="Akıllı arama: cari, açıklama, başlık, belge no veya tutar…"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setPage(0);
                }}
              />
            </div>
            <Input
              type="date"
              aria-label="Başlangıç tarihi"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(0);
              }}
            />
            <div className="flex gap-1">
              <Input
                type="date"
                aria-label="Bitiş tarihi"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(0);
                }}
              />
              {(searchText || dateFrom || dateTo || onlyPartyMoves) && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setSearchText("");
                    setDateFrom("");
                    setDateTo("");
                    setOnlyPartyMoves(false);
                    setPage(0);
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={hasDate || onlyPartyMoves}
              disabled={hasDate}
              onChange={(e) => {
                setOnlyPartyMoves(e.target.checked);
                setPage(0);
              }}
            />
            <span>
              Sadece carisi (müşteri / tedarikçi) olan işlemleri göster{" "}
              {hasDate ? "(tarih seçiliyken otomatik aktif)" : ""}
            </span>
          </label>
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
                        LEDGER_SORT_LABELS[sortOrder] +
                        " (değiştirmek için tıklayın)"
                      }
                      title={"Tarih: " + LEDGER_SORT_LABELS[sortOrder] + " · sırayı değiştir"}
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
                <TableHead>Hesap</TableHead>
                <TableHead>Tür / Başlık</TableHead>
                <TableHead>Cari (Müşteri / Tedarikçi)</TableHead>
                <TableHead>Açıklama / Vade</TableHead>
                <TableHead className="text-right">Giren (₺)</TableHead>
                <TableHead className="text-right">Çıkan (₺)</TableHead>
                <TableHead className="text-right">Bakiye (₺)</TableHead>
                {canWrite && <TableHead className="text-right">İşlemler</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {showCarryHere && sortOrder === "asc" && carryRow}
              {visible.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(m.created_at)}
                  </TableCell>
                  <TableCell>
                    <Link
                      to="/kasa-ekstre/$id"
                      params={{ id: m.account_id }}
                      className="underline-offset-2 hover:underline"
                    >
                      {accountMap.get(m.account_id)?.name}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div>{transferLabelFor(m) || moveKindLabel(m)}</div>
                    <div className="text-xs text-muted-foreground">
                      {transferLabelFor(m)
                        ? moveKindLabel(m) + " · " + (m.category ?? "")
                        : m.category}
                    </div>
                  </TableCell>
                  <TableCell>{partyNameForMove(m)}</TableCell>
                  <TableCell className="max-w-60 whitespace-normal break-words">
                    {transferLabelFor(m) ? (
                      <>
                        <div className="font-medium">{transferLabelFor(m)}</div>
                        <div className="text-xs text-muted-foreground">
                          Karşı hesap: {transferCounterpartName(m) || "—"}
                        </div>
                      </>
                    ) : null}
                    {cleanMoveDesc(m.description) ? (
                      <div>{cleanMoveDesc(m.description)}</div>
                    ) : transferLabelFor(m) ? null : (
                      <div>—</div>
                    )}
                    {m.document_no && (
                      <div className="text-xs text-muted-foreground">{m.document_no}</div>
                    )}
                    {m.due_date && (
                      <div className="text-xs text-muted-foreground">
                        Vade: {formatDate(m.due_date)}
                      </div>
                    )}
                  </TableCell>
                  <TableCell
                    className={
                      "whitespace-nowrap text-right tabular-nums " +
                      (m.direction === "in" ? "font-medium text-success" : "text-muted-foreground")
                    }
                  >
                    {m.direction === "in" ? formatTL(m.amount) : "—"}
                  </TableCell>
                  <TableCell
                    className={
                      "whitespace-nowrap text-right tabular-nums " +
                      (m.direction === "out"
                        ? "font-medium text-destructive"
                        : "text-muted-foreground")
                    }
                  >
                    {m.direction === "out" ? formatTL(m.amount) : "—"}
                  </TableCell>
                  <TableCell className={balanceTone(runById.get(m.id) ?? carry)}>
                    {formatTL(runById.get(m.id) ?? carry)}
                  </TableCell>
                  {canWrite && (
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Hareketi düzenle"
                          title={
                            isPayrollCashRef(m.ref_type)
                              ? PAYROLL_CASH_LOCK_NOTE
                              : "Hareketi düzenle"
                          }
                          disabled={isPayrollCashRef(m.ref_type)}
                          onClick={() => startEdit(m)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Hareketi sil"
                          title={
                            isPayrollCashRef(m.ref_type) ? PAYROLL_CASH_LOCK_NOTE : "Hareketi sil"
                          }
                          disabled={isPayrollCashRef(m.ref_type)}
                          onClick={() => setDeleting(m)}
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {showCarryHere && sortOrder === "desc" && carryRow}
              {!visible.length && (
                <TableRow>
                  <TableCell
                    colSpan={canWrite ? 9 : 8}
                    className="py-8 text-center text-muted-foreground"
                  >
                    {moves.isPending || accounts.isPending
                      ? "Yükleniyor…"
                      : "Bu başlıkta hareket yok."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={5} className="text-sm">
                  Dönem Toplamı ({rows.length} hareket)
                </TableCell>
                <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-success">
                  {formatTL(secIn)}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-destructive">
                  {formatTL(secOut)}
                </TableCell>
                <TableCell className={balanceTone(closeBalance)}>
                  {formatTL(closeBalance)}
                </TableCell>
                {canWrite && <TableCell />}
              </TableRow>
            </TableFooter>
          </Table>
          <p className="text-xs text-muted-foreground">
            Satırlar varsayılan olarak eskiden yeniye (kronolojik) sıralanır; Tarih başlığındaki
            düğmeyle yeniden eskiye çevrilebilir. Giren / Çıkan kolonları hareketin yönünü, Bakiye
            kolonu ise her hareketin ardından oluşan yürüyen toplamı gösterir; bu nedenle en son
            tarihli satırın bakiyesi alttaki Dönem Sonu Bakiye ile aynıdır. Devreden bakiye, seçili
            başlangıç tarihinden önceki net toplamdır; dönem toplamı satırı yalnızca listelenen
            hareketleri kapsar. CSV ve yazdırma çıktıları her zaman eskiden yeniye sıralanır.
          </p>
          {rows.length > 50 && (
            <div className="flex items-center justify-end gap-3">
              <Button variant="outline" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                Önceki
              </Button>
              <span className="text-sm">
                {page + 1} / {pageCount}
              </span>
              <Button
                variant="outline"
                disabled={(page + 1) * 50 >= rows.length}
                onClick={() => setPage((p) => p + 1)}
              >
                Sonraki
              </Button>
            </div>
          )}
        </>
      )}
      {canWrite && section === "manage" && (
        <div className="space-y-4">
          <div className="max-w-xl">
            <h2 className="font-display text-xl font-semibold">Hesap &amp; başlık yönetimi</h2>
            <p className="text-sm text-muted-foreground">
              Hesap adı ve türü ile gider başlıkları burada yönetilir; bakiye ve hareket geçmişi
              değişmez.
            </p>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4">
              <form onSubmit={addAccount} className="space-y-3">
                <h2 className="font-semibold">Yeni hesap</h2>
                <Input
                  aria-label="Hesap adı"
                  required
                  maxLength={120}
                  placeholder="Hesap adı"
                  value={accountForm.name}
                  onChange={(e) => setAccountForm({ ...accountForm, name: e.target.value })}
                />
                <Select
                  value={accountForm.kind}
                  onValueChange={(kind) => setAccountForm({ ...accountForm, kind })}
                >
                  <SelectTrigger aria-label="Hesap türü">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(CASH_ACCOUNT_LABELS).map(([key, name]) => (
                      <SelectItem key={key} value={key}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type="submit" variant="outline" disabled={busy}>
                  <Plus />
                  Hesap ekle
                </Button>
              </form>
              <div className="space-y-2">
                <h2 className="font-semibold">Hesap yönetimi</h2>
                <p className="text-sm text-muted-foreground">
                  Ad ve tür düzenlenebilir; bakiye ve geçmiş hareketler değişmez.
                </p>
                <ul className="divide-y rounded-lg border">
                  {(accounts.data ?? []).map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {a.name}
                          {a.active ? "" : " · Pasif"}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {CASH_ACCOUNT_LABELS[a.kind]} · {formatTL(a.balance)} ·{" "}
                          {accountUsage(a.id)} hareket
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={a.name + " hesabını düzenle"}
                          title="Hesabı düzenle"
                          onClick={() =>
                            setAccountDialog({ account: a, name: a.name, kind: a.kind })
                          }
                        >
                          <Pencil />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={a.name + " hesabını sil"}
                          title="Hesabı sil / pasife al"
                          onClick={() => setDeletingAccount(a)}
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      </div>
                    </li>
                  ))}
                  {!accounts.data?.length && (
                    <li className="px-3 py-2 text-sm text-muted-foreground">Hesap yok.</li>
                  )}
                </ul>
              </div>
            </div>
            <div className="space-y-4">
              <form onSubmit={addCategory} className="space-y-3">
                <h2 className="font-semibold">Gider başlıkları</h2>
                <p className="text-sm text-muted-foreground">
                  Kendi eklediğiniz başlıklar düzenlenebilir ve silinebilir; varsayılan başlıklar
                  yalnızca listelenir.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {catNames.map((name) => {
                    const custom = (categories.data ?? []).some((c) => c.name === name);
                    return (
                      <span
                        key={name}
                        className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5 text-xs"
                      >
                        {name}
                        {custom ? (
                          <>
                            <button
                              type="button"
                              aria-label={name + " başlığını düzenle"}
                              title="Başlığı düzenle"
                              className="text-muted-foreground hover:text-foreground"
                              onClick={() => setCategoryDialog({ name, next: name })}
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              aria-label={name + " başlığını sil"}
                              title="Başlığı sil"
                              className="text-destructive"
                              onClick={() => setDeletingCategory(name)}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        ) : (
                          <span className="text-muted-foreground" title="Varsayılan başlık">
                            ·
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
                <Input
                  aria-label="Yeni gider başlığı"
                  required
                  maxLength={80}
                  placeholder="Yeni gider başlığı"
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                />
                <Button type="submit" variant="outline" disabled={busy}>
                  <Plus />
                  Başlık ekle
                </Button>
              </form>
            </div>
          </div>
        </div>
      )}
      <FinanceEntryDialog
        open={open}
        onOpenChange={setOpen}
        title={editTitle}
        value={form}
        onChange={setForm}
        accounts={accounts.data ?? []}
        customers={(customers.data ?? []).map((c) => ({
          id: c.id,
          name: c.full_name,
          active: c.active,
        }))}
        suppliers={(suppliers.data ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          active: s.active,
        }))}
        categories={catNames}
        modes={dialogModes}
        busy={busy}
        onSubmit={save}
        submitLabel={editing ? "Güncelle" : "Kaydet"}
      />
      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(value) => {
          if (!busy) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hareket silinsin mi?</DialogTitle>
            <DialogDescription>
              {deleting ? formatTL(deleting.amount) : ""} tutarındaki hareket kaldırılacak ve bakiye
              etkisi geri alınacak.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setDeleting(null)}>
              Vazgeç
            </Button>
            <Button variant="destructive" disabled={busy} onClick={remove}>
              <Trash2 />
              {busy ? "Siliniyor…" : "Sil"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(accountDialog)}
        onOpenChange={(value) => {
          if (!value && !manageBusy) setAccountDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hesabı düzenle</DialogTitle>
            <DialogDescription>
              Ad ve tür tüm ekranlarda güncellenir; bakiye ve geçmiş hareketler değişmez.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveAccount} className="space-y-3">
            <Input
              aria-label="Hesap adı"
              required
              maxLength={120}
              placeholder="Hesap adı"
              value={accountDialog?.name ?? ""}
              onChange={(e) =>
                setAccountDialog((current) =>
                  current ? { ...current, name: e.target.value } : current,
                )
              }
            />
            <Select
              value={accountDialog?.kind ?? "cash"}
              onValueChange={(kind) =>
                setAccountDialog((current) => (current ? { ...current, kind } : current))
              }
            >
              <SelectTrigger aria-label="Hesap türü">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(CASH_ACCOUNT_LABELS).map(([key, name]) => (
                  <SelectItem key={key} value={key}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={manageBusy}
                onClick={() => setAccountDialog(null)}
              >
                Vazgeç
              </Button>
              <Button type="submit" disabled={manageBusy}>
                {manageBusy ? "Kaydediliyor…" : "Kaydet"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(deletingAccount)}
        onOpenChange={(value) => {
          if (!value && !manageBusy) setDeletingAccount(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hesap silinsin mi?</DialogTitle>
            <DialogDescription>
              {deletingAccount
                ? deletingAccount.name +
                  " hesabında " +
                  accountUsage(deletingAccount.id) +
                  " hareket kayıtlı. Hareketi olan hesap silinemez; pasife alarak yeni kayıtlarda " +
                  "gizleyebilirsiniz."
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={manageBusy}
              onClick={() => setDeletingAccount(null)}
            >
              Vazgeç
            </Button>
            {deletingAccount && accountUsage(deletingAccount.id) > 0 && (
              <Button
                variant="outline"
                disabled={manageBusy}
                onClick={() => setAccountActive(deletingAccount, !deletingAccount.active)}
              >
                {deletingAccount.active ? "Pasife al" : "Yeniden aç"}
              </Button>
            )}
            <Button
              variant="destructive"
              disabled={manageBusy || !deletingAccount || accountUsage(deletingAccount.id) > 0}
              onClick={removeAccount}
            >
              <Trash2 />
              {manageBusy ? "Siliniyor…" : "Sil"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(categoryDialog)}
        onOpenChange={(value) => {
          if (!value && !manageBusy) setCategoryDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gider başlığını düzenle</DialogTitle>
            <DialogDescription>
              {categoryDialog
                ? categoryDialog.name +
                  " başlığı " +
                  categoryUsage(categoryDialog.name) +
                  " harekette kullanılıyor; kaydettiğinizde bu hareketler de yeni başlığa taşınır."
                : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={renameCategory} className="space-y-3">
            <Input
              aria-label="Gider başlığı"
              required
              maxLength={80}
              placeholder="Gider başlığı"
              value={categoryDialog?.next ?? ""}
              onChange={(e) =>
                setCategoryDialog((current) =>
                  current ? { ...current, next: e.target.value } : current,
                )
              }
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={manageBusy}
                onClick={() => setCategoryDialog(null)}
              >
                Vazgeç
              </Button>
              <Button type="submit" disabled={manageBusy}>
                {manageBusy ? "Kaydediliyor…" : "Kaydet"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(deletingCategory)}
        onOpenChange={(value) => {
          if (!value && !manageBusy) setDeletingCategory(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gider başlığı silinsin mi?</DialogTitle>
            <DialogDescription>
              {deletingCategory
                ? deletingCategory +
                  " başlığı listeden kaldırılacak. " +
                  categoryUsage(deletingCategory) +
                  " hareket bu başlığı kullanıyor; bu hareketler silinmez, başlıkları 'Diğer' olur."
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={manageBusy}
              onClick={() => setDeletingCategory(null)}
            >
              Vazgeç
            </Button>
            <Button variant="destructive" disabled={manageBusy} onClick={removeCategory}>
              <Trash2 />
              {manageBusy ? "Siliniyor…" : "Sil"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
