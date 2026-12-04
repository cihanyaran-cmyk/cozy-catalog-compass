# CA MAĞAZA TAKİP — Yol Haritası

Proje çok büyük olduğu için tek seferde değil, birbirine bağlı çalışan aşamalar halinde gerçek veritabanıyla geliştirilecek.

## Aşama 1 — Temel altyapı ✅ (+ Müşteri kartları)
- Lovable Cloud (PostgreSQL, giriş sistemi) etkinleştirme
- Giriş / kayıt, roller: Yönetici, Satış, Depo, Muhasebe
- Şube (mağaza) tablosu — çoklu şubeye hazır yapı
- ERP iskeleti: sabit sol menü, üst arama + kullanıcı alanı, açık/koyu tema
- Türkçe arayüz, TL ve Türkiye tarih formatı
- İşlem geçmişi (audit log) tablosu

## Aşama 2 — Ana kartlar ✅
- Müşteri kartları ve grupları
- Tedarikçi kartları
- Ürün kartları: kod, barkod, kategori, marka, varyant (renk/kumaş/ölçü), alış/satış fiyatı, KDV, görsel
- Takım ürünler (koltuk takımı vb.) ve parça bazlı stok
- Depolar ve depo bazlı stok

## Aşama 3 — Satış ve cari ✅
- Hızlı satış ekranı, teklif, sipariş, siparişten satışa dönüşüm
- İndirim, parçalı/vadeli ödeme, kapora ve kalan ödeme
- Satışta otomatik: stok düşümü + müşteri cari borcu
- Tahsilatta otomatik borç azalması, cari ekstre

## Aşama 4 — Sipariş, teslimat, depo ✅ (rezervasyon hariç)
- Sipariş durumları (Alındı → Teslim edildi / İptal), geciken uyarısı
- Parçalı teslimat, montaj, personel atama
- Depo transferi, rezervasyon, sayım ve fark raporu

## Aşama 5 — Kasa, finans, satın alma ✅
- Kasa, banka, gider, taksit ve vade hatırlatmaları
- Alış siparişi, mal kabul, alış faturası, tedarikçi borcu

## Aşama 6 — Dashboard, raporlar, servis ✅
- Grafikli ana ekran (ciro, kâr, stok değeri, alacak/borç, en çok satanlar, en iyi personel)
- Excel/PDF dışa aktarma, A4 ve termal çıktı
- İade/değişim, garanti ve servis kayıtları

## Teknik notlar
- Kritik iş kuralları (stok, cari bakiye) veritabanı fonksiyonları ve tetikleyicilerle atomik işlenir
- Tüm tablolarda RLS + rol kontrolü, şube kimliği (branch_id)
- Her aşama sonunda testler ve tarayıcıda uçtan uca kontrol

## Teklif → üretim → teslimat iletişimi
- [x] Yönetici panelinde cep telefonu kaydı ve gerçek WhatsApp bağlantı kontrolü; numara yazarak Meta bağlantısı kurmak desteklenmiyor, Lovable bağlantı onayı bekleniyor
- [x] Müşteri teklif onayı, ürün bazlı değiştirilebilir tedarikçi ve otomatik alış siparişi
- [x] Tedarikçi onay / ret / ürün hazır ekranı; siparişler ve mal kabulde cari işleme
- [x] Müşteri sevkiyat onayı, mesajlaşma ve teslimden 7 gün sonra memnuniyet anketi
- [ ] Termin tarihinden 5 gün önce hatırlatma ve otomatik e-posta / WhatsApp gönderimi — alan adı doğrulaması ve WhatsApp bağlantısı bekleniyor
- [x] Mağaza bildirim adresi: mobiliyum@calitelli.com

## Yeni işletme menüleri
- [x] İsteğe bağlı müşteri / tedarikçi onayı
- [x] Kasa, banka, müşteri ve tedarikçi arası virman
- [x] Cari ekranlarında güvenli belge silme / arşivleme
- [x] Ürün resmi yükleme
- [x] Aktif / pasif müşteri ve tedarikçi
- [x] Tedarikçi sipariş onay filtreleri
- [x] Tarih aralıklı gelir / gider raporu

## Kasa ve finans ayrımı
- [x] Banka, kasa, çek/senet ve giriş/çıkış başlıkları
- [x] Hareket düzenleme ve silmede bakiye tutarlılığı
- [x] Giderlerde tedarikçi ve yeni gider başlıkları

## Stok eksiği ve müşteri sevkiyatı
- [x] Teklif, sipariş ve satışta eksik stok için müşteriyle bağlantılı tedarikçi siparişi
- [x] Sevkiyatta ilgili bekleyen alışın tek seferlik mal kabulü ve cari işlemesi
- [x] Stok, cari ve belge türleri için test ve giriş yapılarak kontrol

## Satış taslağı
- [x] Teklif, sipariş ve satış girişinde ürünlerin ve bilgilerin menüler arası korunması; test ve oturumlu kontrol

## Ürün formu varsayılanları
- [x] Alış fiyatından otomatik satış fiyatı: varsayılan %65 kâr (değiştirilebilir), kuruşsuz tam sayı
- [x] Yeni üründe varsayılan KDV %0

## Ürün açıklamaları
- [x] Teklif / satış ürünlerinde belirgin açıklama alanı ve tedarikçi siparişlerinde ürün bazlı gösterim
- [x] Açıklamanın kaydı ve tedarikçide görünmesi için test ve oturumlu kontrol
- [x] Onaylı siparişi teslime kadar düzenleme

## Sipariş toplamları ve tedarikçi süzme
- [x] Satın alma, satış, müşteri ve tedarikçi listelerinde görünen siparişlerin toplamları
- [x] Müşteri / tedarikçi cari ekranlarında belge toplamları
- [x] Tedarikçi siparişlerinde bekleyen, hazır ve onay bekleyen filtreleri ile tutar toplamları
- [x] Testler ve geçici satış hesabıyla gerçek siparişler üzerinde oturumlu ekran kontrolü

## Menü sırasının korunması
- [x] Kişisel menü sırasını hesapta saklama ve eski tarayıcı sırasını aktarma
- [x] Hızlı taşımalarda son sırayı, masaüstü ve telefonda aynı menüyü koruma
- [x] Yenileme, sayfalar arası geçiş ve yeni tarayıcı oturumunda kontrol

## Belge türünü geri değiştirme
- [x] Satıştan siparişe / teklife ve siparişten teklife dönüş; mevcut stok, tahsilat ve tedarik kayıtlarını koruma
- [x] Tekrar ileri dönüşte mükerrer kayıt oluşmadığını test ve geçici satış kullanıcısıyla oturumlu ekran kontrolüyle doğrulama

## Cari virman düğmeleri
- [x] Virman geçmişi ve müşteri/tedarikçi cari satırlarında ortak düzenleme ve silme düğmeleri; dar ekranda test hesabıyla pencere ve silme onayı kontrolü (mevcut kayıtlar değiştirilmedi)

## Personel ve ortak takibi (hakediş, avans, borç)
- [x] Personel ve ortak kartları; maaş, fazla mesai, prim, huzur hakkı ve kâr payı tahakkukları (`/personel-takip`, `/ortaklar`)
- [x] Ödeme, avans, kesinti, borç ve tahsilat hareketleri; kasa/banka hesabına tek veritabanı işleminde yansıma
- [x] Kişi ekstresi: devreden bakiye, yürüyen bakiye, tarih aralığı ve iptal edilen kayıtların gizlenmesi
- [x] Aynı dönem ve tür için mükerrer tahakkuk uyarısı, kuruş altı tutar reddi
- [x] Kasa ekranında personel/ortak satırlarının kilitlenmesi; düzeltme yalnızca modülden iptal + yeniden giriş
- [x] Yetki: personel takibi muhasebe rolü, ortaklar yalnızca yönetici; rota ve ekran korumaları birim testleriyle doğrulandı
- [ ] Gerçek veritabanında `sql/personel-ortak-takip.sql` betiğinin çalıştırılıp oturumlu uçtan uca kontrol edilmesi (Supabase SQL Editor)
