import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { generateResponse, GatewayError } from "@lovable.dev/ai-gateway";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const explainSupplierBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ supplierId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const [isAcc, isAdmin] = await Promise.all([
      sb.rpc("has_role", { _user_id: context.userId, _role: "accounting" }),
      sb.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (!isAcc.data && !isAdmin.data) throw new Error("Bu analiz yalnızca muhasebe ve yöneticiler içindir.");
    const [sup, pos, pays, adj] = await Promise.all([
      sb.from("suppliers").select("name,balance").eq("id", data.supplierId).single(),
      sb.from("purchase_orders").select("doc_no,status,total,created_at").eq("supplier_id", data.supplierId).limit(200),
      sb.from("supplier_payments").select("amount,note,created_at").is("cancelled_at", null).eq("supplier_id", data.supplierId).limit(200),
      sb.from("supplier_balance_adjustments").select("direction,amount,description,created_at").eq("supplier_id", data.supplierId).limit(200),
    ]);
    if (sup.error) throw new Error("Tedarikçi bulunamadı.");
    const received = (pos.data ?? []).filter((p) => p.status === "received").reduce((s, p) => s + Number(p.total), 0);
    const paid = (pays.data ?? []).reduce((s, p) => s + Number(p.amount), 0);
    const adjNet = (adj.data ?? []).reduce((s, a) => s + (a.direction === "increase" ? 1 : -1) * Number(a.amount), 0);
    const expected = received - paid + adjNet;
    const summary = { tedarikci: sup.data.name, kayitli_bakiye: Number(sup.data.balance), hesaplanan_bakiye: expected, fark: Number(sup.data.balance) - expected, alislar: pos.data, odemeler: pays.data, elle_hareketler: adj.data };
    try {
      const res = await generateResponse({
        model: "openai/gpt-6-astra",
        instructions: "Bir mobilya mağazasının muhasebe asistanısın. Tedarikçi carisindeki olası tutarsızlıkları Türkçe, kısa maddelerle açıkla: kayıtlı ve hesaplanan bakiye farkı, açıklaması belirsiz veya şüpheli elle hareketler, mükerrer görünen tutarlar, teslim alınmamış siparişler. Tutarları TL ile yaz. Kesin hüküm verme; kontrol önerileri sun. Markdown kullanma, düz metin yaz.",
        input: JSON.stringify(summary),
      });
      const text = res.output.flatMap((o) => o.type === "message" ? o.content.map((c) => c.type === "output_text" ? c.text : "") : []).join("\n").replace(/\*\*/g, "").trim();
      return { expected, recorded: Number(sup.data.balance), text: text || "Model bir açıklama döndürmedi." };
    } catch (e) {
      if (e instanceof GatewayError) { console.error("AI analiz hatası", e.code, e.ids); throw new Error(e.code === "payment_required" ? "Yapay zekâ kredisi yetersiz." : e.code === "rate_limited" ? "Çok fazla istek; biraz sonra deneyin." : "Yapay zekâ analizi şu an yapılamadı."); }
      throw e;
    }
  });
