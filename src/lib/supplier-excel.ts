import { downloadFormattedExcel } from "./excel-statement";
const fmt = (n: number) => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(Number(n || 0));
const dStr = (s: string) => s ? new Date(s).toLocaleDateString("tr-TR") : "";
export function exportSupplierExcel(opts: { detailed: boolean; supplierName: string; subtitle: string; supplierId: string; orders: any[]; adjustments: any[]; payments: any[]; virman: any[] }) {
  const { detailed, supplierName, subtitle, supplierId, orders, adjustments, payments, virman } = opts;
  const rows: (string | number)[][] = [];
  let ordTot = 0, adjTot = 0, payTot = 0;
  rows.push(["", "1. SİPARİŞLER", "", "", ""]);
  orders.forEach(p => {
    const t = Number(p.total || 0); ordTot += t;
    const mInfo = p.production_orders?.sales?.doc_no ? " · Müşteri siparişi #" + p.production_orders.sales.doc_no + (p.production_orders.sales.customers?.full_name ? " · " + p.production_orders.sales.customers.full_name : "") : "";
    rows.push([dStr(p.created_at), "Sipariş #" + p.doc_no + mInfo, fmt(t), "", fmt(ordTot)]);
    if (detailed) {
      const pls = p.production_orders?.production_lines ?? [];
      const pis = p.purchase_items ?? [];
      if (pls.length > 0) {
        pls.forEach((ln: any, idx: number) => {
          const pi = pis[idx]; const uc = pi ? Number(pi.unit_cost) : 0;
          const desc = [ln.specifications, ln.sale_items?.description].filter((v: any, i: number, a: any[]) => Boolean(v) && a.indexOf(v) === i).join(" ·");
          const nm = ln.sale_items?.products?.name || "Üretim";
          rows.push(["", "  • " + nm + " (" + ln.procurement_quantity + (uc > 0 ? " × " + fmt(uc) : " adet") + ")" + (desc ? " - " + desc : ""), "", "", ""]);
        });
      } else {
        pis.forEach((it: any) => rows.push(["", "  • " + (it.products?.name ?? "Ürün") + " (" + it.quantity + " × " + fmt(it.unit_cost) + ")", "", "", ""]));
      }
    }
  });
  rows.push(["", "SİDARİşLER TOPLAM", fmt(ordTot), "", fmt(ordTot)]);
  const cleanAdj = adjustments.filter((a: any) => !(a.description ?? "").includes("Virman"));
  rows.push(["", "2. BAKİYE HAREKETLERİ", "", "", ""]);
  cleanAdj.forEach((a: any) => {
    const amt = Number(a.amount || 0); const inc = a.direction === "increase";
    adjTot += inc ? amt : -amt;
    rows.push([dStr(a.created_at), a.description || "Bakiye hareketi", inc ? fmt(amt) : "", inc ? "" : fmt(amt), fmt(ordTot + adjTot)]);
  });
  rows.push(["", "BAKİYE HAREKETLERİ TOPLAM", adjTot >= 0 ? fmt(adjTot) : "", adjTot < 0 ? fmt(Math.abs(adjTot)) : "", fmt(ordTot + adjTot)]);
  const validPays = payments.filter((fy: any) => !fy.cancelled_at);
  rows.push(["", "3. ÖDEMELER VE VİRMANLAR", "", "", ""]);
  validPays.forEach((py: any) => {
    const amt = Number(py.amount || 0); payTot += amt;
    rows.push([dStr(py.created_at), py.note || "Tedarikçi Ödemesi", "", fmt(amt), fmt(ordTot + adjTot - payTot)]);
  });
  virman.forEach((v: any) => {
    const amt = Number(v.amount || 0); const isC = v.target_kind === "supplier" && v.target_id === supplierId;
    if (isC) payTot += amt; else adjTot += amt;
    rows.push([dStr(v.created_at), "Virman: " + (v.description ?? ""), isC ? "" : fmt(amt), isC ? fmt(amt) : "", fmt(ordTot + adjTot - payTot)]);
  });
  rows.push(["", "ÖDEMELER TOPLAM", "", fmt(payTot), fmt(ordTot + adjTot - payTot)]);
  const net = ordTot + adjTot - payTot;
  rows.push(["", "GENEL TOPLAM", fmt(ordTot + (adjTot > 0 ? adjTot : 0)), fmt(payTot + (adjTot < 0 ? Math.abs(adjTot) : 0)), fmt(net)]);
  const summaryLine = [subtitle, "Siparişler: " + fmt(ordTot), "Bakiye Hareketleri: " + fmt(adjTot), "Ödemeler: " + fmt(payTot)].filter(Boolean).join(" ·");
  downloadFormattedExcel((supplierName || "tedarikci") + (detailed ? "_detayli_ekstre.xls" : "_ekstre.xls"), detailed ? "Ayrıntılı Tedarikçi Ekstresi" : "Tedarikçi Cari Ekstresi", supplierName, summaryLine, "Tedarikçi alacağı: " + fmt(net), ["Tarih", "Açıklama", "Borç", "Alacak", "Bakiye"], rows);
}
