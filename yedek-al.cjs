const fs=require('fs');
const envFile=fs.readdirSync('.').find(f=>f.startsWith('.env'));
const env={};
if(envFile)for(const l of fs.readFileSync(envFile,'utf8').split(/\r\n/g)){const i=l.indexOf('=');if(i>0)env[l.slice(0,i).trim()]=l.slice(i+1).trim().replace(/^["']|["']$/g,'');}
const url=env.VITE_SUPABASE_URL||env.SUPABASE_URL;
const key=env.SUPABASE_SERVICE_ROLE_KEY||env.VITE_SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_ANON_KEY;
const tables=['customers','suppliers','sales','sale_items','purchase_orders','purchase_items','payments','supplier_payments','supplier_balance_adjustments','customer_ledger','transfers','cash_accounts','products'];
(async()=>{fs.mkdirSync('yedekler',{recursive:true});const out={tarih:new Date().toISOString(),tablolar:{}};for(const t of tables){const p=new URLSearchParams({'select':'*','limit':'5000'});const r=await fetch(url+'/rest/v1/'+t+'?'+p.toString(),{headers:{Apikey:key,Authorization:'Bearer '+key}});out.tablolar[t]=r.ok?await r.json():{hata:r.status};}const ad='yedekler/yedek_'+new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')+'.json';fs.writeFileSync(ad,JSON.stringify(out,null,2));fs.writeFileSync('yedekler/son-yedek.json',JSON.stringify(out,null,2));const c={};for(const [k,v] of Object.entries(out.tablolar))c[k]=Array.isArray(v)?v.length:v;console.log('CANLI_YEDER_TAMAM:',ad,c);})();