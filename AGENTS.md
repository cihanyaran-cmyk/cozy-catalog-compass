<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Auth state lives in `src/lib/auth.tsx` (client session); app pages sit under the `_app` pathless layout which guards sign-in — keeps every module behind login.
- Roles live only in `public.user_roles` checked via `has_role`/`is_staff` in RLS; first signup becomes admin via trigger — prevents privilege escalation.
- Every business table gets an `audit_log` trigger (`log_change`) — all actions recorded per user.
- Cross-module side effects (stock, balances) must be done in DB functions/triggers, not client code — keeps data consistent.
- Procurement uses customer-linked purchase workflows for shortages in every document type; shipment atomically receives pending linked purchases through the goods-receipt function and issues only stock not already issued for that document — prevents duplicate stock and supplier debt postings.
- New sales documents, items, shortage procurement and payments use one role-checked database transaction — avoids partial documents when procurement or confirmation fails.
- External customer/supplier portals use expiring, revocable SHA-256 hashed capabilities with audience-scoped database actions; raw secrets stay in URL fragments — prevents unrelated record access and query/referrer leaks.
- Workflow notification delivery remains blocked until verified sending connections exist; never show generated portal links as sent messages — preserves truthful delivery state.
- Messaging configuration is admin-only in both server functions and RLS; saved phone numbers are preferences, never connector credentials or proof of connection — avoids exposing or fabricating WhatsApp authorization.
- Manual supplier balance corrections go only through `supplier_balance_adjustments` (insert-only, trigger updates balance, audited); AI explanations are advisory server-side reads — keeps every balance change traceable.

- Finance transfers use one role-checked database transaction and existing ledger triggers; cash-to-cash entries are excluded from cash-flow income/expense to avoid double counting.
- Transfer edit/delete controls are shared across transfer history and customer/supplier statements, linking original posting notes by exact transfer UUID to active records — prevents editing unrelated payments or audit corrections.
- Cash movement revisions use a role-checked database function with audited soft cancellation and atomic linked payment/transfer corrections; cancelled entries are excluded from operational lists to preserve balances and history.
- Document removal archives records with restore controls and revokes portal capabilities, preserving posted stock and financial history.
- Product uploads use private Storage objects with expiring signed URLs and warehouse-role upload policies to keep catalog media staff-only.
- Customer and supplier approval requirements are explicit document fields; bypassing approval never stamps a customer approval or supplier acceptance date.
- The shared new quote/order/sale form persists its draft synchronously in user-scoped browser storage, hydrates only after mount, and clears only after successful document creation — preserves unfinished work across navigation without posting stock or balances.
- Partial shipments go only through `ship_sale_items` (tracks `sale_items.shipped_qty`, receives that item's ready supplier purchase, issues only un-issued stock); deliveries of procured documents are capped by shipped quantity — avoids delivering goods not yet received.
- `sales.manual_procurement` makes shortage lines wait for per-line `order_production_line` instead of auto-converting — lets staff approve supplier orders one by one.
- Supplier purchase views render descriptions through production lines linked to their exact sale item, not by matching product IDs — preserves independent customer line notes and supplier specifications.
- Order summaries and supplier status filters use shared browser-safe helpers and paginated reads; totals follow the visible filter and exclude cancelled amounts — prevents truncated or inconsistent totals across list and ledger views.
- Personal navigation order is stored on the authenticated user's profile, hydrated before sorting, and saved through a serialized queue with a user-scoped browser cache; hidden navigation entries are retained — preserves the latest order across navigation, reloads, devices, and role-filtered menus without changing permissions.
- Posted document type changes use the role-checked `confirm_sale` function without clearing confirmation or reposting stock, ledger, payments or procurement — allows reversible classification without duplicating business transactions.
- Personnel and partner balances live only in `personnel`, `personnel_accruals` and `personnel_movements`; each movement, its cash row and the person balance are written by the role-checked `create_personnel_movement`/`cancel_personnel_movement` transactions (`/personel-takip`, `/ortaklar`) — prevents half-posted advances and debts.
- Cash rows whose `ref_type` is `personnel_payment`/`partner_payment` are read-only in the cash screen (`isPayrollCashRef`) and are corrected only from the payroll module, where balance, advance and cash row are cancelled together — keeps every cash total reconcilable.
- Partner records (`personnel.kind = 'partner'`) are admin-only in both RLS and the page guard while personnel stays behind the `accounting` role, and partner names are never written into cash movement descriptions (the cash screen is broadly readable) — keeps shareholder debt private.
- Personnel and partner cards are removed only through the role-checked `delete_personnel` function (partner → `admin`, personnel → `accounting`), which refuses while any non-cancelled accrual or movement exists and otherwise cascades cancelled rows into the audit log — keeps balances and statements traceable instead of silently dropping history.
- Customer collection and supplier payment titles and auto-descriptions come only from the shared `src/lib/finance-entry.ts` helpers (`paymentCategoryLabel`, `paymentAutoDescription`, `paymentDescriptionLabel`, `withPaymentDescription`): screens and statements show `Müşteri tahsilatı` / `Tedarikçi ödemesi`, legacy `Tahsilat` rows and `Tahsilat — X` notes are normalized on read, and a user-typed description is never overwritten — keeps both directions symmetric without rewriting posted rows or DB triggers.

## VISION.md ve Oturum Devamlılığı

- Proje kökündeki `VISION.md` bağlayıcı "Proje Anayasası ve Kurumsal Grup ERP Yol Haritası"dır; her yeni göreve başlamadan önce okunur.
- **Her görev sonunda** (kod/şema/ekran işi bittiğinde) `VISION.md` içindeki ilgili maddeler güncellenir: tamamlanan iş `[ ]` → `[x]`, yeni iş kalemleri aynı formatta eklenir.
- Aynı görevde `VISION.md` sonundaki **"Son Kaldığımız Nokta"** notu yenilenir (tamamlanan iş, açık riskler, sıradaki adım) — böylece yeni oturum kaldığı yerden devam eder.
- `VISION.md` "Temel Muhasebe ve Mimari Kurallar" maddeleri (tahakkuk/nakit ayrımı, net tutar esası, carisiz giderde yalnızca kasa, ortak gizliliği, Lovable senkronu) iş kurallarının üstündedir; aykırı çözüm uygulanmaz.
- `VISION.md` güncellemesi Lovable bloğunu etkilemez: `supabase/migrations/` ve `drizzle/` yine elle düzenlenmez, yeni şema değişiklikleri `sql/` klasörüne yazılır.

## Performans ve Ölçeklenebilirlik Kuralları

Bu kurallar on binlerce sipariş, cari ve kasa hareketiyle çalışacak şekilde kalıcıdır; yeni ekranlar ve düzenlemeler bu kurallara uymak zorundadır.

- **Sayfalama (Pagination) ve Limit:** Hiçbir liste veya tablo sorgusunda veritabanından tüm kayıtları tek seferde çekme; limitsiz `.select("*")` kullanma. Her listede sunucu taraflı sayfalama (`.range(from, to)` + `count: "exact"`, sayfa başına 50–100 kayıt) ya da zorunlu tarih aralığı filtresi uygula — aksi halde veri büyüdükçe ilk açılış ve bellek kullanımı kabul edilemez şekilde artar.
- **Sunucu Taraflı Arama ve Filtreleme:** Müşteri, tedarikçi, ürün ve hareket aramalarını tarayıcı hafızasında dizi filtrelemekle değil, doğrudan veritabanı sorgusu üzerinden yap (`.ilike(...)`, `eq/in`, gerekli toplamlar için RPC). Arama/filtre parametresi sorgu anahtarına girer, sonuç yine sayfalanır — istemciye tüm tabloyu indirip filtrelemek büyük veride hem yavaş hem eksik sonuç üretir.
- **Kod Bölme (Lazy Loading):** Sayfaları ve ağır açılır pencereleri (modallar, rapor/dışa aktarma panelleri) yalnızca tıklandığında yüklenecek şekilde kurgula (`lazy()` / dinamik `import()` + `Suspense`). İlk açılışta yalnızca o ekranın gerekli bileşenleri yüklenir — ilk açılış hızı her zaman saniyenin altında kalır.
- **Gereksiz Veri Çekmeme:** Tablolarda sadece ekranda gösterilen sütunları sorgula (`select("id,name,balance")`, `select("*")` değil); ağır raporları ve toplam hesaplarını her sayfa açılışında değil, kullanıcı "Raporu Getir" dediğinde veya ilgili sekmeye tıkladığında çalıştır. Toplam için birden çok sayfa okumak gerekiyorsa paylaşılan `readAllRows` yardımcısını kullan ve bu okumayı yalnızca talep üzerine tetikle — gereksiz okuma kotayı ve açılış süresini tüketir.

Kapsam notu: Bu kurallar okuma (SELECT) tarafını bağlar. Stok, bakiye ve belge işlemleri mevcut role-checked veritabanı fonksiyonlarından geçmeye devam eder; sayfalama hiçbir toplamı, bakiyeyi veya işlem sonucunu değiştirmez.

## Doğrulama Kuralları

- Küçük arayüz ve tek dosya düzeltmelerinde tüm projeyi derlemek (`npm run build`) yerine yalnızca ilgili birim testlerini (`npx vitest run <dosya>`) ve `npx tsc --noEmit` çalıştır; tam `npm run build` yalnızca büyük yeni modül geçişlerinde veya veritabanı/yönlendirme değişikliklerinde çalıştırılır.
- ESLint (`prettier/prettier`) bu Windows checkout'unda dokunulmayan dosyalarda da `Delete ␍` (CRLF) uyarısı verir: `.prettierrc` içinde `endOfLine` yazmadığı için depo CRLF dosyalarla denetlenemez. Bu yüzden lint sonucunda yalnızca **düzenlenen satırlardaki gerçek biçim hatalarına** (`Replace ...` / fazladan boş satır) bakılır; `eslint --fix` ile tüm dosyanın satır sonu (EOL) dönüşümü yapılmaz — aksi halde alakasız yüzlerce satır değişir. Alanlar arası doğrulama için `npx vitest run` + `npx tsc --noEmit` esastır.
