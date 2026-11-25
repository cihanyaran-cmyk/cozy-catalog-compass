import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { moveNavItem, navOrderKey, normalizeNavOrder } from "@/lib/nav-order";
import { useNavOrder } from "./use-nav-order";

const mocks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({
  select: () => ({ eq: (_column: string, id: string) => ({ single: () => mocks.read(id) }) }),
  update: (payload: { nav_order: string[] }) => ({ eq: (_column: string, id: string) => ({ select: () => ({ single: () => mocks.write(id, payload.nav_order) }) }) }),
}) } }));

const keys = ["/panel", "/satislar", "/musteriler", "/personel"];
let stored: Map<string, string[] | null>;
beforeEach(() => {
  localStorage.clear();
  stored = new Map();
  mocks.read.mockReset().mockImplementation(async (id: string) => ({ data: { nav_order: stored.get(id) ?? null }, error: null }));
  mocks.write.mockReset().mockImplementation(async (id: string, order: string[]) => { stored.set(id, [...order]); return { data: { id }, error: null }; });
});

describe("kişisel ana menü sırası", () => {
  it("menü değişikliğini hesabına kaydeder ve boş tarayıcı önbelleğiyle de geri yükler", async () => {
    const first = renderHook(() => useNavOrder("user-a", keys));
    await waitFor(() => expect(first.result.current.ready).toBe(true));
    act(() => first.result.current.move(keys, 0, 1));
    await waitFor(() => expect(first.result.current.saving).toBe(false));
    expect(stored.get("user-a")).toEqual(["/satislar", "/panel", "/musteriler", "/personel"]);
    first.unmount();
    localStorage.clear();
    const second = renderHook(() => useNavOrder("user-a", keys));
    await waitFor(() => expect(second.result.current.ready).toBe(true));
    expect(second.result.current.order).toEqual(["/satislar", "/panel", "/musteriler", "/personel"]);
  });
  it("hızlı ardışık taşımalarda önceki kayıt son sıranın üzerine yazamaz", async () => {
    let release: (() => void) | undefined;
    const pause = new Promise<void>(resolve => { release = resolve; });
    mocks.write.mockImplementationOnce(async (id: string, order: string[]) => { await pause; stored.set(id, [...order]); return { data: { id }, error: null }; });
    const hook = renderHook(() => useNavOrder("user-a", keys));
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    act(() => {
      hook.result.current.move(keys, 0, 1);
      hook.result.current.move(["/satislar", "/panel", "/musteriler", "/personel"], 1, 1);
    });
    expect(hook.result.current.order).toEqual(["/satislar", "/musteriler", "/panel", "/personel"]);
    await act(async () => { release?.(); await pause; });
    await waitFor(() => expect(hook.result.current.saving).toBe(false));
    expect(stored.get("user-a")).toEqual(["/satislar", "/musteriler", "/panel", "/personel"]);
  });
  it("eski tarayıcı sırasını bir kez hesaba aktarır", async () => {
    localStorage.setItem("nav-order", JSON.stringify(["/musteriler", "/panel", "/satislar"]));
    const hook = renderHook(() => useNavOrder("user-a", keys));
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(stored.get("user-a")).toEqual(["/musteriler", "/panel", "/satislar", "/personel"]);
    expect(localStorage.getItem("nav-order")).toBeNull();
  });
  it("hesap değiştirildiğinde başka kullanıcının sırasını göstermez", async () => {
    stored.set("user-a", ["/musteriler", "/panel", "/satislar", "/personel"]);
    const hook = renderHook(({ user }) => useNavOrder(user, keys), { initialProps: { user: "user-a" } });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    hook.rerender({ user: "user-b" });
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    expect(hook.result.current.order).toEqual(keys);
    expect(localStorage.getItem(navOrderKey("user-a"))).toContain("/musteriler");
  });
  it("kaydetme hatasını gizlemez, son sıralamayı yeniden kaydeder", async () => {
    mocks.write.mockImplementationOnce(async () => ({ data: null, error: { message: "offline" } }));
    const hook = renderHook(() => useNavOrder("user-a", keys));
    await waitFor(() => expect(hook.result.current.ready).toBe(true));
    act(() => hook.result.current.move(keys, 0, 1));
    await waitFor(() => expect(hook.result.current.error).toBe("Menü sırası kaydedilemedi."));
    act(() => hook.result.current.retry());
    await waitFor(() => expect(hook.result.current.saving).toBe(false));
    expect(stored.get("user-a")?.[0]).toBe("/satislar");
    expect(hook.result.current.error).toBe("");
  });
  it("yetkiye göre gizlenen başlıkları silmez ve yeni başlıkları ekler", () => {
    expect(moveNavItem(["/panel", "/personel", "/satislar"], ["/panel", "/satislar"], 0, 1)).toEqual(["/satislar", "/personel", "/panel"]);
    expect(normalizeNavOrder(["/satislar", "/satislar", "/removed"], keys)).toEqual(["/satislar", "/panel", "/musteriler", "/personel"]);
  });
});