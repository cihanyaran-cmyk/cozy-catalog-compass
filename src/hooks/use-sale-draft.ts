import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";

const saleDraftSchema = z.object({
  customer: z.string().default(""), warehouse: z.string().default(""), kind: z.string().default("retail"),
  items: z.array(z.object({
    product_id: z.string(), quantity: z.number(), unit_price: z.number(),
    discount_pct: z.number(), vat_rate: z.number(), description: z.string().default(""),
  })).default([]),
  discount: z.string().default("0"), shipping: z.string().default("0"), assembly: z.string().default("0"),
  delivery: z.string().default(""), due: z.string().default(""), notes: z.string().default(""),
  assembly_required: z.boolean().default(false),
  pays: z.array(z.object({ method: z.enum(["cash", "card", "transfer"]), amount: z.string() })).default([]),
  customerApproval: z.boolean().default(true), supplierApproval: z.boolean().default(true), manualProcurement: z.boolean().default(false),
});

export type SaleDraft = z.infer<typeof saleDraftSchema>;
export const saleDraftKey = (userId: string) => `ca-sale-draft:v1:${userId}`;
const emptyDraft = (): SaleDraft => saleDraftSchema.parse({});

/** Hydrate after SSR; persist each edit before navigation can unmount the form. */
export function useSaleDraft(userId: string | undefined) {
  const [draft, setDraft] = useState<SaleDraft>(emptyDraft);
  const [owner, setOwner] = useState<string>();
  const current = useRef(draft);

  useEffect(() => {
    let restored = emptyDraft();
    if (userId) {
      try {
        const raw = localStorage.getItem(saleDraftKey(userId));
        if (raw) restored = saleDraftSchema.parse(JSON.parse(raw));
      } catch {
        toast.error("Kaydedilmiş taslak okunamadı.");
      }
    }
    current.current = restored;
    setDraft(restored);
    setOwner(userId);
  }, [userId]);

  function setField<K extends keyof SaleDraft>(field: K, value: SaleDraft[K]) {
    if (!userId || owner !== userId) return;
    const next = { ...current.current, [field]: value };
    current.current = next;
    setDraft(next);
    try {
      localStorage.setItem(saleDraftKey(userId), JSON.stringify(next));
    } catch {
      toast.error("Taslak bu tarayıcıya kaydedilemedi; bu ekrandan çıkmadan belgenizi kaydedin.");
    }
  }

  function clearDraft() {
    if (!userId || owner !== userId) return;
    try {
      localStorage.removeItem(saleDraftKey(userId));
    } catch {
      toast.error("Belge kaydedildi ancak eski taslak temizlenemedi.");
    }
    const next = emptyDraft();
    current.current = next;
    setDraft(next);
  }

  return { draft, setField, clearDraft, ready: Boolean(userId && owner === userId) };
}