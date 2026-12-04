import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import type { EditableTransfer } from "@/lib/transfer-history";
import { FinanceEntryDialog } from "@/components/app/FinanceEntryDialog";
import { Button } from "@/components/ui/button";
import {
  TRANSFER_CATEGORY,
  cleanEntryDescription,
  denormalizeEndpointKind,
  normalizeEndpointKind,
  type FinanceEntryValues,
} from "@/lib/finance-entry";

const toDay = (value?: string) =>
  value ? new Date(value).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }) : "";

export function usePartyTransfers(kind: "customer" | "supplier", id: string) {
  return useQuery({
    queryKey: ["finance-transfers", kind, id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("finance_transfers")
        .select(
          "id,amount,description,cancelled_at,created_at,source_kind,source_id,target_kind,target_id",
        )
        .or(
          "and(source_kind.eq." +
            kind +
            ",source_id.eq." +
            id +
            "),and(target_kind.eq." +
            kind +
            ",target_id.eq." +
            id +
            ")",
        );
      if (error) throw error;
      return data ?? [];
    },
  });
}

function valuesFor(transfer: EditableTransfer): FinanceEntryValues {
  return {
    mode: "virman",
    account_id: "",
    direction: "out",
    category: TRANSFER_CATEGORY,
    amount: String(transfer.amount),
    description: cleanEntryDescription(transfer.description),
    supplier_id: "none",
    customer_id: "none",
    source_kind: normalizeEndpointKind(transfer.source_kind),
    source_id: transfer.source_id ?? "",
    target_kind: normalizeEndpointKind(transfer.target_kind),
    target_id: transfer.target_id ?? "",
    party_kind: "customer",
    party_id: "",
    due_date: "",
    document_no: "",
    date: toDay(transfer.created_at),
  };
}

export function TransferEditButton({ transfer }: { transfer: EditableTransfer }) {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FinanceEntryValues>(() => valuesFor(transfer));

  const parties = useQuery({
    queryKey: ["transfer-parties-lookup"],
    enabled: open,
    queryFn: async () => {
      const [c, s, a] = await Promise.all([
        supabase.from("customers").select("id,full_name,active").order("full_name"),
        supabase.from("suppliers").select("id,name,active").order("name"),
        supabase.from("cash_accounts").select("id,name,kind,active").order("name"),
      ]);
      return {
        customer: (c.data ?? []).map((x) => ({ id: x.id, name: x.full_name, active: x.active })),
        supplier: (s.data ?? []).map((x) => ({ id: x.id, name: x.name, active: x.active })),
        account: (a.data ?? []).map((x) => ({
          id: x.id,
          name: x.name,
          kind: x.kind,
          active: x.active,
        })),
      };
    },
  });

  if (!hasRole("accounting") || transfer.cancelled_at) return null;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!form.source_id || !form.target_id || !(amount > 0)) {
      toast.error("Kimden, kime ve geçerli tutar girin.");
      return;
    }
    const sourceKind = denormalizeEndpointKind(form.source_kind);
    const targetKind = denormalizeEndpointKind(form.target_kind);
    if (sourceKind === targetKind && form.source_id === form.target_id) {
      toast.error("Kaynak ve hedef aynı olamaz.");
      return;
    }
    const description = form.description.trim() || TRANSFER_CATEGORY;
    setBusy(true);
    try {
      const endpointsChanged =
        sourceKind !== (transfer.source_kind ?? "customer") ||
        form.source_id !== (transfer.source_id ?? "") ||
        targetKind !== (transfer.target_kind ?? "supplier") ||
        form.target_id !== (transfer.target_id ?? "");
      if (!endpointsChanged) {
        const revised = await supabase.rpc("revise_transfer", {
          _id: transfer.id,
          _amount: amount,
          _description: description,
          _cancel: false,
        });
        if (revised.error) throw new Error(revised.error.message);
        if (form.date && form.date !== toDay(transfer.created_at)) {
          const dated = await supabase.rpc("set_transfer_date", {
            _id: transfer.id,
            _date: form.date,
          });
          if (dated.error)
            toast.error("Tutar kaydedildi ama tarih değiştirilemedi: " + dated.error.message);
        }
      } else {
        const cancelled = await supabase.rpc("revise_transfer", {
          _id: transfer.id,
          _amount: Number(transfer.amount),
          _description: transfer.description,
          _cancel: true,
        });
        if (cancelled.error) throw new Error(cancelled.error.message);
        const posted = await supabase.rpc("post_finance_transfer", {
          _source_kind: sourceKind,
          _source_id: form.source_id,
          _target_kind: targetKind,
          _target_id: form.target_id,
          _amount: amount,
          _description: description,
        });
        if (posted.error) throw new Error(posted.error.message);
        if (posted.data && form.date) {
          await supabase.rpc("set_transfer_date", { _id: posted.data, _date: form.date });
        }
      }
      toast.success("Virman güncellendi");
      setOpen(false);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Virman kaydedilemedi.");
      await qc.invalidateQueries();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Bu virman silinsin mi? Hesaplar otomatik geri alınır.")) return;
    setBusy(true);
    try {
      const cancelled = await supabase.rpc("revise_transfer", {
        _id: transfer.id,
        _amount: Number(transfer.amount),
        _description: transfer.description,
        _cancel: true,
      });
      if (cancelled.error) throw new Error(cancelled.error.message);
      toast.success("Virman silindi");
      setOpen(false);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Virman silinemedi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex shrink-0 align-middle print:hidden">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Virmanı düzenle"
        title="Virmanı düzenle"
        disabled={busy}
        onClick={() => {
          setForm(valuesFor(transfer));
          setOpen(true);
        }}
      >
        <Pencil />
      </Button>
      <FinanceEntryDialog
        open={open}
        onOpenChange={setOpen}
        title="Virmanı Düzenle"
        description="Kasa, banka ve cari bakiyeler otomatik düzeltilir."
        value={form}
        onChange={setForm}
        accounts={parties.data?.account ?? []}
        customers={parties.data?.customer ?? []}
        suppliers={parties.data?.supplier ?? []}
        categories={[TRANSFER_CATEGORY]}
        modes={["virman"]}
        transferParties
        lock={{ mode: true }}
        busy={busy}
        submitLabel="Güncelle"
        onSubmit={save}
        onDelete={() => void remove()}
      />
    </span>
  );
}
