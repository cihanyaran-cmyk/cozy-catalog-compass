import { z } from "zod";

export const PRODUCTION_LABELS: Record<string, string> = {
  requested: "Tedarikçi onayı bekleniyor", accepted: "Üretim onaylandı", rejected: "Reddedildi", ready: "Ürün hazır", received: "Teslim alındı",
};
export function canShipProcurement(confirmed: boolean, states: string[]) {
  return confirmed && states.length > 0 && states.every((state) => ["requested", "accepted", "ready", "received"].includes(state));
}
export function addDays(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const reminderDate = (deadline: string) => addDays(deadline, -5);
export const surveyDate = (delivery: string) => addDays(delivery, 7);
export const reminderDue = (deadline: string, state: string, today: string) =>
  ["requested", "accepted"].includes(state) && today >= reminderDate(deadline) && today <= deadline;
export const surveyDue = (delivery: string | null, status: string, today: string) =>
  Boolean(delivery && ["delivered", "completed"].includes(status) && today >= surveyDate(delivery));

export const portalRequest = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  action: z.enum(["view", "approve", "accept", "reject", "ready", "message", "survey"]).default("view"),
  body: z.string().max(2000).default(""), rating: z.number().int().min(1).max(5).nullable().default(null),
});
export const portalData = z.object({
  audience: z.enum(["customer", "supplier"]), number: z.number(), state: z.string(),
  total: z.number(), deadline: z.string().nullable(), doc_type: z.string().optional(),
  approved: z.boolean().optional(), shipment_approved: z.boolean().optional(),
  survey_due: z.boolean().optional(), feedback: z.number().nullable().optional(), note: z.string().nullable().optional(),
  items: z.array(z.object({ name: z.string(), code: z.string(), quantity: z.number(), unit_cost: z.number(),
    specifications: z.string().nullable(), deadline: z.string().optional(), color: z.string().nullable().optional(),
    fabric: z.string().nullable().optional(), dimensions: z.string().nullable().optional(), vat_rate: z.number().optional(),
  })),
  messages: z.array(z.object({ author: z.string(), body: z.string(), created_at: z.string() })).optional(),
});
export type PortalData = z.infer<typeof portalData>;