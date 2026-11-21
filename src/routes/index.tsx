import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CA MAĞAZA TAKİP — Mobilya Mağaza Yönetimi" },
      { name: "description", content: "Mobilya mağazaları için satış, stok, cari ve teslimat takip sistemi." },
      { property: "og:title", content: "CA MAĞAZA TAKİP" },
      { property: "og:description", content: "Mobilya mağazaları için ERP ve yönetim sistemi." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const { session, loading } = useAuth();
  if (loading) return <div className="min-h-screen bg-background" />;
  return <Navigate to={session ? "/panel" : "/giris"} />;
}
