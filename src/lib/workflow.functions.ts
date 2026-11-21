import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const makeWorkflowLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ saleId: z.string().uuid(), productionId: z.string().uuid().nullable() }))
  .handler(async ({ data, context }) => {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const { error } = data.productionId
      ? await context.supabase.rpc("create_workflow_link", { _sale: data.saleId, _production: data.productionId, _hash: hash })
      : await context.supabase.rpc("create_customer_workflow_link", { _sale: data.saleId, _hash: hash });
    if (error) throw new Error(error.message);
    return { token };
  });