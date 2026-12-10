# Yağ Pusulası

Barkodla ya da ürün adıyla market ürünlerinin **doymuş, trans, tekli/çoklu doymamış ve toplam yağ** değerlerini gösteren, aynı kategoride daha düşük doymuş yağlı alternatifleri bulan, ürünleri yan yana karşılaştıran ve günlük doymuş yağ alımını takip eden Android uygulaması.

Veriler [Open Food Facts](https://world.openfoodfacts.org)'ten gelir (açık veritabanı, ODbL lisansı).

## Özellikler
- **Ara**: ürün adıyla arama (varsayılan olarak önce Türkiye'de satılan ürünler), barkod okutma (Google ML Kit), barkodu elle yazma
- **Ürün kartı**: 100 g ve porsiyon başına değerler, yağ bileşimi çubuğu, yağın yüzde kaçının doymuş olduğu, trans yağ uyarısı
- **Alternatifler**: aynı (en özgül) kategoride, doymuş yağı daha düşük ürünler; farkı gram ve yüzde olarak gösterir
- **Karşılaştır**: 2–4 ürün, 100 g ya da düzenlenebilir porsiyon bazında; en iyi/en kötü değerler renkli
- **Günlük**: yediklerini gramla ekle; günlük doymuş yağ hedefine göre ilerleme çubuğu ve 7 günlük grafik; CSV dışa aktarma
- **Etiketten ekle / Değerleri düzelt**: veritabanında olmayan ya da hatalı ürünler için kendi kaydın (cihazda saklanır)
- Günlük hedef: kcal × % ÷ 9 (varsayılan 2000 kcal, %6 → 13,3 g) ya da elle gram

Renk eşikleri (100 g'daki doymuş yağ, katı gıdalar için): ≤1,5 g düşük · 1,5–5 g orta · >5 g yüksek. İçecekler için 0,75 / 2,5 g.

## APK nasıl oluşur
1. GitHub'da yeni bir depo aç (ör. `yag-pusulasi`) ve bu klasörün içeriğini yükle (`node_modules` hariç).
2. **Actions** sekmesinde “Android APK” iş akışı kendiliğinden başlar (~5–8 dk).
3. Bittiğinde **Releases** bölümünde `YagPusulasi-N-debug.apk` dosyası çıkar; telefondan indirip kur.

### İmzalı sürüm (isteğe bağlı, Play Store için gerekli)
Depoda **Settings → Secrets and variables → Actions** altına şunları ekle:
- `YP_KEYSTORE_BASE64`: keystore dosyasının base64 hali (`base64 -w0 yp.keystore`)
- `YP_KEYSTORE_PASSWORD`, `YP_KEY_ALIAS`, `YP_KEY_PASSWORD`

Bunlar varsa iş akışı ayrıca imzalı `YagPusulasi-N.apk` üretir. Keystore dosyasını depoya koyma.

## Geliştirme
- Uygulamanın tamamı `www/` içinde (index.html, style.css, app.js). Değişiklikten sonra GitHub'a yüklemen yeterli; Actions `npx cap sync android` ile Android projesine kopyalar.
- `www/index.html` masaüstü tarayıcıda da açılır (barkod okutma yerine barkodu elle yazma çalışır).

## Not
Open Food Facts verileri gönüllülerce girilir; eksik ya da hatalı olabilir. Şüphede ambalajdaki etiketi esas al. Bu uygulama bir beslenme aracıdır, tedavi kararlarının yerine geçmez.
