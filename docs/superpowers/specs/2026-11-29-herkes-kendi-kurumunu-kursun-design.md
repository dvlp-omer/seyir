# Herkes kendi kurumunu kursun (self-service kurumlar)

Tarih: 29 Kasım 2026

## Amaç

Bugüne kadar Seyir tek bir kurulum gibi çalışıyordu: ilk hesap "kurulum yöneticisi"
oluyor, başkaları yalnızca onun davet listesine eklediği e-postalarla hesap açabiliyordu.
Bundan sonra:

1. **Kayıt açılabilir.** Kurulum yöneticisi Ayarlar > Erişim'den "Herkes hesap açabilsin"
   der; o zaman herkes hesap açıp kendi takımını / şirketini kurar.
2. **Her kurum kendi davetini yönetir.** Takım yöneticisi e-postayla davet eder
   (isteğe bağlı rol ve yöneticilik ile). Davetli hesap açınca ya da zaten hesabı
   varsa giriş yapınca daveti görür, "Katıl" der.
3. **Davet kodu yönetilebilir.** Yönetici kodu yeniler (eski kod geçersiz olur) ya da
   kodla katılımı kapatır.
4. **Kurumlar tam ayrıdır.** Bir kurumdaki yetki yalnızca o kurumdan gelir. Kurulum
   yöneticisi artık üye olduğu her kurumda kendiliğinden yönetici sayılmaz.

## Veritabanı (supabase/guncelleme-kurumlar.sql = schema.sql 13. bölüm)

| Parça | Ne yapar |
|---|---|
| `platform_ayarlari` (tek satır) | `kayit_acik` (varsayılan kapalı), `takim_siniri` (hesap başına en çok kaç kurum kurulur, varsayılan 20). Herkes okur, yalnızca kurulum yöneticisi değiştirir. |
| `takim_davetleri` | (takim_id, eposta) birincil anahtar; `yonetici`, `rol_idleri`. Yalnızca o takımın yöneticisi görür, ekler, siler. |
| `takimlar.kodla_katilim` | false ise `takima_katil` "KOD_KAPALI" der. Yönetici değiştirir (sütun izni + mevcut güncelleme kuralı). |
| `kayit_kapisi` | İlk hesap, kayıt açıksa herkes, `izinli_epostalar` ya da `takim_davetleri` içindeki e-posta geçer. |
| `davetlerim()` | Onaylı e-postama gelmiş, henüz üyesi olmadığım davetler (takım adıyla). |
| `daveti_kabul_et(takim)` | Üyelik açar; rolleri o takımın temel olmayan rolleriyle süzer; daveti siler. |
| `daveti_reddet(takim)` | Kendi davetimi siler. |
| `davet_kodunu_yenile(takim)` | Yalnızca yönetici; yeni rastgele kod döner. |
| `takim_siniri` tetikleyicisi | Hesap başına kurum sınırı ("TAKIM_SINIRI"); kurulum yöneticisi muaf. |
| `takim_yoneticisi_mi` | Yalnızca üyelikteki `yonetici` ya da kurucu. Göç önce kurulum yöneticisinin var olan üyeliklerine `yonetici = true` yazar; kimse yetki kaybetmez. |
| `uyelik_ayril` | Kurucu kendi kurduğu takımdan ayrılamaz (sahipsiz takım kalmasın). |

Ziyaretçiye (anon) hiçbir şey açılmaz; giriş ekranı kaydın açık olup olmadığını bilmez,
reddedilen kayıtta anlaşılır mesaj gösterir.

## Uygulama

- Giriş ekranı: "davetlidir" notu yerine "hesap aç, kendi kurumunu kur; kayıt kapalıysa
  davet gerekir".
- Karşılama: kurum türü seçimi (öğrenci takımı / şirket ekibi) ve bekleyen davetler.
- Takım ekranı: davet kodu, yöneticiye "Kodu yenile" ve "Kodla katılım açık/kapalı";
  kurucu olmayana "Ayrıl"; bekleyen davetler.
- Ayarlar > Davet et (yönetici): e-posta, yönetici, roller; bekleyen davetler.
- Ayarlar > Erişim (kurulum yöneticisi): kayıt açık/kapalı, kurum sınırı, eski davet listesi.

## Bilinen sınırlar

- Supabase'de "Confirm email" kapalıysa biri başkasının e-postasıyla hesap açıp ona
  gelen daveti alabilir. Kayıt açılacaksa e-posta onayı açık olmalı (rehberde yazıyor).
- Kurulum yöneticisi bütün profillerin e-postalarını görür (platform işletmecisi).
