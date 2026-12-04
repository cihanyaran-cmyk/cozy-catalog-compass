import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppRole } from "@/lib/format";
import { getRouter } from "@/router";
import { Route as OrtaklarRoute } from "@/routes/_app.ortaklar";
import { Route as PersonelTakipRoute } from "@/routes/_app.personel-takip";
import { routeTree } from "@/routeTree.gen";

// Roller test başına değiştiği için paylaşılan hücre kullanılır: `vi.mock`
// fabrikaları import'lardan ÖNCE çalıştığından değişken `vi.hoisted` ile kurulur.
const authState = vi.hoisted(() => ({ roles: [] as AppRole[] }));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    session: null,
    loading: false,
    roles: authState.roles,
    fullName: "",
    hasRole: (role: string) =>
      authState.roles.includes("admin") || authState.roles.includes(role as AppRole),
    signOut: async () => {},
  }),
}));

// Personel/ortak verisi test ortamında ağdan gelmez: sorgular sahte uçlarla
// boş küme döndürür, ekranın yetki davranışı sınanır.
vi.mock("@/lib/payroll-db", () => ({
  listPersonnel: async () => ({ rows: [], count: 0 }),
  listPersonnelLedger: async () => ({ accruals: [], movements: [] }),
  listCashAccounts: async () => [],
  listProfiles: async () => [],
  cancelPersonnelAccrual: async () => null,
  cancelPersonnelMovement: async () => null,
  deletePersonnel: async () => null,
}));

const renderPage = (Page: ComponentType) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );

const staffPage = PersonelTakipRoute.options.component as ComponentType;
const partnerPage = OrtaklarRoute.options.component as ComponentType;

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("personel takibi ve ortaklar yollarını bilir", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes("/personel-takip").at(-1)?.routeId).toBe("/_app/personel-takip");
    expect(router.matchRoutes("/ortaklar").at(-1)?.routeId).toBe("/_app/ortaklar");
  });

  it("gezinmeyi hızlandırmak için bağlantıyı niyet üzerine önden yükler", () => {
    // `defaultPreload: "intent"`: imleç/odak bağlantıya geldiğinde rota hazırlanır.
    expect(getRouter().options.defaultPreload).toBe("intent");
  });
});

describe("Personel takibi ve ortaklar yetki kapısı", () => {
  beforeEach(() => {
    authState.roles = [];
  });

  it("yetkisiz kullanıcıya personel takibini açmaz", () => {
    renderPage(staffPage);

    expect(screen.getByText("Yetki yok")).toBeInTheDocument();
    expect(screen.queryByText("Yeni Personel")).not.toBeInTheDocument();
  });

  it("muhasebe yetkisiyle personel takibini açar", async () => {
    authState.roles = ["accounting"];
    renderPage(staffPage);

    expect(await screen.findByRole("heading", { name: "Personel Takibi" })).toBeInTheDocument();
    expect(await screen.findByText("Yeni Personel")).toBeInTheDocument();
  });

  it("ortağı muhasebe yetkisiyle açmaz", () => {
    authState.roles = ["accounting"];
    renderPage(partnerPage);

    expect(screen.getByText("Yetki yok")).toBeInTheDocument();
    expect(screen.queryByText("Yeni Ortak")).not.toBeInTheDocument();
  });

  it("yöneticiye ortakları açar", async () => {
    authState.roles = ["admin"];
    renderPage(partnerPage);

    expect(await screen.findByRole("heading", { name: "Ortaklar" })).toBeInTheDocument();
    expect(await screen.findByText("Yeni Ortak")).toBeInTheDocument();
  });
});
