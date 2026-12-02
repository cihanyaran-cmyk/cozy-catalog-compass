import { TransferEditButton } from "@/components/app/TransferEditButton";
import { AccountSearch } from "@/components/app/AccountSearch";
import { MoneyTotals } from "@/components/app/MoneyTotals";
import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, Wallet, FileText, ArrowDownLeft, ArrowUpRight, Plus, Pencil, Trash2, Layers, AlertTriangle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth";
import { CASH_ACCOUNT_LABELS, expenseCategoryNames, movementMatches, validCashAmount } from "@/lib/cash-workspace";
import { formatTL, formatDate, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Movement = Tables<"cash_movements">;
type FormState = { id: string; account_id: string; direction: "in" | "out"; amount: string; category: string; supplier_id: string; due_date: string; document_no: string; description: string; date: string };

const EMPTY: FormState = { id: "", account_id: "", direction: "out", amount: "", category: "Genel Gider", supplier_id: "none", due_date: "", document_no: "", description: "", date: new Date().toISOString().slice(0, 10) };

export function CashWorkspace() {
  const qc = useQueryClient();
  const canWrite = useAuth().hasRole("accounting");
  const [selectedTab, setSelectedTab] = useState<string>("");
  const [form, setForm] = useState<FormState | null>(null);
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

  const activeAccount = selectedTab !== "all" ? accountMap.get(selectedTab) : null;
  const rows = allMoves.filter(m => movementMatches(m, selectedTab === "all" ? "all" : selectedTab, accountMap, undefined)).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const secIn = Math.round(rows.filter(m => m.direction === "in").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const secOut = Math.round(rows.filter(m => m.direction === "out").reduce((a, m) => a + Number(m.amount || 0), 0) * 100) / 100;
  const expectedBalance = Math.round((secIn - secOut) * 100) / 100;
  const balanceDiff = activeAccount ? Math.round((Number(activeAccount.balance) - expectedBalance) * 100) / 100 : 0;
  const visible = rows.slice(page * 50, (page + 1) * 50);
  const catNames = expenseCategoryNames((categories.data ?? []).map(c => c.name));
  const error = accounts.isError || moves.isError || suppliers.isError;

  const isVirmanForm = Boolean(form?.id && (form.description.startsWith("Virman ") || form.description.startsWith("Virman düzeltmesi")));
  const formAccount = form ? accountMap.get(form.account_id) : undefined;
  const formTitle = !form ? "" : !form.id ? "Yeni kasa / banka hareketi" : isVirmanForm ? "Virman Kaydını Düzenle" : formAccount?.kind === "bank" ? (form.direction === "in" ? "Gelen Havale Düzenle" : "Giden Havale Düzenle") : (form.direction === "in" ? "Giriş / Tahsilat Düzenle" : "Çıkış / Ödeme Düzenle");

  function startNew() {
    const first = activeAccount ?? visibleAccounts.find(a => a.active) ?? accounts.data?.[0];
    if (!first) { toast.error("Önce bir kasa veya banka hesabı açın."); return; }
    setForm({ ...EMPTY, account_id: first.id, date: new Date().toISOString().slice(0, 10) });
  }

  function startEdit(m: Movement) {
    setForm({ id: m.id, account_id: m.account_id, direction: m.direction as "in" | "out", amount: String(m.amount), category: m.category, supplier_id: m.supplier_id ?? "none", due_date: m.due_date ?? "", document_no: m.document_no ?? "", description: m.description ?? "", date: new Date(m.created_at).toISOString().slice(0, 10) });
  }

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

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!form) return;
    const amount = Number(form.amount);
    if (!validCashAmount(amount)) { toast.error("Tutar sıfırdan büyük olmalı."); return; }
    const supplier = form.supplier_id === "none" ? null : form.supplier_id;
    setBusy(true);
    try {
      const isoDate = form.date ? new Date(form.date + "T12:00:00").toISOString() : new Date().toISOString();
