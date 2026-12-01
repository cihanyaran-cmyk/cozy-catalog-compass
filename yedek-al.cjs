const fs = require("fs");
const readline = require("readline");
const env = {};
for (const l of fs.readFileSync(".env", "utf8").split(String.fromCharCode(10))) {
  const i = l.indexOf("=");
  if (i > 0 && !l.trim().startsWith("#")) {
    let v = l.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[l.slice(0, i).trim()] = v;
  }
}
const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY;
const ask = (q) => new Promise((r) => { const rl = readline.createInterface({input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); r(a.trim()); }); });
(async () => {
  let email = env.YEDEK_EMAIL;
  let pass = env.YEDEK_PASS;
  if (!email || !pass) {
    email = await ask("Magaza girisi E-posta: ");
    pass = await ask("Magaza girisi Sifre: ");
    if (email && pass) fs.appendFileSync(".env", "\nYEDEK_EMAIL=" + email + "\nYEDEK_PASS=" + pass + "\n");
  }
  const authR = await fetch(url + "/auth/v1/token?grant_type=password", {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: pass })
  });
  const authD = await authR.json();
  if (!authD.access_token) { console.log("GIRIS_HATA:", authD.error_description || authD.msg || authD);
process.exit(1); }
  const token = authD.access_token;
  const tables = ["customers", "suppliers", "sales", "sale_items", "purchase_orders", "purchase_items", "payments", "supplier_payments", "supplier_balance_adjustments", "customer_ledger", "transfers", "cash_accounts", "products"];
  fs.mkdirSync("yedekler", { recursive: true });
  const out = { tarih: new Date().toISOString(), tablolar: {} };
  for (const t of tables) {
    const p = new URLSearchParams({ select: "*", limit: "5000" });
    const q = url + "/rest/v1/" + t + "?" + p.toString();
    const r = await fetch(q, { headers: { apikey: key, Authorization: "Bearer " + token } });
    out.tablolar[t] = r.ok ? await r.json() : { hata: r.status };
  }
  const ad = "yedekler/yedek_" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".json";
  fs.writeFileSync(ad, JSON.stringify(out, null, 2));
  fs.writeFileSync("yedekler/son-yedek.json", JSON.stringify(out, null, 2));
  const ozet = {};
  for (const k of Object.keys(out.tablolar)) { const v = out.tablolar[k]; ozet[k] = Array.isArray(v) ? v.length : v; }
  console.log("CANLI_YEDER_TAMAM:", ad, ozet);
  const kerem = (Array.isArray(out.tablolar.suppliers) ? out.tablolar.suppliers : []).find(s => String(s.name || "").toUpperCase().includes("KEREM"));
  if (kerem) {
    console.log("KEREM_TEDARIKCI:", kerem.id, kerem.name);
    console.log("KEREM_DEKONTLAR:", (out.tablolar.supplier_balance_adjustments || []).filter(a => a.supplier_id === kerem.id));
  }
  const dogan = (Array.isArray(out.tablolar.customers) ? out.tablolar.customers : []).find(c => String(c.full_name || "").toUpperCase().includes("DOGAN") || String(c.full_name || "").toUpperCase().includes("DOĞAN"));
  if (dogan) {
    console.log("DOGAN_MUSTERI:", dogan.id, dogan.full_name);
    console.log("DOGAN_LEDGER:", (out.tablolar.customer_ledger || []).filter(l => l.customer_id === dogan.id));
  }
})();