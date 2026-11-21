import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { businessPhone } from "./messaging";

export const getMessagingSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (role.error || !role.data) throw new Error("Bu alan yalnızca yöneticiler içindir.");
    const saved = await context.supabase.from("messaging_settings").select("whatsapp_phone").eq("id", true).maybeSingle();
    if (saved.error) throw new Error("Telefon kaydı okunamadı.");
    const connectionKey = process.env["WHATSAPP_API_KEY"];
    const lovableKey = process.env["LOVABLE_API_KEY"];
    if (!connectionKey || !lovableKey) return { phone: saved.data?.whatsapp_phone ?? "", state: "not_connected" as const, connectedPhone: "" };
    const response = await fetch("https://connector-gateway.lovable.dev/whatsapp/phone_number?fields=display_phone_number", {
      headers: { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": connectionKey },
    });
    if (!response.ok) {
      const failure = await response.text();
      console.error(`WhatsApp connection check failed [${response.status}]: ${failure}`);
      return { phone: saved.data?.whatsapp_phone ?? "", state: "error" as const, connectedPhone: "" };
    }
    const result: unknown = await response.json();
    const connectedPhone = result && typeof result === "object" && "display_phone_number" in result && typeof result.display_phone_number === "string" ? result.display_phone_number : "";
    return { phone: saved.data?.whatsapp_phone ?? "", state: connectedPhone ? "connected" as const : "error" as const, connectedPhone };
  });

export const saveMessagingPhone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(businessPhone)
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (role.error || !role.data) throw new Error("Bu alan yalnızca yöneticiler içindir.");
    const { error } = await context.supabase.from("messaging_settings").upsert({ id: true, whatsapp_phone: data, updated_at: new Date().toISOString() });
    if (error) throw new Error("Telefon kaydedilemedi.");
    return { phone: data };
  });