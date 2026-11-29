/* ==========================================================================
   YORUMLAR VE @BAHSETME (saf mantık, testli: testler/yorum.test.js)
   Yorumlar veritabanında (supabase/schema.sql > 16. bölüm). Yazan, sekme ve
   geçerli bahsetmeler orada doldurulur; buradaki bahsetme bulma yalnızca
   istemcinin önerisidir (veritabanı takımda olmayanı atar).
   Bahsetme biçimi: "@" + kadrodaki tam ad (ör. "@Ece Yılmaz"). Büyük/küçük harf önemsiz.
   ========================================================================== */

const YORUM_EN_UZUN = 2000;
const trKucuk = (m) => String(m || "").toLocaleLowerCase("tr");
const harfMi = (k) => Boolean(k) && /[\p{L}\p{N}]/u.test(k);

/* Metindeki @bahsetmeleri bulur: uyeler [{ id, ad }] -> id listesi (metindeki sırayla, tekrarsız).
   Uzun adlar önce aranır: "@Ali Demir" varken yalnızca "Ali" adlı biri de anılmış sayılmaz. */
function bahsedilenleriBul(metin, uyeler) {
  let kucuk = trKucuk(metin);
  const bulunan = [];
  const sirali = [...uyeler].filter((u) => u.ad && u.ad.trim()).sort((a, b) => b.ad.length - a.ad.length);
  for (const u of sirali) {
    const aranan = "@" + trKucuk(u.ad.trim());
    let yer = kucuk.indexOf(aranan);
    while (yer >= 0) {
      const sonraki = kucuk.charAt(yer + aranan.length);
      if (!harfMi(sonraki)) {
        bulunan.push({ id: u.id, yer });
        // Bulunan yeri boşlukla kapat: daha kısa bir ad aynı yerde yeniden eşleşmesin
        kucuk = kucuk.slice(0, yer) + " ".repeat(aranan.length) + kucuk.slice(yer + aranan.length);
        break;
      }
      yer = kucuk.indexOf(aranan, yer + 1);
    }
  }
  return [...new Set(bulunan.sort((a, b) => a.yer - b.yer).map((b) => b.id))];
}

/* Yorum metnini güvenli HTML'e çevirir: kaçış, satır sonları, bahsedilen adlar vurgulu.
   bahsedilen: veritabanının onayladığı id'ler (yalnızca bunlar vurgulanır) */
function yorumMetniHtml(metin, uyeler, bahsedilen = []) {
  let html = htmlKacis(String(metin || ""));
  const adlar = uyeler.filter((u) => bahsedilen.includes(u.id) && u.ad).map((u) => htmlKacis(u.ad.trim())).sort((a, b) => b.length - a.length);
  for (const ad of adlar) {
    const kalip = new RegExp("@" + ad.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}])", "giu");
    html = html.replace(kalip, (bulunan) => '<b class="bahsetme">' + bulunan + "</b>");
  }
  return html.replace(/\r?\n/g, "<br>");
}

/* Yazarken öneri: imleçten geriye en yakın "@" (arada satır sonu yoksa ve en çok 30 harf).
   Dönüş: null ya da { bas: "@"in yeri, sorgu, oneriler: [{ id, ad }] (en çok 6) } */
function bahsetmeOnerisi(metin, imlec, uyeler) {
  const once = String(metin || "").slice(0, imlec);
  const bas = once.lastIndexOf("@");
  if (bas < 0) return null;
  if (bas > 0 && harfMi(once.charAt(bas - 1))) return null; // e-posta gibi: "ad@alan"
  const sorgu = once.slice(bas + 1);
  if (sorgu.length > 30 || /[\n@]/.test(sorgu)) return null;
  const k = trKucuk(sorgu);
  const oneriler = uyeler
    .filter((u) => u.ad && (trKucuk(u.ad).startsWith(k) || trKucuk(u.ad).split(/\s+/).some((p) => p.startsWith(k))))
    .sort((a, b) => (trKucuk(b.ad).startsWith(k) ? 1 : 0) - (trKucuk(a.ad).startsWith(k) ? 1 : 0) || a.ad.localeCompare(b.ad, "tr"))
    .slice(0, 6);
  return oneriler.length ? { bas, sorgu, oneriler } : null;
}

// Öneri seçilince: "@sorgu" yerine "@Tam Ad " yazılır; yeni imleç yeri döner
function bahsetmeyiTamamla(metin, imlec, bas, uye) {
  const once = String(metin || "").slice(0, bas);
  const sonra = String(metin || "").slice(imlec);
  const eklenen = "@" + uye.ad.trim() + " ";
  return { metin: once + eklenen + sonra.replace(/^ /, ""), imlec: once.length + eklenen.length };
}

// [{ kayit_id }] -> { kayit_id: sayı }
function yorumSayilari(satirlar) {
  const sayilar = {};
  for (const s of satirlar) sayilar[s.kayit_id] = (sayilar[s.kayit_id] || 0) + 1;
  return sayilar;
}

// Yazanın adı: kadrodaki karşılığı; yoksa "Bir üye" (e-posta gösterilmez)
function yorumYazari(yorum, uyeler, uyeSozcugu = "üye") {
  const u = uyeler.find((x) => x.id === yorum.yazan_uye_id);
  return u ? u.ad : "Bir " + uyeSozcugu;
}

if (typeof module !== "undefined") {
  module.exports = { YORUM_EN_UZUN, bahsedilenleriBul, yorumMetniHtml, bahsetmeOnerisi, bahsetmeyiTamamla, yorumSayilari, yorumYazari };
}
