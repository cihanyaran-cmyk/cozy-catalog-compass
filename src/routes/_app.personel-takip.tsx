import { createFileRoute } from "@tanstack/react-router";
import { PayrollWorkspace } from "@/components/app/PayrollWorkspace";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/_app/personel-takip")({
  head: () => ({
    meta: [
      { title: "Personel Takibi — CA MAĞAZA TAKİP" },
      { name: "description", content: "Maaş tahakkuku, avans, kesinti ve personel ödemeleri." },
      { property: "og:title", content: "Personel Takibi — CA MAĞAZA TAKİP" },
      { property: "og:description", content: "Personel tahakkuk, avans ve ödeme takibi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PersonnelTracking,
});

function PersonnelTracking() {
  const { hasRole } = useAuth();
  // Personel kayıtları muhasebe yetkisiyle okunur; yetkisiz kullanıcıya veri istenmez.
  if (!hasRole("accounting")) {
    return (
      <div className="mx-auto max-w-md rounded-lg border bg-card p-8 text-center">
        <h2 className="font-display text-xl font-semibold">Yetki yok</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Personel takibi için muhasebe yetkisi gerekir. Yöneticiden rol talebinde bulunun.
        </p>
      </div>
    );
  }
  return <PayrollWorkspace scope="staff" />;
}
