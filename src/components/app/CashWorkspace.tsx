import { StandardFinanceButton, type FinanceEditItem } from "@/components/app/StandardFinanceModal";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Wallet, FileText, Layers, Plus, Trash2, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import { CASH_ACCOUNT_LABELS, expenseCategoryNames } from "@/lib/cash-workspace";
import { formatTL, formatDate, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Movement = Tables<"cash_movements">;

export function CashWorkspace() {
  const qc = useQueryClient();
  const canWrite = useAuth().hasRole("accounting");
  const [selectedTab, setSelectedTab] = useState<string>("");
  const [accountForm, setAccountForm] = useState({ name: "", kind: "cash" });
  const [categoryName, setCategoryName] = useState("");
  const [deleting, setDeleting] = useState<Movement | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);

  const accounts = useQuery({ queryKey: ["cash_accounts"], queryFn: async () => {
    const { data, error } = await supabase.from("cash_accounts").select("*").order("name");
    if (error) throw error; return data ?? [];
  } });
  const transfers = useQuery({ queryKey: ["finance_transfers", "workspace"], queryFn: async () => (await supabase.from("finance_transfers").select("id,source_kind,source_id,target_kind,target_id,amount,description,created_at").is("cancelled_at", null).order("created_at", { ascending: false }).limit(1000)).data ?? [] });
  const customers = useQuery({ queryKey: ["finance-customers"], queryFn: async () => (await supabase.from("customers").select("id,full_name,balance,active").order("full_name")).data ?? [] });
  const suppliers = useQuery({ queryKey: ["finance-suppliers"], queryFn: async () => {
    const { data, error } = await supabase.from("suppliers").select("id,name,active").order("name");
    if (error) throw error; return data ?? [];
  } });
  const categories = useQuery({ queryKey: ["expense-categories"], queryFn: async () => {
    const { data, error } = await supabase.from("expense_categories").select("name").order("name");
    if (error) throw error; return data ?? [];
  } });
  const custPayments = useQuery({ queryKey: ["payments", "workspace"], queryFn: async () => (await supabase.from("payments").select("id,customer_id,amount,note,created_at").is("cancelled_at", null).order("created_at", { ascending: false }).limit(1000)).data ?? [] });
  const moves = useQuery({ queryKey: ["cash_movements", "workspace"], queryFn: async () => {
    const result: Movement[] = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("cash_movements").select("*").is("cancelled_at", null).order("created_at", { ascending: false }).order("id").range(offset, offset + 999);
      if (error) throw error; result.push(...(data ?? [])); if (!data || data.length < 1000) break;
    }
    return result;
  } });

  const allMoves = moves.data ?? [];
  const visibleAccounts = (accounts.data ?? []).filter(a => a.active || Number(a.balance) !== 0 || allMoves.some(m => m.account_id === a.id));

  useEffect(() => {
    if (!visibleAccounts.length) return;
    if (!selectedTab || (selectedTab !== "all" && !visibleAccounts.some(a => a.id === selectedTab))) {
      setSelectedTab(visibleAccounts[0].id);
    }
  }, [visibleAccounts.map(a => a.id).join(","), selectedTab]);

  const accountMap = new Map((accounts.data ?? []).map(a => [a.id, a]));
  const supplierMap = new Map((suppliers.data ?? []).map(s => [s.id, s.name]));
  const customerMap = new Map((customers.data ?? []).map(c => [c.id, c.full_name]));

  const partyNameForMove = (m: Movement) => {
    if (m.supplier_id) return supplierMap.get(m.supplier_id) || "—";
    const desc = String(m.description || "");
    const mTime = new Date(m.created_at || 0).getTime();
    const tr = (transfers.data ?? []).find((t: any) => desc.indexOf(t.id) !== -1 || (m.ref_id && t.id === m.ref_id) || (Number(t.amount) === Number(m.amount) && Math.floor(Math.abs(new Date(t.created_at || 0).getTime() - mTime) / 86400000) === 0 && (t.source_kind === "customer" || t.target_kind === "customer")));
    if (tr) {
      if (tr.source_kind === "customer") return customerMap.get(tr.source_id) || "—";
      if (tr.target_kind === "customer") return customerMap.get(tr.target_id) || "—";
      if (tr.source_kind === "supplier") return supplierMap.get(tr.source_id) || "—";
      if (tr.target_kind === "supplier") return supplierMap.get(tr.target_id) || "—";
    }
    if (m.direction === "in") {
      const py = (custPayments.data ?? []).find((p: any) => (m.ref_id && p.id === m.ref_id) || (Number(p.amount) === Number(m.amount) && Math.floor(Math.abs(new Date(p.created_at || 0).getTime() - mTime) / 86400000) === 0));
      if (py && py.customer_id) return customerMap.get(py.customer_id) || "—";
    }
    return "—";
  };

  const cleanMoveDesc = (raw: string | null) => {
    const txt = String(raw || "");
    if (txt.startsWith("Virman ") || txt.startsWith("Virman düzeltmesi")) {
      let sep = txt.indexOf(" — ");
      if (sep === -1) sep = txt.indexOf(" - ");
      if (sep !== -1) {
        const body = txt.slice(sep + 3);
        if (body.startsWith("Giden Havale") || body.startsWith("Gelen Havale") || body.startsWith("Nakit") || body.startsWith("Borç Dekontu") || body.startsWith("Alacak Dekontu")) return body;
        if (txt.startsWith("Virman ") && sep > 20) return "Virman" + txt.slice(sep);
      }
    }
    return txt;
  };

  const buildEditItem = (m: Movement): FinanceEditItem => {
    const uuidMatch = (m.description ?? "").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    const trId = m.ref_id || (uuidMatch ? uuidMatch[0] : null);
    const tr = trId ? (transfers.data ?? []).find(x => x.id === trId) : null;
    if (tr) {
      return { table: "finance_transfers", id: tr.id, mode: "virman", amount: Number(tr.amount), description: tr.description || "", date: tr.created_at || m.created_at, source_kind: tr.source_kind, source_id: tr.source_id, target_kind: tr.target_kind, target_id: tr.target_id };
    }
    return {
      table: "cash_movements",
      id: m.id,
      mode: m.direction === "in" ? "in" : "out",
      amount: Number(m.amount),
      description: cleanMoveDesc(m.description),
      date: m.created_at,
      account_id: m.account_id,
      direction: m.direction,
      category: m.category,
      supplier_id: m.supplier_id,
      due_date: m.due_date,
      document_no: m.document_no,
      party_kind: m.supplier_id ? "supplier" : "customer",
      party_id: m.supplier_id || "",
    };
  };

  const activeAccount = selectedTab !== "all" ? accountMap.get(selectedTab) : null;
  const rows = allMoves.filter(m => selectedTab === "all" || m.account_id === selectedTab).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const secIn = Math.round(rows.filter(m => m.direction === "in").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const secOut = Math.round(rows.filter(m => m.direction === "out").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const expectedBalance = Math.round((secIn - secOut) * 100) / 100;
  const balanceDiff = activeAccount ? Math.round((Number(activeAccount.balance) - expectedBalance) * 100) / 100 : 0;
  const visible = rows.slice(page * 50, (page + 1) * 50);
  const catNames = expenseCategoryNames((categories.data ?? []).map(c => c.name));
  const error = accounts.isError || moves.isError || suppliers.isError;

  async function syncAccountBalance() {
    if (!activeAccount) return;
    setBusy(true);
    try {
      const { error } = await supabase.from("cash_accounts").update({ balance: expectedBalance }).eq("id", activeAccount.id);
      if (error) throw error;
      toast.success("Hesap bakiyesi hareket toplamıyla (" + formatTL(expectedBalance) + ") eşitlendi.");
      await qc.invalidateQueries();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bakiye güncellenemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("revise_cash_movement", { _id: deleting.id, _account: deleting.account_id, _direction: deleting.direction, _amount: Number(deleting.amount), _category: deleting.category, _description: deleting.description ?? "", _cancel: true });
      if (error) throw error;
      toast.success("Hareket silindi; bakiyeler güncellendi");
      setDeleting(null);
      await qc.invalidateQueries();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Hareket silinemedi.");
    } finally {
      setBusy(false);
    }
  }

  async function addAccount(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const { error } = await supabase.from("cash_accounts").insert({ name: accountForm.name.trim(), kind: accountForm.kind });
    setBusy(false); if (error) { toast.error(error.message); return; }
    setAccountForm({ name: "", kind: accountForm.kind }); toast.success("Hesap eklendi"); await qc.invalidateQueries({ queryKey: ["cash_accounts"] });
  }

  async function addCategory(e: React.FormEvent) {
