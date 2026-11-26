export type DocumentType = "quote" | "order" | "sale";

export function documentConversionTargets(type: string, archived: boolean, status: string): DocumentType[] {
  if (archived || status === "cancelled") return [];
  return (["quote", "order", "sale"] as const).filter(target => target !== type);
}