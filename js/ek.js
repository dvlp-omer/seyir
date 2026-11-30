/* ==========================================================================
   DOSYA EKLERİ (saf mantık, testli: testler/ek.test.js)
   Dosyalar Supabase Storage'da gizli "ekler" alanında, hangi kayda ait oldukları
   "ekler" tablosunda (supabase/schema.sql > 17. bölüm). Burada: dosya denetimi,
   Storage yolu, boyut yazısı, telefondan çekilen büyük fotoğrafın küçültme ölçüsü.
   Asıl sınırları (10 MB, izinli türler, kim yükler) Storage ve veritabanı uygular.
   ========================================================================== */

const EK_EN_BUYUK = 10 * 1024 * 1024;
// Storage'daki izin listesiyle aynı (testli)
const EK_TURLERI = [
  "image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf", "text/plain", "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];
// Dosya seçicide gösterilecekler (uzantılar: bazı sistemler türü boş verir)
const EK_KABUL = EK_TURLERI.join(",") + ",.pdf,.docx,.xlsx,.pptx,.csv,.txt";
// Hangi kayıtlara ek eklenir ve hangi ekrandadır
const EK_TABLOLARI = { gorevler: "gorevler", projeler: "projeler", toplantilar: "toplantilar", paydaslar: "paydaslar", butce_kalemleri: "butce", malzemeler: "malzemeler" };
const KUCULTME_SINIRI = 1.5 * 1024 * 1024; // bundan büyük fotoğraf küçültülür
const KUCULTME_OLCUSU = 2000;              // uzun kenar en çok bu kadar piksel

// Uzantıdan tür (tarayıcı türü boş verdiğinde)
const UZANTI_TURLERI = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", pdf: "application/pdf",
  txt: "text/plain", csv: "text/csv",
  docx: EK_TURLERI[7], xlsx: EK_TURLERI[8], pptx: EK_TURLERI[9],
};

function dosyaTuru(dosya) {
  if (dosya.type && EK_TURLERI.includes(dosya.type)) return dosya.type;
  const uzanti = String(dosya.name || "").toLowerCase().split(".").pop();
  return UZANTI_TURLERI[uzanti] || dosya.type || "";
}

// Yüklemeden önce denetim: sorun yoksa null, varsa Türkçe mesaj
function ekDenetle(dosya) {
  if (!dosya || !dosya.size) return "Dosya boş.";
  if (dosya.size > EK_EN_BUYUK) return "“" + dosya.name + "” çok büyük (" + boyutYaz(dosya.size) + "). En çok 10 MB.";
  if (!EK_TURLERI.includes(dosyaTuru(dosya))) return "“" + dosya.name + "” eklenemez: yalnızca fotoğraf, PDF, Word, Excel, PowerPoint ve metin dosyaları.";
  return null;
}

// Storage'a güvenli ad: Türkçe harfler sadeleşir, yalnızca a-z 0-9 . - kalır, uzantı korunur, en çok 80 harf
function dosyaAdiTemizle(ad) {
  const tr = { ç: "c", ğ: "g", ı: "i", i̇: "i", ö: "o", ş: "s", ü: "u" };
  const kucuk = String(ad || "").toLocaleLowerCase("tr").replace(/[çğıöşü]|i̇/g, (h) => tr[h] || h);
  const nokta = kucuk.lastIndexOf(".");
  const govde = (nokta > 0 ? kucuk.slice(0, nokta) : kucuk).normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "dosya";
  const uzanti = nokta > 0 ? kucuk.slice(nokta + 1).replace(/[^a-z0-9]/g, "").slice(0, 8) : "";
  return govde.slice(0, 80 - (uzanti ? uzanti.length + 1 : 0)) + (uzanti ? "." + uzanti : "");
}

// "<takim>/<tablo>/<kayit>/<rastgele>-<ad>" (veritabanı bu biçimi ve klasörü denetler)
function ekYolu(takimId, tablo, kayitId, ad, rastgele) {
  return takimId + "/" + tablo + "/" + kayitId + "/" + rastgele + "-" + dosyaAdiTemizle(ad);
}

// Storage adresinde her parça ayrı kodlanır ("/" korunur)
function yolKodla(yol) {
  return String(yol).split("/").map(encodeURIComponent).join("/");
}

function boyutYaz(bayt) {
  const b = Number(bayt) || 0;
  if (b < 1024) return b + " B";
  if (b < 1024 * 1024) return Math.round(b / 1024) + " KB";
  return (b / (1024 * 1024)).toLocaleString((globalThis.SEYIR_YEREL || "tr-TR"), { maximumFractionDigits: 1 }) + " MB";
}

// Büyük fotoğraf küçültülsün mü? (GIF canlandırma kaybolmasın diye hariç)
function kucultulsunMu(dosya) {
  return ["image/jpeg", "image/png", "image/webp"].includes(dosyaTuru(dosya)) && dosya.size > KUCULTME_SINIRI;
}

// Uzun kenar sinir'i aşıyorsa oranı koruyarak küçült
function kucukOlcu(en, boy, sinir = KUCULTME_OLCUSU) {
  const buyuk = Math.max(en, boy);
  if (buyuk <= sinir) return { en, boy };
  const oran = sinir / buyuk;
  return { en: Math.round(en * oran), boy: Math.round(boy * oran) };
}

function ekSimgesi(tur) {
  if (String(tur).startsWith("image/")) return "🖼️";
  if (tur === "application/pdf") return "📄";
  if (/spreadsheet|csv/.test(tur)) return "📊";
  if (/presentation/.test(tur)) return "📽️";
  return "📝";
}

function resimMi(tur) {
  return ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(tur);
}

// [{ kayit_id }] -> { kayit_id: sayı }
function ekSayilari(satirlar) {
  const sayilar = {};
  for (const s of satirlar) sayilar[s.kayit_id] = (sayilar[s.kayit_id] || 0) + 1;
  return sayilar;
}

if (typeof module !== "undefined") {
  module.exports = {
    EK_EN_BUYUK, EK_TURLERI, EK_KABUL, EK_TABLOLARI, KUCULTME_SINIRI, KUCULTME_OLCUSU,
    dosyaTuru, ekDenetle, dosyaAdiTemizle, ekYolu, yolKodla, boyutYaz, kucultulsunMu, kucukOlcu, ekSimgesi, resimMi, ekSayilari,
  };
}
