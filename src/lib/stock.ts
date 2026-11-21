/** Satış fiyatı KDV dahildir; kâr = KDV hariç satış − alış. */
export function profitOf(purchase: number | string, saleInclVat: number | string, vatRate: number | string) {
  const net = Number(saleInclVat) / (1 + Number(vatRate) / 100);
  const amount = Math.round((net - Number(purchase)) * 100) / 100;
  const margin = net > 0 ? (amount / net) * 100 : 0;
  return { amount, margin };
}

export const MOVEMENT_LABELS: Record<string, string> = {
  in: "Giriş", out: "Çıkış", transfer_in: "Transfer (giriş)", transfer_out: "Transfer (çıkış)",
  adjust: "Sayım düzeltme", sale: "Satış", return: "İade",
};
