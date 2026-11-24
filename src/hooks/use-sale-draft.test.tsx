import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { saleDraftKey, useSaleDraft } from "./use-sale-draft";

beforeEach(() => localStorage.clear());

describe("teklif, sipariş ve satış taslağı", () => {
  it("her ürünün çok satırlı açıklamasını diğer ürünlerden bağımsız korur", () => {
    const first = renderHook(() => useSaleDraft("user-a"));
    const items = [
      { product_id: "koltuk", quantity: 1, unit_price: 5000, discount_pct: 0, vat_rate: 0, description: "Mavi kumaş\nSol köşe" },
      { product_id: "masa", quantity: 2, unit_price: 1500, discount_pct: 0, vat_rate: 0, description: "180 × 90 cm" },
    ];
    act(() => first.result.current.setField("items", items));
    first.unmount();
    const returned = renderHook(() => useSaleDraft("user-a"));
    expect(returned.result.current.draft.items[0]?.description).toBe("Mavi kumaş\nSol köşe");
    expect(returned.result.current.draft.items[1]?.description).toBe("180 × 90 cm");
    returned.unmount();
  });

  it("başka menüden dönüşte seçilmiş ürünü ve girilen bilgileri korur", () => {
    const first = renderHook(() => useSaleDraft("user-a"));
    const items = [{ product_id: "berjer", quantity: 3, unit_price: 1250, discount_pct: 5, vat_rate: 20, description: "Yeşil kumaş" }];
    act(() => {
      first.result.current.setField("items", items);
      first.result.current.setField("customer", "customer-a");
      first.result.current.setField("notes", "Akşam teslim");
      first.result.current.setField("pays", [{ method: "cash", amount: "500" }]);
      first.result.current.setField("customerApproval", false);
    });
    first.unmount();
    const returned = renderHook(() => useSaleDraft("user-a"));
    expect(returned.result.current.draft.items).toEqual(items);
    expect(returned.result.current.draft.customer).toBe("customer-a");
    expect(returned.result.current.draft.notes).toBe("Akşam teslim");
    expect(returned.result.current.draft.pays).toEqual([{ method: "cash", amount: "500" }]);
    expect(returned.result.current.draft.customerApproval).toBe(false);
    returned.unmount();
  });

  it("başka kullanıcının taslağını göstermez veya üzerine yazmaz", () => {
    const hook = renderHook(({ user }) => useSaleDraft(user), { initialProps: { user: "user-a" } });
    act(() => hook.result.current.setField("customer", "customer-a"));
    hook.rerender({ user: "user-b" });
    expect(hook.result.current.draft.customer).toBe("");
    act(() => hook.result.current.setField("customer", "customer-b"));
    hook.rerender({ user: "user-a" });
    expect(hook.result.current.draft.customer).toBe("customer-a");
    hook.unmount();
  });

  it("başarılı belge kaydından sonra temizlenen taslak tekrar açılmaz", () => {
    const hook = renderHook(() => useSaleDraft("user-a"));
    act(() => hook.result.current.setField("customer", "customer-a"));
    act(() => hook.result.current.clearDraft());
    expect(localStorage.getItem(saleDraftKey("user-a"))).toBeNull();
    hook.unmount();
    const returned = renderHook(() => useSaleDraft("user-a"));
    expect(returned.result.current.draft.items).toEqual([]);
    expect(returned.result.current.draft.customer).toBe("");
    returned.unmount();
  });

  it("bozuk taslak verisi ekranı çökertmez", () => {
    localStorage.setItem(saleDraftKey("user-a"), "invalid json");
    const hook = renderHook(() => useSaleDraft("user-a"));
    expect(hook.result.current.ready).toBe(true);
    expect(hook.result.current.draft.items).toEqual([]);
    hook.unmount();
  });
});