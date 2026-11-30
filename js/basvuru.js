/* ==========================================================================
   BAŞVURU — herkese açık başvuru formunun saf yardımcıları (testli: testler/basvuru.test.js)
   Form sayfası: basvuru.html + js/basvuru-sayfa.js (giriş gerekmez)
   Yönetici ekranı: js/ekranlar/basvurular.js
   Veritabanı: supabase/schema.sql > 18. bölüm. Buradaki denetimler yalnızca
   kullanıcıya erken uyarı içindir; asıl denetimi ve spam korumasını veritabanı yapar.
   ========================================================================== */

// Sınırlar veritabanındakilerle aynı (schema.sql > basvurular, basvuru_formlari)
const BASVURU_SINIRLARI = { ad: 120, eposta: 254, telefon: 20, okul: 160, mesaj: 2000, baslik: 120, aciklama: 1000, alan: 60, alanSayisi: 12 };

const BASVURU_DURUMLARI = [
  { deger: "bekliyor", etiket: "Bekliyor" },
  { deger: "kabul", etiket: "Kabul edildi" },
  { deger: "red", etiket: "Reddedildi" },
];

// Veritabanının hata kodları (raise exception) -> kullanıcıya gösterilecek cümle
const BASVURU_HATALARI = {
  FORM_KAPALI: "Bu başvuru formu kapalı ya da bağlantısı değişmiş. Bağlantıyı paylaşan kişiden yenisini iste.",
  BASVURU_ONAY: "Göndermek için bilgilerinin değerlendirilmesine onay vermelisin.",
  BASVURU_AD: "Adını ve soyadını yaz (en az 2 harf).",
  BASVURU_EPOSTA: "Geçerli bir e-posta adresi yaz.",
  BASVURU_UZUN: "Yazdıkların çok uzun; biraz kısalt.",
  BASVURU_TELEFON: "Telefon numarası çok uzun.",
  BASVURU_COK: "Şu an çok fazla başvuru geldi. Biraz sonra yeniden dene.",
  BASVURU_KARAR: "Geçersiz karar.",
  FORM_YOK: "Önce formu kaydet.",
};

function basvuruHataMetni(ham) {
  const metin = String(ham || "");
  const kod = Object.keys(BASVURU_HATALARI).find((k) => metin.includes(k));
  if (kod) return BASVURU_HATALARI[kod];
  if (/Failed to fetch|NetworkError|Load failed/i.test(metin)) return "Bağlantı kurulamadı. İnternetini kontrol edip yeniden dene.";
  if (/basvuru_(formu|gonder)|Could not find the function|PGRST202/i.test(metin)) {
    return "Bu kurulumda başvuru formu henüz kurulmamış (supabase/guncelleme-basvuru.sql).";
  }
  return metin || "Bir sorun oldu; yeniden dene.";
}

// Bağlantının "#" sonrası: 16 haneli anahtar (veritabanı üretir). Değilse "".
function anahtarOku(ek) {
  const e = /^#?([0-9a-f]{16})$/.exec(String(ek || "").trim());
  return e ? e[1] : "";
}

// Yöneticinin yazdığı alan listesi (satır ya da virgülle): boşluksuz, tekrarsız, en çok 12, her biri en çok 60 karakter
function alanlariAyikla(metin) {
  const sonuc = [];
  for (const parca of String(metin || "").split(/[\n,]/)) {
    const alan = parca.trim().replace(/\s+/g, " ").slice(0, BASVURU_SINIRLARI.alan).trim();
    if (alan && !sonuc.includes(alan)) sonuc.push(alan);
    if (sonuc.length === BASVURU_SINIRLARI.alanSayisi) break;
  }
  return sonuc;
}

// Telefon: yalnızca rakam ve "+" kalır (veritabanı da öyle saklar)
function telefonTemizle(metin) {
  return String(metin || "").replace(/[^0-9+]/g, "");
}

/* Formdan gelenleri denetler.
   veri: { ad, eposta, telefon, okul, alan, mesaj, onay }   form: basvuru_formu'nun döndürdüğü satır
   Dönüş: { hatalar: { alanAdi: cümle }, temiz: { ... gönderilecek değerler } } */
function basvuruDenetle(veri, form) {
  const v = veri || {};
  const f = form || {};
  const hatalar = {};
  const temiz = {
    ad: String(v.ad || "").trim().replace(/\s+/g, " "),
    eposta: String(v.eposta || "").trim().toLowerCase(),
    telefon: f.telefon_iste ? telefonTemizle(v.telefon) : "",
    okul: String(v.okul || "").trim(),
    alan: (f.alanlar || []).includes(v.alan) ? v.alan : "",
    mesaj: String(v.mesaj || "").trim(),
    onay: v.onay === true,
  };
  if (temiz.ad.length < 2 || temiz.ad.length > BASVURU_SINIRLARI.ad) hatalar.ad = BASVURU_HATALARI.BASVURU_AD;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(temiz.eposta) || temiz.eposta.length > BASVURU_SINIRLARI.eposta) hatalar.eposta = BASVURU_HATALARI.BASVURU_EPOSTA;
  if (temiz.telefon.length > BASVURU_SINIRLARI.telefon) hatalar.telefon = BASVURU_HATALARI.BASVURU_TELEFON;
  if (temiz.okul.length > BASVURU_SINIRLARI.okul) hatalar.okul = BASVURU_HATALARI.BASVURU_UZUN;
  if (temiz.mesaj.length > BASVURU_SINIRLARI.mesaj) hatalar.mesaj = BASVURU_HATALARI.BASVURU_UZUN;
  if (!temiz.onay) hatalar.onay = BASVURU_HATALARI.BASVURU_ONAY;
  return { hatalar, temiz };
}

/* Formun paylaşılacak bağlantısı. Uygulamanın adresine göre: yayında /uygulama -> /basvuru,
   yerelde /uygulama.html -> /basvuru.html. Anahtar "#" sonrasında: sunucuya ve kayıtlara gitmez. */
function basvuruBaglantisi(uygulamaAdresi, anahtar) {
  const adres = new URL(uygulamaAdresi);
  const sayfa = /\.html$/.test(adres.pathname) ? "basvuru.html" : "basvuru";
  const sonuc = new URL(sayfa, adres);
  return sonuc.origin + sonuc.pathname + "#" + anahtar;
}

// Başvurudan sonra hesap açılacak uygulama adresi (aynı klasördeki uygulama sayfası)
function uygulamaAdresi(sayfaAdresi) {
  const adres = new URL(sayfaAdresi);
  const sonuc = new URL(/\.html$/.test(adres.pathname) ? "uygulama.html" : "uygulama", adres);
  return sonuc.origin + sonuc.pathname;
}

const kucukHarf = (metin) => String(metin || "").toLocaleLowerCase("tr");

// Durum ("" = hepsi) ve arama metniyle süz (ad, e-posta, okul, alan, mesaj, not)
function basvuruSuz(liste, { durum = "", arama = "" } = {}) {
  const aranan = kucukHarf(arama).trim();
  return (liste || []).filter((b) => (!durum || b.durum === durum) &&
    (!aranan || [b.ad, b.eposta, b.okul, b.alan, b.mesaj, b.yonetici_notu].some((x) => kucukHarf(x).includes(aranan))));
}

function basvuruSayilari(liste) {
  const sayi = { bekliyor: 0, kabul: 0, red: 0, hepsi: 0 };
  for (const b of liste || []) {
    if (b.durum in sayi) sayi[b.durum] += 1;
    sayi.hepsi += 1;
  }
  return sayi;
}

// Alanlara göre başvuru sayısı (en çoktan aza); alanı boş olanlar "Belirtilmemiş" ve en sonda
function alanDagilimi(liste) {
  const sayac = new Map();
  for (const b of liste || []) {
    const ad = b.alan || "Belirtilmemiş";
    sayac.set(ad, (sayac.get(ad) || 0) + 1);
  }
  return [...sayac].map(([alan, sayi]) => ({ alan, sayi })).sort((a, b) => (a.alan === "Belirtilmemiş") - (b.alan === "Belirtilmemiş") || b.sayi - a.sayi || a.alan.localeCompare(b.alan, "tr"));
}

// Kabul edilene gönderilecek mesaj (yönetici kopyalar ya da e-postayla açar)
function kabulMesaji(takimAdi, ad, adres) {
  const ilkAd = String(ad || "").trim().split(/\s+/)[0] || "";
  return "Merhaba" + (ilkAd ? " " + ilkAd : "") + ", " + takimAdi + " başvurun kabul edildi!\n\n" +
    "Katılmak için " + adres + " adresinde başvurduğun e-postayla hesap aç. " +
    "Giriş yapınca “Davetlerin” kartında takıma tek tıkla katılırsın.";
}

// E-posta uygulamasında hazır mesaj (mailto). Alıcı ve metin kodlanır.
function mailtoAdresi(eposta, konu, metin) {
  return "mailto:" + encodeURIComponent(eposta) + "?subject=" + encodeURIComponent(konu) + "&body=" + encodeURIComponent(metin);
}

/* CSV (Excel'de açılır). Hücre "=", "+", "-", "@" ile başlıyorsa başına ' eklenir:
   başvuru formundan gelen metin tabloda formül olarak çalışmasın (CSV enjeksiyonu). */
function csvHucre(deger) {
  let metin = String(deger == null ? "" : deger);
  if (/^[=+\-@\t\r]/.test(metin)) metin = "'" + metin;
  return /[";\n\r]/.test(metin) ? '"' + metin.replace(/"/g, '""') + '"' : metin;
}

function basvurularCsv(liste, durumEtiketi = (d) => (BASVURU_DURUMLARI.find((x) => x.deger === d) || { etiket: d }).etiket) {
  const basliklar = ["Tarih", "Ad soyad", "E-posta", "Telefon", "Okul / bölüm", "Alan", "Mesaj", "Durum", "Not"];
  const satirlar = (liste || []).map((b) => [String(b.olusturma || "").slice(0, 10), b.ad, b.eposta, b.telefon, b.okul, b.alan,
    b.mesaj, durumEtiketi(b.durum), b.yonetici_notu]);
  // Noktalı virgül: Türkçe Excel'in varsayılan ayıracı. Başta BOM: Türkçe harfler bozulmasın.
  return "﻿" + [basliklar, ...satirlar].map((s) => s.map(csvHucre).join(";")).join("\r\n");
}

if (typeof module !== "undefined") {
  module.exports = {
    BASVURU_SINIRLARI, BASVURU_DURUMLARI, BASVURU_HATALARI, basvuruHataMetni, anahtarOku, alanlariAyikla, telefonTemizle,
    basvuruDenetle, basvuruBaglantisi, uygulamaAdresi, basvuruSuz, basvuruSayilari, alanDagilimi, kabulMesaji, mailtoAdresi,
    csvHucre, basvurularCsv,
  };
}
