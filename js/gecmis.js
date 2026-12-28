/* ==========================================================================
   İŞLEM GEÇMİŞİ (saf mantık, testli: testler/gecmis.test.js)
   Satırları veritabanı yazar (supabase/schema.sql > 14. bölüm, tetikleyici);
   uygulama yalnızca okur (islem_gecmisi_listele) ve silineni geri alır (geri_al).
   Bu dosya satırı okunur cümleye çevirir ve günlere göre gruplar.
   Kurum türüne göre değişen sözcükler (Üye / Çalışan, Sponsor / Müşteri) dışarıdan
   "s" fonksiyonuyla verilir (js/kurum.js > soz); böylece burası saf kalır.
   ========================================================================== */

// Tablo -> listede görünen tekil ad. Fonksiyon olanlar kurum türüne göre değişir.
const GECMIS_TABLO_ADLARI = {
  uyeler: (s) => s("uye"),
  gorevler: "Görev",
  son_tarihler: "Son tarih",
  toplantilar: "Toplantı",
  etkinlikler: "Etkinlik",
  tutanaklar: "Tutanak",
  kisiler: "Kişi",
  sablonlar: "Mesaj şablonu",
  kampanyalar: "Gönderim listesi",
  paydaslar: (s) => s("paydas"),
  butce_kalemleri: "Bütçe kalemi",
  malzemeler: (s) => buyukHarfle(s("malzeme_kucuk")),
  projeler: "Proje",
  talepler: "Talep",
  proje_butceleri: "Proje bütçesi",
  izin_gunleri: "İzin",
  takim_rolleri: "Rol",
};

const GECMIS_ISLEMLERI = [
  { deger: "ekle", etiket: "Eklendi" },
  { deger: "guncelle", etiket: "Değiştirildi" },
  { deger: "sil", etiket: "Silindi" },
];

// Değişen alanların okunur adları (bilinmeyen alan: alt çizgi boşluk olur)
const GECMIS_ALAN_ADLARI = {
  baslik: "başlık", ad: "ad", aciklama: "açıklama", durum: "durum", sorumlu_id: "sorumlu", oncelik: "öncelik", tekrar: "tekrar", kontrol_listesi: "kontrol listesi", bitis_tarihi: "bitiş tarihi",
  toplanti_id: "toplantı", proje_id: "proje", tarih: "tarih", saat: "saat", yer: "yer", tur: "tür", tamamlandi: "tamamlandı",
  katilimci_idler: "katılımcılar", katilimci_sayisi: "katılımcı sayısı", gundem: "gündem", kararlar: "kararlar", notlar: "notlar",
  yazan_id: "yazan", telefon: "telefon", ilk_ad: "ilk ad", etiket: "etiket", metin: "metin", mesaj: "mesaj", alicilar: "alıcılar",
  asama: "aşama", tutar: "tutar", ilgili: "ilgili kişi", iletisim: "iletişim", sonraki_adim: "sonraki adım", sonraki_tarih: "sonraki tarih",
  kategori: "kategori", odeyen: "ödeyen", paydas_id: "sponsor / müşteri", malzeme_id: "malzeme", adet: "adet", birim_fiyat: "birim fiyat",
  tedarikci: "tedarikçi", konum: "konum", siparis_tarihi: "sipariş tarihi", beklenen_tarih: "beklenen tarih", baslangic: "başlangıç",
  bitis: "teslim tarihi", rol: "rol", yetkiler: "yetkiler", numara: "numara", katilimcilar: "katılımcılar", toplanti_tarihi: "toplantı tarihi",
  gerekli_tarih: "gerekli tarih", karar_notu: "karar notu", karar_veren_ad: "karar veren", karar_zamani: "karar zamanı", butce_kalem_id: "bütçe kalemi",
};

function buyukHarfle(metin) {
  const m = String(metin || "");
  return m.charAt(0).toLocaleUpperCase("tr") + m.slice(1);
}

function gecmisTabloAdi(tablo, s) {
  const ad = GECMIS_TABLO_ADLARI[tablo];
  if (typeof ad === "function") return ad(s || ((k) => k));
  return ad || "Kayıt";
}

function alanAdi(alan) {
  return GECMIS_ALAN_ADLARI[alan] || String(alan).replace(/_/g, " ");
}

// Kim yaptı? Kendi işlemim "Sen"; yönetici başkasının e-postasını görür; üye için "Bir üye / çalışan".
function gecmisKim(kayit, s) {
  if (kayit.benim) return "Sen";
  if (kayit.kim) return kayit.kim;
  return "Bir " + (s ? s("uye_kucuk") : "üye");
}

// "Görev silindi: “Motor siparişi”" / "Görev değiştirildi (başlık, durum): “…”"
function gecmisCumlesi(kayit, s) {
  const ad = gecmisTabloAdi(kayit.tablo, s);
  const fiil = { ekle: "eklendi", guncelle: "değiştirildi", sil: "silindi" }[kayit.islem] || "değişti";
  const alanlar = kayit.islem === "guncelle" && (kayit.degisen || []).length
    ? " (" + kayit.degisen.slice(0, 4).map(alanAdi).join(", ") + (kayit.degisen.length > 4 ? " ve " + (kayit.degisen.length - 4) + " alan daha" : "") + ")"
    : "";
  return ad + " " + fiil + alanlar + (kayit.ozet ? ": “" + kayit.ozet + "”" : "");
}

// Zaman damgasının yerel günü (YYYY-AA-GG) ve saati (SS:DD)
function yerelGun(zaman) {
  const d = new Date(zaman);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function yerelSaat(zaman) {
  const d = new Date(zaman);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

// Kayıtları (yeniden eskiye sıralı gelir) güne göre gruplar; sıra korunur.
// bugunMetni: "YYYY-AA-GG". Dönüş: [{ gun, kayitlar }]
function gunlereGore(kayitlar) {
  const gruplar = [];
  for (const kayit of kayitlar) {
    const gun = yerelGun(kayit.zaman);
    const son = gruplar[gruplar.length - 1];
    if (son && son.gun === gun) son.kayitlar.push(kayit);
    else gruplar.push({ gun, kayitlar: [kayit] });
  }
  return gruplar;
}

// Grup başlığı: "Bugün", "Dün" ya da "24 Kasım 2026 Salı". tarihYazici: js/mantik.js > tarihYaz
function gunBasligi(gun, bugunMetni, tarihYazici) {
  if (gun === bugunMetni) return "Bugün";
  const [y, a, g] = bugunMetni.split("-").map(Number);
  const dun = new Date(Date.UTC(y, a - 1, g - 1)).toISOString().slice(0, 10);
  if (gun === dun) return "Dün";
  return tarihYazici ? tarihYazici(gun) : gun;
}

// Süzgeç: tablo ("" hepsi), işlem ("" hepsi), yalnızca benimkiler
function gecmisSuz(kayitlar, { tablo = "", islem = "", benim = false } = {}) {
  return kayitlar.filter((k) => (!tablo || k.tablo === tablo) && (!islem || k.islem === islem) && (!benim || k.benim));
}

// Geri alma düğmesi gösterilsin mi? (Asıl denetim veritabanında: geri_al)
function geriAlinabilirMi(kayit) {
  return Boolean(kayit && kayit.islem === "sil" && !kayit.geri_alindi && kayit.geri_alinabilir);
}

// Geri alınca hangi ekrana gidilir (kaydı görmek için)
const GECMIS_EKRANI = {
  uyeler: "takim", gorevler: "gorevler", son_tarihler: "tarihler", toplantilar: "toplantilar", etkinlikler: "etkinlikler",
  tutanaklar: "tutanaklar", kisiler: "kisiler", sablonlar: "mesajlar", kampanyalar: "mesajlar", paydaslar: "paydaslar",
  butce_kalemleri: "butce", malzemeler: "malzemeler", projeler: "projeler", takim_rolleri: "ayarlar",
  talepler: "talepler", proje_butceleri: "butce", izin_gunleri: "takvim",
};

if (typeof module !== "undefined") {
  module.exports = {
    GECMIS_TABLO_ADLARI, GECMIS_ISLEMLERI, GECMIS_ALAN_ADLARI, GECMIS_EKRANI,
    gecmisTabloAdi, alanAdi, gecmisKim, gecmisCumlesi, yerelGun, yerelSaat, gunlereGore, gunBasligi, gecmisSuz, geriAlinabilirMi,
  };
}
