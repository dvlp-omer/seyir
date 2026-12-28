/* ==========================================================================
   DİL — uygulamanın dili (Türkçe / English)
   Bu dosya <head> içinde, ekranlar çizilmeden ÖNCE yüklenir (js/tema.js gibi).

   Nasıl çalışır?
     Uygulama kodu Türkçe yazar. İngilizce seçiliyse js/ceviri.js ekrana çizilen
     her metni (yazılar, düğmeler, ipuçları, pencere başlıkları, onay soruları)
     js/dil-en.js'teki sözlükten çevirir. Sözlükte birebir yoksa kalıplar denenir
     (ör. "3 gün kaldı" -> "3 days left"); kalıbın boşlukları da ayrıca çevrilir.
     Kullanıcının yazdığı kayıtlar (görev adı, not...) sözlükte olmadığı için olduğu gibi kalır.

   Bilerek Türkçe kalanlar: başkalarına giden çıktılar (tutanak belgesi, WhatsApp mesajı,
   başvurana gönderilen kabul mesajı). Bunlar kurumun yazışma dilindedir.

   Tercih: "?dil=en" / "?dil=tr" adresi (tanıtımın İngilizce sayfası böyle açar) ya da
   Ayarlar > Görünüm > Dil. Tarayıcıda saklanır; değişince sayfa yeniden yüklenir.
   Saf fonksiyonlar (metniCevir, tarihMetniCevir) testlidir: testler/dil.test.js
   ========================================================================== */

const DIL_ANAHTARI = "takim-asistani:dil";
const DILLER = [
  { deger: "tr", etiket: "Türkçe" },
  { deger: "en", etiket: "English" },
];

// Adresteki ?dil= > kayıtlı tercih > Türkçe
function dilSec(adresArama, kayitli) {
  const istenen = new URLSearchParams(adresArama || "").get("dil");
  if (DILLER.some((d) => d.deger === istenen)) return istenen;
  return DILLER.some((d) => d.deger === kayitli) ? kayitli : "tr";
}

/* ---------- Tarih metinleri ----------
   Uygulama tarihleri "25 Kasım 2026 Çarşamba", "25 Kas", "Kasım 2026" gibi yazar
   (js/mantik.js > tarihYaz, takvim). Yalnızca tarih parçalarından oluşan metin çevrilir. */
const TR_AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const EN_AYLAR = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const TR_GUNLER = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const EN_GUNLER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TR_GUN_KISA = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const EN_GUN_KISA = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function tarihParcasi(parca) {
  let i = TR_AYLAR.indexOf(parca);
  if (i >= 0) return { tur: "ay", metin: EN_AYLAR[i] };
  i = TR_AYLAR.findIndex((a) => a.slice(0, 3) === parca);
  if (i >= 0 && parca.length === 3) return { tur: "ay", metin: EN_AYLAR[i].slice(0, 3) };
  i = TR_GUNLER.indexOf(parca);
  if (i >= 0) return { tur: "gun", metin: EN_GUNLER[i] };
  i = TR_GUN_KISA.indexOf(parca);
  if (i >= 0) return { tur: "gun", metin: EN_GUN_KISA[i] };
  if (/^\d{1,4}$/.test(parca)) return { tur: "sayi", metin: parca };
  return null;
}

// "25 Kasım 2026 Çarşamba" -> "Wednesday, 25 November 2026"; tarih olmayan metin -> null
function tarihMetniCevir(metin) {
  const parcalar = String(metin).trim().split(/[\s,]+/).filter(Boolean);
  if (!parcalar.length || parcalar.length > 5) return null;
  const cozulen = parcalar.map(tarihParcasi);
  if (cozulen.some((p) => !p) || !cozulen.some((p) => p.tur !== "sayi")) return null;
  const gun = cozulen.filter((p) => p.tur === "gun");
  const diger = cozulen.filter((p) => p.tur !== "gun").map((p) => p.metin).join(" ");
  if (!diger) return gun.map((p) => p.metin).join(" ");
  return gun.length ? gun.map((p) => p.metin).join(" ") + ", " + diger : diger;
}

/* ---------- Metin çevirisi ----------
   sozluk: Map("Türkçe" -> "English"); kaliplar: [[RegExp, "… $1 …" | (eslesme, cevir) => metin]]
   Kalıptaki $1, $2… yerine gelen parçalar da çevrilir (tarih, sözlükteki sözcük...).
   Bulunamazsa null döner (çağıran metni olduğu gibi bırakır). */
const HARF = /[A-Za-zÇĞİÖŞÜçğıöşü]/;

function cekirdekCevir(metin, sozluk, kaliplar, derinlik, korunan) {
  // Kullanıcının yazdığı metin (görev adı "Kargo", kişi adı "Cuma"...) sözlükte olsa da çevrilmez
  if (korunan && korunan(metin)) return null;
  if (sozluk.has(metin)) return sozluk.get(metin);
  const tarih = tarihMetniCevir(metin);
  if (tarih) return tarih;
  if (derinlik > 3) return null;
  const parcaCevir = (parca) => {
    if (parca == null) return "";
    const p = String(parca);
    const sonuc = p.trim() && HARF.test(p) ? cekirdekCevir(p.trim(), sozluk, kaliplar, derinlik + 1, korunan) : null;
    return sonuc == null ? p : p.replace(p.trim(), sonuc);
  };
  for (const [desen, hedef] of kaliplar) {
    const e = desen.exec(metin);
    if (!e) continue;
    return typeof hedef === "function" ? hedef(e, parcaCevir) : hedef.replace(/\$(\d)/g, (_, i) => parcaCevir(e[Number(i)]));
  }
  // Sondaki ":" "…" "." "?" "!" ya da "*" olmadan sözlükte varsa
  const son = /^(.*?)(\s*[:…?!*]|\.{3}|\.)$/.exec(metin);
  if (son && son[1] && sozluk.has(son[1])) return sozluk.get(son[1]) + son[2];
  // Ayraçlı parçalar: "Deniz · 12 dk önce", "Kaydet — Görev 1", "Düzenle: Görev 1"
  for (const ayrac of [" · ", " — ", " – ", " | ", ": "]) {
    if (!metin.includes(ayrac)) continue;
    const parcalar = metin.split(ayrac);
    const cevrilen = parcalar.map((p) => (p.trim() ? cekirdekCevir(p.trim(), sozluk, kaliplar, derinlik + 1, korunan) : null));
    if (cevrilen.some((c) => c != null)) return parcalar.map((p, i) => (cevrilen[i] == null ? p : p.replace(p.trim(), cevrilen[i]))).join(ayrac);
  }
  return null;
}

/* korunan: (metin) => true ise o metin ve kalıp boşluğundaki o parça çevrilmez (kullanıcı verisi; js/ceviri.js) */
function metniCevir(metin, sozluk, kaliplar = [], korunan = null) {
  // Harfsiz metin çevrilmez; yalnızca Türkçe yüzde biçimi ("%17") İngilizce sıraya ("17%") döner
  if (typeof metin !== "string" || (!HARF.test(metin) && !/%\d/.test(metin))) return metin;
  const bas = /^\s*/.exec(metin)[0];
  const son = /\s*$/.exec(metin)[0];
  const govde = metin.trim().replace(/[ \t]+/g, " ");
  if (korunan && korunan(govde)) return metin;
  let sonuc = cekirdekCevir(govde, sozluk, kaliplar, 0, korunan);
  // Çok satırlı metin (onay soruları, notlar): satır satır
  if (sonuc == null && govde.includes("\n")) {
    const satirlar = govde.split("\n").map((s) => metniCevir(s, sozluk, kaliplar, korunan));
    if (satirlar.join("\n") !== govde) sonuc = satirlar.join("\n");
  }
  if (sonuc == null) return metin;
  // Türkçede fiil sonda: "<b>Geri al</b> ile geri getirebilirsin." İngilizcesi noktalamayla başlarsa önceki boşluk düşer
  return (/^[.,;:!?)]/.test(sonuc) ? bas.replace(/[ \t]+$/, "") : bas) + sonuc + son;
}

/* ---------- Kullanıcı verisi ----------
   Kayıtların kullanıcının yazdığı alanları (görev adı, kişi adı, not...). İngilizce arayüzde bunlar
   sözlükte geçse de çevrilmez. Seçenek değerleri (kategori, tür, durum, aşama, etiket) BİLEREK yok:
   onlar uygulamanın kendi sözcükleridir ve çevrilmelidir. */
const KULLANICI_ALANLARI = ["ad", "baslik", "aciklama", "notlar", "metin", "yer", "ilk_ad", "tedarikci", "konum", "odeyen",
  "sonraki_adim", "ilgili", "iletisim", "gundem", "kararlar", "kontrol_listesi", "numara", "kurum", "alt_baslik", "mesaj", "yonetici_notu", "karar_notu", "talep_eden_ad", "karar_veren_ad", "uye_ad", "okul", "alan"];

function kullaniciMetinleri(kayitlar) {
  const sonuc = [];
  const ekle = (deger) => {
    if (typeof deger === "string") {
      const m = deger.trim();
      if (m && m.length <= 500) {
        sonuc.push(m.replace(/[ \t]+/g, " "));
        if (m.includes("\n")) for (const satir of m.split("\n")) if (satir.trim()) sonuc.push(satir.trim());
      }
    } else if (Array.isArray(deger)) {
      for (const d of deger) ekle(d && typeof d === "object" ? d.metin : d);
    }
  };
  for (const k of kayitlar || []) {
    if (!k || typeof k !== "object") continue;
    // İzin talebinin başlığı izin türünün adıdır (uygulamanın sözcüğü): çevrilsin
    for (const alan of KULLANICI_ALANLARI) if (!(alan === "baslik" && k.tur === "izin")) ekle(k[alan]);
  }
  return sonuc;
}

/* ---------- Tarayıcıda: seçili dili belirle ---------- */
function dilTercihiOku() {
  let kayitli = null;
  try { kayitli = localStorage.getItem(DIL_ANAHTARI); } catch (hata) { /* depolama kapalı */ }
  const dil = dilSec(typeof location !== "undefined" ? location.search : "", kayitli);
  if (dil !== kayitli && new URLSearchParams(location.search).get("dil")) {
    try { localStorage.setItem(DIL_ANAHTARI, dil); } catch (hata) { /* yok say */ }
  }
  return dil;
}

function dilDegistir(dil) {
  try { localStorage.setItem(DIL_ANAHTARI, dil); } catch (hata) { /* yok say */ }
  // Adreste ?dil= varsa onu da güncelle (yoksa yeniden yüklenince eski dil gelirdi)
  const adres = new URL(location.href);
  if (adres.searchParams.has("dil")) adres.searchParams.set("dil", dil);
  location.replace(adres.toString());
}

if (typeof document !== "undefined") {
  globalThis.SEYIR_DIL = dilTercihiOku();
  // Sayı ve tarih biçimi (toLocaleString): İngilizcede 1,250.5; Türkçede 1.250,5
  globalThis.SEYIR_YEREL = globalThis.SEYIR_DIL === "en" ? "en-GB" : "tr-TR";
  document.documentElement.lang = globalThis.SEYIR_DIL;
}

if (typeof module !== "undefined") {
  module.exports = { DIL_ANAHTARI, DILLER, KULLANICI_ALANLARI, dilSec, tarihMetniCevir, metniCevir, kullaniciMetinleri };
}
