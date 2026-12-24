# MMU KAAN Canlı Duvar Kâğıdı

[English](README.md) | **Türkçe**

Windows'ta [Lively Wallpaper](https://www.rocksdanister.com/lively/) için 3D canlı duvar kâğıdı. Türk savaş uçağı MMU KAAN, insansız uçaklar Kızılelma ve ANKA-3 ile bulutların üzerinde kol uçuşu yapar, burunları fareni takip eder. İstersen arkada jet sesi de açabilirsin.

![Uçakların burnu fareyi takip ediyor](images/tanitim.gif)

| Gün batımı | Gündüz | Gece |
|---|---|---|
| ![Gün batımı](images/gun-batimi.jpg) | ![Gündüz](images/gunduz.jpg) | ![Gece](images/gece.jpg) |

## Kurulum

1. Windows'a Lively Wallpaper'ı kur.
2. Bu deponun **Releases** bölümünden `kaan-live-wallpaper.zip` dosyasını indir.
3. Zip'i açmadan Lively penceresine sürükle.
4. Kütüphane'de **MMU KAAN** kartına tıkla.

Lively olmadan denemek için bilgisayarda [canlı demoyu](https://kaan-gul.github.io/kaan-live-wallpaper/wallpaper/) aç. Yüklenmesi birkaç saniye sürer.

## Ayarlar

Karta sağ tıkla ve **Özelleştir**'i seç. Ayarlar Lively'deki sırayla:

| Ayar | Ne yapar |
|---|---|
| Gökyüzü | Saate göre otomatik, gün batımı, gündüz veya gece |
| Uçuş hızı | Bulutların ne kadar hızlı aktığı |
| Art yakıcı | Alevin gücü. Arttıkça ses de sertleşir |
| Kol uçuşu | Kapatınca KAAN tek başına uçar |
| Uçaklar arası mesafe | Uçakların birbirine uzaklığı |
| Fare hassasiyeti | Burunların fareyi ne kadar güçlü takip ettiği |
| Süzülme miktarı | Uçakların ne kadar salındığı |
| Boyut | Uçakların boyutu |
| Yatay konum | Uçakları sola veya sağa kaydırır |
| Jet sesi | Kapalı (0) gelir, 40 civarını dene |
| Kare hızı sınırı | 30, 60 veya 144 |
| Görüntü kalitesi | Normal (en az GPU kullanımı), Yüksek veya Ultra |

Bilgisayarın zorlanıyorsa kaliteyi "Normal", kare hızı sınırını 30 yap. Lively sesi yalnızca masaüstündeyken çalacak şekilde ayarlıysa başka pencereye geçince ses kesilir.

## Kaynaktan derleme

Node.js gerekir.

```
npm ci
npm run build
```

Çıktı `wallpaper/app.js` dosyasına yazılır.

| Dosya | İçinde ne var |
|---|---|
| `src/main.js` | Sahne, kol uçuşu, fare takibi, Lively ayarları |
| `src/sky.js` | Gökyüzü ve bulutlar |
| `src/aircraft.js` | Kızılelma ve ANKA-3 modelleri |
| `src/sound.js` | Jet sesi (kodla üretilir, kayıt değildir) |

## Kaynak ve lisans

- **KAAN modeli:** ["KAAN - Milli Muharip Uçak - KAAN 3D MODEL"](https://sketchfab.com/3d-models/kaan-milli-muharip-ucak-kaan-3d-model-43fd80d277bf40aea2cac1cc4d9de46e), [Özcan Özaltın](https://sketchfab.com/ozcan_36), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Değiştirildi: iniş takımları ve harici yükler çıkarıldı, dokular yeniden sıkıştırıldı ve bir kısmı küçültüldü, kokpit camı opak yapıldı. Bkz. [THIRD_PARTY.md](wallpaper/THIRD_PARTY.md).
- **Kod:** [MIT](LICENSE). MIT lisansı KAAN modelini, logoları ve marka adlarını kapsamaz.

Bu resmî olmayan bir hayran projesidir. TUSAŞ ve Baykar ile bağlantısı yoktur. İsim ve logolar sahiplerine aittir.
