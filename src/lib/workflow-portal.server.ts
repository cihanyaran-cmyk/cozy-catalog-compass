import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { portalRequest } from "./production";

export async function handleWorkflowPortal(request: Request) {
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  if (Number(request.headers.get("content-length") ?? 0) > 8192) return new Response("İstek çok büyük", { status: 413, headers });
  // Bound the body even when Content-Length is absent.
  const reader = request.body?.getReader();
  if (!reader) return new Response("Geçersiz istek", { status: 400, headers });
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) { await reader.cancel(); return new Response("İstek çok büyük", { status: 413, headers }); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  let input: unknown;
  try { input = JSON.parse(new TextDecoder().decode(bytes)); } catch { return new Response("Geçersiz istek", { status: 400, headers }); }
  const parsed = portalRequest.safeParse(input);
  if (!parsed.success) return Response.json({ error: "Geçersiz istek" }, { status: 400, headers });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parsed.data.token));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  // Only this service-role RPC can resolve the scoped capability. The RPC checks
  // expiry, revocation, audience and allowed transition before reads or writes.
  const { data, error } = await supabaseAdmin.rpc("workflow_portal", {
    _hash: hash, _action: parsed.data.action, _body: parsed.data.body,
    ...(parsed.data.rating === null ? {} : { _rating: parsed.data.rating }),
  });
  if (error) return Response.json({ error: error.message }, { status: 400, headers });
  return Response.json(data, { headers });
}