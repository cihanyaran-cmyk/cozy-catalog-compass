import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import type { Database } from "@/integrations/supabase/types";

// Run against isolated control records with the signed-in test user's token.
const url = process.env["PROCUREMENT_TEST_URL"];
const key = process.env["PROCUREMENT_TEST_KEY"];
const token = process.env["PROCUREMENT_TEST_TOKEN"];
const ids = process.env["PROCUREMENT_TEST_IDS"];
const enabled = Boolean(url && key && token && ids);

describe.skipIf(!enabled)("Eksik stok tedariki ve tek seferlik sevkiyat", () => {
  const client = createClient<Database>(url ?? "http://localhost", key ?? "test", {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token ?? ""}` } },
  });
  const documents = JSON.parse(ids ?? "{}") as Record<string, string>;

  for (const kind of ["quote", "order", "sale"]) {
    it(`${kind}: 5 adet talep, 2 adet stok için yalnızca 3 adet tedarik açılır`, async () => {
      const id = documents[kind];
      if (!id) throw new Error("Kontrol belgesi gerekli");
      const { data, error } = await client.from("sales")
        .select("doc_type,production_orders(purchase_orders(total,purchase_items(quantity)))")
        .eq("id", id).single();
      expect(error).toBeNull();
      expect(data?.doc_type).toBe(kind);
      expect(data?.production_orders).toHaveLength(1);
      const purchase = data?.production_orders?.[0]?.purchase_orders;
      expect(purchase?.purchase_items?.[0]?.quantity).toBe(3);
      expect(Number(purchase?.total)).toBe(300);
    });
  }

  it("sevkiyat yalnızca ilgili alışın teslim alınmasını ve 300 TL borcu tek kez işler", async () => {
    const id = documents["order"];
    if (!id) throw new Error("Kontrol siparişi gerekli");
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await client.rpc("set_order_status", { _id: id, _status: "shipped" });
      expect(result.error).toBeNull();
    }
    const supplier = await client.from("suppliers").select("balance").eq("id", "bbbbbbbb-1001-4000-8000-000000000001").single();
    expect(supplier.error).toBeNull();
    expect(Number(supplier.data?.balance)).toBe(300);
    const orders = await client.from("production_orders").select("state,sale_id").in("sale_id", Object.values(documents));
    expect(orders.error).toBeNull();
    expect(orders.data?.find(o => o.sale_id === id)?.state).toBe("received");
    expect(orders.data?.filter(o => o.sale_id !== id).map(o => o.state)).toEqual(["requested", "requested"]);
    const stock = await client.from("stock").select("quantity").eq("product_id", "bbbbbbbb-1001-4000-8000-000000000004").eq("warehouse_id", "bbbbbbbb-1001-4000-8000-000000000003").single();
    expect(stock.error).toBeNull();
    expect(stock.data?.quantity).toBe(0);
  });
});