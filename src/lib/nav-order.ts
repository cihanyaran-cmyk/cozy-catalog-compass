export const navOrderKey = (userId: string) => `nav-order:${userId}`;

export function normalizeNavOrder(value: unknown, available: readonly string[]): string[] {
  const saved = Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && available.includes(v)) : [];
  return [...new Set([...saved, ...available])];
}

export function moveNavItem(order: readonly string[], visible: readonly string[], index: number, direction: number) {
  const current = visible[index];
  const target = visible[index + direction];
  if (!current || !target) return [...order];
  const from = order.indexOf(current), to = order.indexOf(target);
  if (from < 0 || to < 0) return [...order];
  const next = [...order];
  next[from] = target;
  next[to] = current;
  return next;
}