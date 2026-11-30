export function downloadFormattedExcel(filename: string, title: string, partyName: string, subtitle: string, balanceText: string, headers: string[], rows: (string | number)[][]) {
  const esc = (v: any) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const ths = headers.map((h, i) => `<th style="background:#1e293b;color:#ffffff;border:1px solid #1e293b;padding:8px 10px;text-align:${i >= 2 ? "right" : "left"};font-weight:bold;">${esc(h)}</th>`).join("");
  const trs = rows.map(r => {
    const label = String(r[1] ?? "");
    const isSection = /^[1-9].\s/.test(label);
    const isTotal = /TOPLAM/.test(label);
    const rowBg = isSection ? "background:#e28f0;font-weight:bold;color:#0f172a;" : isTotal ? "background:#f1f599;font-weight:bold;color:#0f172a;" : "";
    return `<tr style="${rowBg}">${r.map((c, i) => {
      const isSub = i === 1 && String(c).startsWith("  •");
      const border = isTotal ? "border-top:2px solid #64748b;border-bottom:2px solid #64748b;border-left:1px solid #cbd5e1;border-right:1px solid #cbd5e1;" : isSection ? "border-top:2px solid #94a3b8;border-bottom:1px solid #94a3b8;border-left:1px solid #cbd5e1;border-right:1px solid #cbd5e1;" : "border:1px solid #e5e7eb;";
      return `<td style="${border}padding:7px 10px;text-align:${i >= 2 ? "right" : "left"};${isSub ? "color:#64748b;font-size:11px;" : ""}">${esc(c)}</td>`;
    }).join("")}</tr>`;
  }).join("");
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
