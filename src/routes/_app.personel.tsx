import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { HandCoins, Handshake } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/app/PageHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ROLE_LABELS, formatDateTime, type AppRole } from "@/lib/format";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/personel")({
  head: () => ({
    meta: [
      { title: "Personel & Yetki — CA MAĞAZA TAKİP" },
      { name: "description", content: "Personel rolleri ve işlem geçmişi." },
      { property: "og:title", content: "Personel & Yetki — CA MAĞAZA TAKİP" },
      { property: "og:description", content: "Personel rolleri ve işlem geçmişi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Staff,
});

const ROLES = Object.keys(ROLE_LABELS) as AppRole[];
const ACTIONS: Record<string, string> = { INSERT: "Ekledi", UPDATE: "Güncelledi", DELETE: "Sildi" };
const TABLES: Record<string, string> = {
  customers: "Müşteri",
  branches: "Şube",
  products: "Ürün",
  suppliers: "Tedarikçi",
  warehouses: "Depo",
  sales: "Belge",
  payments: "Tahsilat",
};

function Staff() {
  const { session } = useAuth();
  const qc = useQueryClient();
  const people = useQuery({
    queryKey: ["staff"],
    queryFn: async () =>
      (await supabase.from("profiles").select("*").order("created_at")).data ?? [],
  });
  const roles = useQuery({
    queryKey: ["all-roles"],
    queryFn: async () => (await supabase.from("user_roles").select("*")).data ?? [],
  });
  const log = useQuery({
    queryKey: ["audit"],
    queryFn: async () =>
      (
        await supabase
          .from("audit_log")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(30)
      ).data ?? [],
  });

  const toggle = useMutation({
    mutationFn: async ({ uid, role, on }: { uid: string; role: AppRole; on: boolean }) => {
      const r = on
        ? await supabase.from("user_roles").insert({ user_id: uid, role })
        : await supabase.from("user_roles").delete().eq("user_id", uid).eq("role", role);
      if (r.error) throw r.error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["all-roles"] }),
    onError: (e: Error) => toast.error(e.message),
  });
  const name = (id: string | null) => people.data?.find((p) => p.id === id)?.full_name ?? "—";

  return (
    <div className="space-y-8">
      <PageHeader
        title="Personel & Yetki"
        description="Çalışanlar giriş ekranından kayıt olur; rollerini buradan atarsınız."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/personel-takip">
                <HandCoins />
                Personel Takibi
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/ortaklar">
                <Handshake />
                Ortaklar
              </Link>
            </Button>
          </>
        }
      />
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Personel</TableHead>
              {ROLES.map((r) => (
                <TableHead key={r} className="text-center">
                  {ROLE_LABELS[r]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.data?.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <div className="font-medium">{p.full_name}</div>
                  <div className="text-xs text-muted-foreground">{p.email}</div>
                </TableCell>
                {ROLES.map((r) => {
                  const on = !!roles.data?.some((x) => x.user_id === p.id && x.role === r);
                  const self = p.id === session?.user.id && r === "admin";
                  return (
                    <TableCell key={r} className="text-center">
                      <Checkbox
                        checked={on}
                        disabled={self}
                        aria-label={ROLE_LABELS[r]}
                        onCheckedChange={(v) =>
                          toggle.mutate({ uid: p.id, role: r, on: v === true })
                        }
                      />
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div>
        <h2 className="mb-3 font-display text-xl font-semibold">İşlem geçmişi</h2>
        <div className="divide-y rounded-lg border bg-card text-sm">
          {(log.data ?? []).length === 0 && (
            <p className="p-4 text-muted-foreground">Henüz işlem yok.</p>
          )}
          {log.data?.map((l) => {
            const d = l.details as { full_name?: string; name?: string } | null;
            return (
              <div key={l.id} className="flex justify-between gap-4 p-3">
                <span>
                  <b>{name(l.user_id)}</b> · {TABLES[l.table_name] ?? l.table_name}{" "}
                  {ACTIONS[l.action] ?? l.action}: {d?.full_name ?? d?.name ?? ""}
                </span>
                <span className="whitespace-nowrap text-muted-foreground">
                  {formatDateTime(l.created_at)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
