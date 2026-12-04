import { createFileRoute, Link, Navigate, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Armchair,
  LayoutDashboard,
  Users,
  UserCog,
  Building2,
  Package,
  ShoppingCart,
  ClipboardList,
  ClipboardCheck,
  Warehouse,
  Truck,
  LogOut,
  Wallet,
  PackagePlus,
  BarChart3,
  Wrench,
  Moon,
  Sun,
  Search,
  Menu,
  MessageCircle,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Check,
  HandCoins,
  Handshake,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { ROLE_LABELS, type AppRole } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useNavOrder } from "@/hooks/use-nav-order";

export const Route = createFileRoute("/_app")({ component: AppLayout });

const ALL_ROLES: readonly AppRole[] = [];
const NAV = [
  { to: "/panel", label: "Ana Panel", icon: LayoutDashboard, roles: ALL_ROLES },
  { to: "/satislar", label: "Satışlar", icon: ShoppingCart, roles: ALL_ROLES },
  { to: "/siparisler", label: "Sipariş & Teslimat", icon: ClipboardList, roles: ALL_ROLES },
  { to: "/musteriler", label: "Müşteriler", icon: Users, roles: ALL_ROLES },
  { to: "/urunler", label: "Ürünler", icon: Package, roles: ALL_ROLES },
  { to: "/stok", label: "Depo & Stok", icon: Warehouse, roles: ALL_ROLES },
  { to: "/sayim", label: "Depo Sayımı", icon: ClipboardCheck, roles: ALL_ROLES },
  { to: "/kasa", label: "Kasa & Finans", icon: Wallet, roles: ALL_ROLES },
  { to: "/virman", label: "Virman", icon: Wallet, roles: ALL_ROLES },
  { to: "/alislar", label: "Satın Alma", icon: PackagePlus, roles: ALL_ROLES },
  { to: "/servis", label: "İade & Servis", icon: Wrench, roles: ALL_ROLES },
  { to: "/gelir-gider", label: "Gelir Gider Raporu", icon: BarChart3, roles: ALL_ROLES },
  { to: "/raporlar", label: "Raporlar", icon: BarChart3, roles: ALL_ROLES },
  { to: "/tedarikciler", label: "Tedarikçiler", icon: Truck, roles: ALL_ROLES },
  {
    to: "/personel-takip",
    label: "Personel Takibi",
    icon: HandCoins,
    roles: ["accounting"] as const,
  },
  { to: "/ortaklar", label: "Ortaklar", icon: Handshake, roles: ["admin"] as const },
  { to: "/personel", label: "Personel & Yetki", icon: UserCog, roles: ["admin"] as const },
  { to: "/subeler", label: "Şubeler", icon: Building2, roles: ["admin"] as const },
  {
    to: "/bildirimler",
    label: "WhatsApp & Bildirimler",
    icon: MessageCircle,
    roles: ["admin"] as const,
  },
] as const;
const NAV_KEYS = NAV.map((n) => n.to);

/** Menü görünürlüğü: rol listesi boşsa herkes, doluysa o rollerden biri (yönetici hepsini görür). */
function canSeeNav(item: (typeof NAV)[number], roles: AppRole[], isAdmin: boolean) {
  const needed: readonly AppRole[] = item.roles;
  return needed.length === 0 || isAdmin || needed.some((role) => roles.includes(role));
}

function AppLayout() {
  const { session, loading, roles, fullName, signOut } = useAuth();
  const nav = useNavigate();
  const [dark, setDark] = useState(false);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const menuOrder = useNavOrder(session?.user.id, NAV_KEYS);
  const [sorting, setSorting] = useState(false);

  useEffect(() => {
    setDark(localStorage.getItem("theme") === "dark");
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);

  if (loading) return <div className="min-h-screen bg-background" />;
  if (!session) return <Navigate to="/giris" />;
  const isAdmin = roles.includes("admin");
  const items = NAV.filter((n) => canSeeNav(n, roles, isAdmin))
    .slice()
    .sort((a, b) => {
      const ia = menuOrder.order.indexOf(a.to),
        ib = menuOrder.order.indexOf(b.to);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    });
  const move = (i: number, d: number) =>
    menuOrder.move(
      items.map((n) => n.to),
      i,
      d,
    );

  return (
    <div className="flex min-h-screen bg-background">
      <aside
        className={`print:hidden fixed inset-y-0 left-0 z-40 w-64 bg-sidebar text-sidebar-foreground transition-transform lg:translate-x-0 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex h-16 items-center gap-2 border-b border-sidebar-border px-5">
          <Armchair className="h-6 w-6 text-sidebar-primary" />
          <span className="font-display font-semibold text-sidebar-accent-foreground">
            CA MAĞAZA TAKİP
          </span>
        </div>
        <nav className="max-h-[calc(100dvh-4rem)] space-y-1 overflow-y-auto p-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!menuOrder.ready || menuOrder.saving}
            onClick={() => setSorting(!sorting)}
            className="mb-2 w-full justify-start text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            {menuOrder.saving ? (
              "Kaydediliyor…"
            ) : sorting ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Sıralamayı bitir
              </>
            ) : (
              <>
                <ArrowUpDown className="h-3.5 w-3.5" />
                Menüyü sırala
              </>
            )}
          </Button>
          {menuOrder.error && (
            <div className="px-3 py-2 text-xs" role="alert">
              {menuOrder.error}
              {menuOrder.ready && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={menuOrder.retry}
                  className="mt-1 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  Yeniden kaydet
                </Button>
              )}
            </div>
          )}
          {items.map((n, i) => (
            <div key={n.to} className="flex items-center gap-1">
              <Link
                to={n.to}
                onClick={() => setOpen(false)}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                activeProps={{ className: "bg-sidebar-accent text-sidebar-primary font-medium" }}
              >
                <n.icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{n.label}</span>
              </Link>
              {sorting && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`${n.label} yukarı taşı`}
                    title="Yukarı taşı"
                    disabled={i === 0 || !menuOrder.ready}
                    onClick={() => move(i, -1)}
                    className="h-6 w-6 shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`${n.label} aşağı taşı`}
                    title="Aşağı taşı"
                    disabled={i === items.length - 1 || !menuOrder.ready}
                    onClick={() => move(i, 1)}
                    className="h-6 w-6 shrink-0 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            </div>
          ))}
        </nav>
      </aside>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-foreground/40 lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-64 print:pl-0">
        <header className="print:hidden sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-card/95 px-4 backdrop-blur">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setOpen(true)}
            aria-label="Menü"
          >
            <Menu />
          </Button>
          <form
            className="relative max-w-md flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              nav({ to: "/musteriler", search: { q } });
            }}
          >
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Müşteri ara (ad, telefon)…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </form>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={() => setDark(!dark)} aria-label="Tema">
              {dark ? <Sun /> : <Moon />}
            </Button>
            <div className="hidden text-right sm:block">
              <div className="text-sm font-medium">{fullName || session.user.email}</div>
              <div className="text-xs text-muted-foreground">
                {roles.map((r) => ROLE_LABELS[r]).join(", ") || "Yetki bekleniyor"}
              </div>
            </div>
            <Button variant="ghost" size="icon" onClick={signOut} aria-label="Çıkış">
              <LogOut />
            </Button>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-8 print:p-0">
          {roles.length === 0 ? (
            <div className="mx-auto max-w-md rounded-lg border bg-card p-8 text-center">
              <h2 className="font-display text-xl font-semibold">Yetki bekleniyor</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Hesabınız oluşturuldu. Yöneticinin size bir rol ataması gerekiyor.
              </p>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
    </div>
  );
}
