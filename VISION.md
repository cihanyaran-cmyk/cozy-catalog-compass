# VISION.md — Proje Anayasası ve Kurumsal Grup ERP Yol Haritası

Bu dosya projenin **kalıcı anayasasıdır**. Her yeni görev, ekran veya şema değişikliği buradaki muhasebe ve mimari kurallara uymak zorundadır. Kurallar `roadmap.md` ile çelişirse bu dosya esastır; Lovable'ın yönettiği alanlarda (`supabase/migrations/`, `drizzle/`) ise `AGENTS.md` içindeki Lovable kuralları üstündür.

Amaç: CA Mağaza Takip'i tek mağaza ön muhasebesinden **çok şirketli kurumsal grup ERP** ve **ulusal marka** yapısına, veri ve bakiye tutarlılığını hiç bozmadan taşımak.

---

## 1. Temel Muhasebe ve Mimari Kurallar (Anayasa)

> Bu maddeler tartışmaya kapalıdır. Yeni özellikler bu maddelere göre tasarlanır; aykırı çözüm kabul edilmez.

### 1.1 Tahakkuk ile nakit hareketi kesin ayrıştırılır (çift sayım yok)
- **Tahakkuk katmanı:** fatura / fiş / maliyet / gider kaydı. Cari borç-alacak, kâr-zarar ve maliyet burada oluşur.
- **Nakit katmanı:** kasa ve banka hareketi. Yalnızca gerçek para giriş-çıkışı burada yazılır.
- Aynı işlem **hem tahakkuk hem nakit** olarak iki kez gelir/gider sayılmaz. Tahakkuk kaydı ödeme yapıldığında "kapandı" bilgisini taşır, nakit defterine ikinci kez gelir yazmaz.
- Cari hareket ile kasa/banka hareketi arasındaki bağ, işlem içi referans alanıyla (`ref_type` / `ref_id`) kurulur; serbest metin eşleştirmesi yapılmaz.
- Bakiye, stok ve cari etkileri **yalnızca rol kontrollü veritabanı fonksiyonu/trigger** içinde yazılır; istemci kodunda bakiye hesaplanıp kaydedilmez.

### 1.2 Net tutar esası
- Kâr/zarar, ciro, cari bakiye ve raporlarda **ham ara toplam değil, iskonto düşülmüş net tutar** esastır.
- İskonto, vade farkı ve KDV ayrı alanlarda tutulur; hiçbir toplamda çift uygulanmaz veya atlanmaz.
- Liste ve ekstre toplamları görünen filtreye göre hesaplanır; iptal edilmiş belgeler toplamlardan düşürülür.

### 1.3 Gider ödeme kanalları
- **Carisiz (cari seçilmemiş) giderde banka havalesi yapılamaz.** Ödeme yalnızca **Kasa** üzerinden yapılabilir; banka seçeneği arayüzde ve veritabanı kontrolünde reddedilir.
- **Carili giderde** iki akış geçerlidir:
  1. **Vadeli (cariye işle):** yalnızca tahakkuk oluşur, cari borç artar, nakit defterine kayıt düşmez; ödeme sonradan cari tahsilat/ödeme hareketiyle yapılır.
  2. **Banka/Kasa ödemeli:** tahakkuk ile birlikte seçilen kasa veya banka hesabından tek işlemde nakit çıkışı yazılır.
- Gider kaydı tek yol üzerinden yazılır: `src/lib/expense-post.ts` içindeki `expensePostPlan` + `runExpensePost` (Kasa & Finans ekranı `saveExpense` ve Masraf Raporu araç çubuğundaki **“+ Yeni Gider Ekle”** aynı planı kullanır). Sıra **önce tahakkuk, sonra mahsuplaşma**dır: tedarikçide `supplier_balance_adjustments` + `supplier_payments`, müşteride hesapsız `payments` + `post_finance_transfer(kasa → müşteri)`.
- **Gider raporu her gideri tek kaynaktan sayar:** mahsuplaşma kayıtlarının başlığı `Tedarikçi ödemesi` / `Virman` (ve `ref_type` = `supplier_payment` / `virman*`) olduğu için gider sayılmaz; raporda yalnızca tahakkuk (carili gider) ya da doğrudan kasa çıkışı (carisiz gider) listelenir ve toplanır.
- Gider fişi düzenleme/silmede bakiye ve nakit hareketi birlikte düzeltilir; yarım kalmış kayıt oluşmaz. Cari kayıt metinleri veritabanı kısıtına (3–500 karakter) uydurulur, tutarlar iki ondalığa yuvarlanır; tarih düzeltmesi başarısız olsa bile kayıt korunur ve kullanıcı uyarı görür.

### 1.3.1 Cari ekranındaki “Finansal İşlem Ekle” tek yol kuralı
- Müşteri cari ekstresindeki hızlı işlem penceresi (`CustomerFinanceEntryButton`) **Giriş / Tahsilat** ve ekranda **Müşteri tahsilatı** adıyla görünen `Tahsilat` başlığıyla açılır; kilitli cari her modda korunur (gider yazarken de aynı müşteriye tahakkuk eder).
- **Tahsilat** yalnızca `payments` insert'iyle yazılır (`account_id` dolu); kasa satırını `payment_to_cash` trigger'ı “Tahsilat” başlığıyla aynı hesaba ekler. Kasa satırını istemciden ayrıca yazmak çift sayımdır, yasaktır.
- **İade (çıkış)** tek `post_finance_transfer` çağrısıdır (`cash` → `customer`); kasa ve cari aynı işlemde güncellenir.
- **Gider** `expensePostPlan` + `runExpensePost` ile yazılır; kilitli müşteri `customer_id` olarak korunur.
- Mod değişimi (`modeSwitchValues`) cari bağlantısını korur, cari başlığını gider başlığı olarak taşımaz: giriş/çıkış ↔ gider geçişinde başlık yeniden çözülür (`Tahsilat` / `Müşteri İadesi` / `Tedarikçi ödemesi` ya da nötr `Diğer`), yalnızca dekont seçimi cariyi temizler.
- “Tahsilatı Düzenle” penceresi hesap / tarih / tutar / açıklamayı gerçek kayıttan ön doldurur; cari kaydına bağlanmamış eski kasa satırı (`ref_type` boş, `payments.account_id` boş) aynı tutar + aynı zaman damgasıyla tanınır ve düzeltmede `revise_cash_movement` ile iptal edilir. Yetkisiz kullanıcı bu kayıtları düzeltemez (kasa bakiyesi ile tahsilat kopmasın).
- Tarih düzeltmesi `set_payment_entry_date` ile değil, tutarla birlikte tek `revise_payment` çağrısıyla yazılır: eski fonksiyon yalnızca kaydı oluşturan kullanıcıya izin verdiği için başka kullanıcının girdiği tahsilatta tarih değişmiyordu. Gün değişmediyse yalnızca `revise_cash_movement` çağrılır (çift yazım yok).
- **Başlık ve otomatik açıklama standardı:** müşteri tahsilatı ile tedarikçi ödemesi simetriktir — başlık ekranda `Müşteri tahsilatı` / `Tedarikçi ödemesi`, otomatik açıklama `Müşteri tahsilatı — [Ad]` / `Tedarikçi ödemesi — [Ad]`. Metin tek yerden üretilir (`src/lib/finance-entry.ts`: `paymentCategoryLabel`, `paymentAutoDescription`, `paymentDescriptionLabel`, `withPaymentDescription`); veritabanı eski `Tahsilat` başlığını yazmaya devam eder, eski `Tahsilat — X` / `Ödeme — Y` açıklamaları okunurken standart ada çevrilir ve kullanıcının serbest açıklaması (`Elden tahsilat`) korunur.

### 1.4 Ortak ödemeleri ve şirket bazlı gizlilik
- Ortaklara ait borç, alacak, kâr payı ve ödemeler **yalnızca yönetici** tarafından görülür.
- Gizlilik iki katmanda korunur: **RLS politikaları** + sayfa/rota rol koruması. Yalnızca arayüzü gizlemek yeterli sayılmaz.
- Ortak isimleri, geniş okunabilirliği olan kasa ekranı açıklamalarına yazılmaz; kasa satırları modülden düzeltilir.
- Çok şirketli yapıya geçildiğinde bu ayrım şirket bazına genişler: bir şirketin verisi, o şirkete yetkili olmayan rol ve kullanıcıya hiçbir sorguda dönmez.

### 1.5 Lovable senkronu korunur
- `supabase/migrations/` ve `drizzle/` **elle düzenlenmez** (Lovable yönetir).
- Yeni şema değişiklikleri, fonksiyonlar ve politikalar proje kökündeki **`sql/`** klasörüne anlamlı isimli bir `.sql` dosyası olarak yazılır (mevcut örnekler: `sql/finance-expense-admin.sql`, `sql/personel-ortak-takip.sql`) ve Supabase SQL Editor'de çalıştırılır.
- Yayınlanmış git geçmişi yeniden yazılmaz (force push, rebase/amend/squash yok); bağlı dal her zaman çalışır durumda bırakılır.

---

## 2. Tamamlanan Modüller ([x] işaretli)

- [x] **Ön Muhasebe Çekirdeği:** 3 sütunlu Kasa / Banka / Ekstre defteri (Giren | Çıkan | Yürüyen Bakiye + Devreden Bakiye + kronolojik sıra), Virman, Kasa/Banka Dekontu.
- [x] **Carili & Peşin Gider (Masraf) Tahakkuk Sistemi** ve **İşletme Giderleri (Masraf) Raporu** (fiş bazlı düzenle/sil destekli).
- [x] **Masraf Raporundan Hızlı Gider Girişi:** rapor araç çubuğundaki **“+ Yeni Gider Ekle”** düğmesi (yalnızca `accounting` rolü) kasa / banka çıkışını ve cari tahakkuk + mahsuplaşmayı tek akışta yazar; rapor toplamı gideri bir kez sayar.
- [x] **Personel Takibi** (`/personel-takip`) ve **Yönetici Gizli Ortaklar** (`/ortaklar`) modülü.
- [x] **Yönetici Bilanço & 2 Katmanlı Kâr/Zarar Kokpiti** (Gerçekleşen Kâr + Bekleyen Sipariş Kâr Projeksiyonu + Varlık/Borç Bilançosu) ve Dönem Satış/Alacak Özeti.
- [x] **Tedarikçi Toplam Borç** ve **Müşteri Net Sipariş/Ödeme Fark** özetleri.
- [x] **Cari Ekstresinden Hızlı Finansal İşlem:** müşteri cari ekranındaki “Hareket ekle” penceresi varsayılan **Giriş / Tahsilat** açılır; tahsilat `payments` + `payment_to_cash` ile kasa bakiyesine yansır, iade tek `post_finance_transfer` çağrısıdır, gider `expensePostPlan` ile aynı müşteriye tahakkuk eder. Aynı ekrandaki **“Tahsilatı Düzenle”** hesap / tarih / tutar / açıklamayı ön doldurur ve eski (cariye bağlanmamış) kasa satırını da iptal ederek bakiyeyi düzeltir.
- [x] **Cari Hareketi Metin Standardı (tahsilat ↔ tedarikçi ödemesi):** başlık ekranda `Müşteri tahsilatı` / `Tedarikçi ödemesi`, otomatik açıklama `Müşteri tahsilatı — [Ad]` / `Tedarikçi ödemesi — [Ad]`. Kasa & Finans, cari ekstresi hızlı işlem penceresi, “Tahsilatı Düzenle” ve hesap ekstresi aynı `finance-entry` yardımcılarını kullanır; eski `Tahsilat` / `Tahsilat — X` kayıtları okunurken standart ada çevrilir (veritabanı yazımı değişmez), kullanıcının elle yazdığı açıklama korunur.

---

## 3. Sıradaki Kurumsal ERP & Ulusal Marka Yol Haritası ([ ] işaretli)

- [ ] **Aşama 2 — Çok Şirketli Grup & Üretim Ortaklıkları (Multi-Company)**
  Ana marka ve ortak olunan üretim şirketleri (İskelet, Döşeme, Cila vb.) için `companies` yapısı; hisse oranı (%); üst menü şirket seçici; şirket bazlı ve hisse paylı konsolide grup bilançosu; şirketler arası ticaret (inter-company).

- [ ] **Aşama 3 — Mobilya Üretim & MRP (Malzeme İhtiyaç Planlaması)**
  Ürün ağaçları / reçeteler (BOM — iskelet, sünger dansite/m³, kumaş metre + fire, ayak, cila, işçilik); hammadde stok düşümü; eksik malzeme için otomatik satın alma talebi; atölye istasyon takibi; gerçek reçete maliyeti.

- [ ] **Aşama 4 — Ulusal Bayilik (B2B) & Çoklu Fiyat Listesi**
  Perakende Mağaza, Bayi Toptan (B2B) ve E-Ticaret fiyat katmanları; bayi kredi/teminat limiti; bayi sipariş portalı; sevkiyat ve kurulum planlama.

- [ ] **Aşama 5 — E-Ticaret Entegrasyonu & Satış Sonrası Hizmet (SSH / Garanti)**
  Web/pazaryeri sipariş akışı; stok rezervasyonu; barkod/sipariş numaralı garanti ve yedek parça servis takibi.

---

## 4. Oturum Devamlılığı Kuralı

- Her büyük özellik tamamlandığında bu dosyadaki **ilgili kutucuk `[x]` olarak güncellenir** (yeni iş kalemleri aynı formatta eklenir).
- Aynı görevde en alttaki **"Son Kaldığımız Nokta"** notu yenilenir: tamamlanan iş, açık kalan riskler ve sıradaki adım yazılır.
- Yeni bir özellik başlatılmadan önce bu dosya okunur; özellik "1. Temel Muhasebe ve Mimari Kurallar" maddelerine aykırı tasarlanamaz.
- `AGENTS.md` içindeki `VISION.md ve Oturum Devamlılığı` bölümü bu kuralı bağlayıcı hale getirir.

---

## Son Kaldığımız Nokta

**Tarih:** 5 Aralık 2026

- **Tamamlanan:** Ön muhasebe çekirdeği (kasa/banka/ekstre, virman, dekont), carili & peşin gider tahakkuku ve masraf raporu, personel takibi + yönetici gizli ortaklar, yönetici bilanço & 2 katmanlı kâr/zarar kokpiti, tedarikçi toplam borç / müşteri net fark özetleri.
- **Bu oturumda tamamlanan (cari finans akışı):** Müşteri cari ekranındaki finans penceresi `CustomerFinanceEntryButton` ile yeniden yazıldı — varsayılan **Giriş / Tahsilat**, başlık **Tahsilat**, kilitli müşteri. Tahsilat artık `payments` insert'i (+`account_id`) ile yazılıyor, kasa satırını `payment_to_cash` trigger'ı oluşturuyor; böylece eski akıştaki “kasa bakiyesi güncellenmiyor, sonradan düzeltilemiyor” hatası kapandı. İade tek `post_finance_transfer` (cash → customer), gider `expensePostPlan`/`runExpensePost` ve kilitli `customer_id` ile yazılıyor. Mod değişimi `modeSwitchValues` (finance-entry) yardımcısına taşındı: cari korunur, giriş/çıkış ↔ gider geçişinde başlık yeniden çözülür (gidere geçerken `Tahsilat` başlığı taşınmaz). “Tahsilatı Düzenle” (`PaymentEditButton`) hesap/tarih/tutar/açıklamayı `paymentEditValues` ile ön dolduruyor; cari kaydına bağlanmamış eski kasa satırı `isLegacyPaymentCashRow` ile tanınıp `revise_cash_movement(_cancel)` ile iptal ediliyor, yetkisiz kullanıcıya `paymentEditBlocker` ile kilitleniyor. Tarih `set_payment_entry_date` yerine tutarla birlikte `revise_payment` ile taşınıyor (`paymentDateChanged`), böylece başka kullanıcının girdiği tahsilatta da gün düzeltilebiliyor. Testler: `src/lib/payment-edit.test.ts` (21 test, tarih/ilk hâl karşılaştırmaları dahil), `finance-entry.test.ts` +8 mod değişimi testi, yeni `src/test/payment-edit-button.test.tsx` (4 test: ön dolum, `revise_cash_movement`, gün değişiminde `revise_payment`, eski bağlantısız satırın iptali) ve `src/test/customer-finance-entry.test.tsx` (3 test: varsayılan Giriş/Tahsilat, tahsilatın `payments` ile yazılması, gidere geçişte kilitli carinin korunması).
- **Bu oturumda tamamlanan (masraf raporu):** Masraf Raporu araç çubuğuna **“+ Yeni Gider Ekle”** eklendi (`ExpenseEntryButton`). Gider yazımı tek yardımcıya taşındı: `src/lib/expense-post.ts` (`expensePostPlan` / `expensePostMessage` / `runExpensePost`); Kasa & Finans `saveExpense` de aynı planı kullanıyor. Carili giderde sıra tahakkuk → mahsuplaşma (tedarikçi `supplier_balance_adjustments` + `supplier_payments`; müşteri hesapsız `payments` + `post_finance_transfer`) ve mahsuplaşma başlıkları (`Tedarikçi ödemesi` / `Virman`) gider sayılmadığı için rapor toplamı çift saymıyor. Kısa/uzun açıklama 3–500 karaktere uyduruluyor, tutar iki ondalığa yuvarlanıyor, tarih düzeltmesi başarısız olsa da kayıt korunup uyarı gösteriliyor. Testler: `src/lib/expense-post.test.ts` (13 test) + `src/test/expense-report-page.test.tsx` (düğme görünürlüğü ve kilitli gider penceresi); toplam paket 301 test geçiyor, `tsc --noEmit` ve üretim derlemesi temiz.
- **Bu oturumda tamamlanan (cari hareketi metin standardı):** Müşteri tahsilatı ve tedarikçi ödemesi başlık / açıklamaları simetrikleştirildi. Standart `src/lib/finance-entry.ts` içinde toplandı: `COLLECTION_CATEGORY_LABEL` (`Müşteri tahsilatı`), `isCollectionCategory`, `paymentCategoryLabel`, `isPaymentCategory`, `paymentAutoDescription` (`Müşteri tahsilatı — ABC Mobilya`), `paymentDescriptionLabel` (eski `Tahsilat — X` / `Ödeme — Y` metnini standarda çevirir) ve `withPaymentDescription` (cari/mod değişiminde yalnızca boş ya da önceki otomatik metni yeniler). Kasa & Finans (`CashWorkspace`), cari ekstresi hızlı işlem penceresi (`CustomerFinanceEntryButton`), “Tahsilatı Düzenle” (`PaymentEditButton` + `payment-edit`) ve hesap ekstresi (`account-statement`) bu yardımcıları kullanıyor; başlık ekranda `Müşteri tahsilatı`, boş açıklama standart metin olarak yazılıyor, kullanıcının elle yazdığı açıklama (`Elden tahsilat`) korunuyor. Testler: `finance-entry.test.ts` +9 standart testi (eski `Tahsilat — X` ve yalnız `Tahsilat` açıklamasının cari değişiminde yenilenmesi dahil), `account-statement.test.ts` +1 çevirim testi, `customer-finance-entry.test.tsx` +1 (standart metnin kaydedilmesi), `payment-edit-button.test.tsx` +1 (eski açıklamanın çevrilip kaydedilmesi); ilgili 5 dosyada 101 test geçiyor, `npx tsc --noEmit` temiz.
- **Açık risk (metin standardı):** `payment_to_cash` ve `apply_supplier_payment` trigger'ları veritabanında hâlâ `Tahsilat` başlığını ve eski açıklama metnini yazıyor; standart ad okuma anında (`paymentCategoryLabel` / `paymentDescriptionLabel`) uygulanıyor. Trigger'ların standarda çekilmesi Lovable üzerinden yapılacak bir şema değişikliğidir ve `sql/` klasörüne yazılmalıdır — bu oturumda `supabase/migrations/` ve `drizzle/` dosyalarına dokunulmadı.
- **Doğrulama (metin standardı):** `npx vitest run` ile ilgili 5 dosya (**101 test**) geçiyor (`finance-entry` 60, `payment-edit` 21, `account-statement` 11, `payment-edit-button` 5, `customer-finance-entry` 4); `npx tsc --noEmit` çıktısız (temiz). Değişen dosyalarda ESLint'te yalnızca `Delete ␍` (CRLF) uyarıları kaldı: `.prettierrc` içinde `endOfLine` belirtilmediği için Windows checkout'unda CRLF olan **tüm** dosyalar (dokunulmayan `src/lib/dekont.ts`, `src/lib/utils.ts` dahil) aynı uyarıyı veriyor; düzenlenen satırlarda gerçek biçim hatası bırakılmadı ve dosya sonu dönüşümü (`eslint --fix` ile EOL değişimi) yapılmadı.
- **Mevcut aşama:** Proje **gerçek veri girişi ve saha testi** aşamasında — ürün, cari, kasa/banka ve belge kayıtları gerçek işletme verisiyle giriliyor; yeni modül açmadan önce mevcut ekranlar saha kullanımında doğrulanıyor, tespit edilen hata ve eksikler öncelikli düzeltiliyor.
- **Doküman güncellemesi:** `AGENTS.md` içine **Doğrulama Kuralları** bölümü eklendi — küçük arayüz/tek dosya düzeltmelerinde tam `npm run build` yerine yalnızca ilgili birim testleri (`npx vitest run <dosya>`) ve `npx tsc --noEmit` çalıştırılır; tam derleme yalnızca büyük yeni modül geçişlerinde veya veritabanı/yönlendirme değişikliklerinde alınır.
- **Açık doğrulama:** `sql/personel-ortak-takip.sql` betiğinin gerçek veritabanında (Supabase SQL Editor) çalıştırılıp oturumlu uçtan uca kontrol edilmesi; ayrıca yeni gider akışının gerçek oturumda `accounting` rolüyle (RLS: `supplier_balance_adjustments` insert `created_by = auth.uid()` varsayılanı, `supplier_payments` / `payments` / `cash_movements` insert politikaları ve `post_finance_transfer` yetkisi) uçtan uca denenmesi.
- **Sıradaki adım:** **Aşama 2 — Çok Şirketli Grup & Üretim Ortaklıkları**. İlk iş kalemi `companies` yapısı (şirket adı, hisse oranı %, varsayılan şirket) ve mevcut tabloların `company_id` ile şirket bazına bağlanması; gizlilik RLS + rol korumasıyla kurulacak, şema değişikliği `sql/` klasörüne yazılacak.
