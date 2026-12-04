import { createFileRoute } from "@tanstack/react-router";
import { PayrollWorkspace } from "@/components/app/PayrollWorkspace";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/ortaklar")({
  head: () => ({
    meta: [
      { title: "Ortaklar — CA MAĞAZA TAKİP" },
      { name: "description", content: "Ortak huzur hakkı, kâr payı, avans ve borç takibi." },
      { property: "og:title", content: "Ortaklar — CA MAĞAZA TAKİP" },
      { property: "og:description", content: "Ortak hakediş, avans ve bakiye takibi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Partners,
});

function Partners() {
  const { hasRole } = useAuth();
  // Ortak kayıtları gizlilik gereği yalnızca yöneticiye açılır (RLS ikinci katman).
  if (!hasRole("admin")) {
    return (
      <div className="mx-auto max-w-md rounded-lg border bg-card p-8 text-center">
        <h2 className="font-display text-xl font-semibold">Yetki yok</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Ortak hesaplarını yalnızca yönetici görüntüleyebilir.
        </p>
      </div>
    );
  }
  return <PayrollWorkspace scope="partner" />;
}
