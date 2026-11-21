import { z } from "zod";

export function normalizePhone(value: string) {
  const compact = value.replace(/[\s()-]/g, "");
  if (/^05\d{9}$/.test(compact)) return `+9${compact}`;
  if (/^5\d{9}$/.test(compact)) return `+90${compact}`;
  if (/^905\d{9}$/.test(compact)) return `+${compact}`;
  return compact;
}
export const businessPhone = z.string().transform(normalizePhone).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "Ülke koduyla geçerli bir cep telefonu girin."));