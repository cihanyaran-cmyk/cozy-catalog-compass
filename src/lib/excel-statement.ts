export function downloadFormattedExcel(filename: string, title: string, partyName: string, subtitle: string, balanceText: string, headers: string[], rows: (string | number)[][]) {
  const esc = (v: any) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const ths = headers.map((h, i) => `<th style="background:#f3f4f6;border:1px solid #d1d5db;padding:8px 10px;text-align:${i >= 2 ? "right" : "left"};font-weight:bold;">${esc(h)}</th>`).join("");
  const trs = rows.map(r => `<tr>${r.map((c, i) => { const isSub = i === 1 && String(c).startsWith("  •"); const isTot = i === 1 && String(c) === "GENEL TOPLAM"; return `<td style="border:1px solid #e5e7eb;padding:6px 10px;text-align:${i >= 2 ? "right" : "left"};${isSub ? "color:#6b7280;font-size:11px;" : ""}${isTot ? "font-weight:bold;background:#f9fafb;" : ""}">${esc(c)}</td>`; }).join("")}</tr>`).join("");
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsofft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="UTF-8"></head><body><table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:12px;width:100%;"><tr><td colspan="${headers.length}" style="font-size:11px;color:#6b7280;padding:4px 0;">CA MAĞAZA TAKİP — ${esc(title)} (${new Date().toLocaleDateString("tr-TR")})</td></tr><tr><td colspan="3" style="font-size:18px;font-weight:bold;padding:6px 0;">${esc(partyName)}</td><td colspan="2" style="font-size:16px;font-weight:bold;text-align:right;padding:6px 0;">${esc(balanceText)}</td></tr><tr><td colspan="${headers.length}" style="font-size:11px;color:#6b7280;padding-bottom:10px;">${esc(subtitle)}</td></tr><tr>${ths}</tr>${trs}</table></body></html>`;
  const blob = new Blob(["\ufeff" + html], { type: "application/vnd.ms-excel;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
