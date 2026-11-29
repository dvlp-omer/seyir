/* ==========================================================================
   GRAFİKLER (kütüphanesiz; HTML / SVG metni üretir, testli: testler/grafik.test.js)
   Raporlar ekranı kullanır (js/ekranlar/raporlar.js).
   Kurallar (veri görselleştirme rehberi):
     - Renk rolle: seri-1 (mavi), seri-2 (turuncu) sırası sabit; renkler css/stil.css'te
       değişken (--seri-1, --seri-2), açık ve koyu tema ayrı seçilmiş ve sınanmış.
     - Tek eksen; ince çubuk (en çok 24px), uçta 4px yuvarlak, tabanda düz;
       yan yana çubuklar arasında 2px boşluk; ızgara 1px, soluk.
     - İki ve daha fazla seride açıklama (legend) hep var; yazılar serinin renginde değil.
     - Her işaretin üstüne gelince değeri söyleyen ipucu (title); "Tablo olarak göster".
   guzelOlcek / eksenSayisi: js/rapor.js. htmlKacis: js/mantik.js.
   ========================================================================== */

const GRAFIK = { en: 640, boy: 240, sol: 56, sag: 8, ust: 14, alt: 30, cubuk: 24, bosluk: 2, kose: 4 };

// Üstü yuvarlak, tabanı düz sütun yolu
function sutunYolu(x, y, en, boy) {
  if (boy <= 0) return "";
  const r = Math.min(GRAFIK.kose, boy, en / 2);
  const taban = y + boy;
  const s = (n) => Math.round(n * 100) / 100;
  return "M" + s(x) + " " + s(taban) + "V" + s(y + r) + "Q" + s(x) + " " + s(y) + " " + s(x + r) + " " + s(y) +
    "H" + s(x + en - r) + "Q" + s(x + en) + " " + s(y) + " " + s(x + en) + " " + s(y + r) + "V" + s(taban) + "Z";
}

// Seri açıklaması: renkli işaret + metin (metin yazı renginde)
function aciklamaHtml(seriler) {
  return '<ul class="grafik-aciklama">' + seriler.map((s) =>
    '<li><span class="grafik-isaret ' + s.sinif + '" aria-hidden="true"></span>' + htmlKacis(s.ad) + "</li>").join("") + "</ul>";
}

/* Gruplu sütun grafiği. etiketler: x eksenindeki adlar (ör. aylar)
   seriler: [{ ad, sinif: "seri-1", degerler: [sayı...] }]; bicim: değer -> metin (ipucu için)
   en: çizim genişliği (piksel). Kabın genişliği verilirse yazılar telefonda küçülmez. */
function sutunGrafigi({ etiketler, seriler, baslik, bicim = (d) => String(d), en: istenenEn }) {
  const { boy, sol, sag, ust, alt, cubuk, bosluk } = GRAFIK;
  const en = Math.round(Math.max(300, Math.min(GRAFIK.en, istenenEn || GRAFIK.en)));
  const enBuyuk = Math.max(0, ...seriler.flatMap((s) => s.degerler));
  const olcek = guzelOlcek(enBuyuk);
  const kisa = olcek.ust >= 10000;
  const cizimEn = en - sol - sag;
  const cizimBoy = boy - ust - alt;
  const yuva = cizimEn / Math.max(1, etiketler.length);
  const k = seriler.length;
  const cubukEn = Math.max(4, Math.min(cubuk, (yuva * 0.7 - bosluk * (k - 1)) / k));
  const grupEn = k * cubukEn + (k - 1) * bosluk;
  const yH = (d) => ust + cizimBoy - (d / olcek.ust) * cizimBoy;

  const izgara = olcek.cizgiler.map((d) =>
    '<line class="grafik-izgara" x1="' + sol + '" x2="' + (en - sag) + '" y1="' + yH(d) + '" y2="' + yH(d) + '"/>' +
    '<text class="grafik-eksen" x="' + (sol - 8) + '" y="' + (yH(d) + 4) + '" text-anchor="end">' + eksenSayisi(d, kisa) + "</text>").join("");

  const gruplar = etiketler.map((etiket, i) => {
    const x0 = sol + i * yuva + (yuva - grupEn) / 2;
    const cubuklar = seriler.map((s, j) => {
      const d = s.degerler[i] || 0;
      const y = yH(d);
      return '<path class="grafik-cubuk ' + s.sinif + '" d="' + sutunYolu(x0 + j * (cubukEn + bosluk), y, cubukEn, ust + cizimBoy - y) + '"/>';
    }).join("");
    const ipucu = etiket + " · " + seriler.map((s) => s.ad + ": " + bicim(s.degerler[i] || 0)).join(" · ");
    // Dokunma / üstüne gelme alanı işaretten büyük: bütün yuva
    return '<g class="grafik-grup"><title>' + htmlKacis(ipucu) + "</title>" +
      '<rect class="grafik-alan" x="' + (sol + i * yuva) + '" y="' + ust + '" width="' + yuva + '" height="' + cizimBoy + '"/>' + cubuklar +
      '<text class="grafik-eksen" x="' + (sol + i * yuva + yuva / 2) + '" y="' + (boy - 10) + '" text-anchor="middle">' + htmlKacis(etiket) + "</text></g>";
  }).join("");

  return (k > 1 ? aciklamaHtml(seriler) : "") +
    '<svg class="grafik" viewBox="0 0 ' + en + " " + boy + '" role="img" aria-label="' + htmlKacis(baslik || "") + '">' +
    izgara + '<line class="grafik-taban" x1="' + sol + '" x2="' + (en - sag) + '" y1="' + yH(0) + '" y2="' + yH(0) + '"/>' + gruplar + "</svg>";
}

/* Yatay çubuklar (tek seri): sıralama, oran, karşılaştırma.
   satirlar: [{ etiket, deger, metin }]; enBuyuk verilmezse en büyük değer; yuzde: true ise 100 üzerinden */
function yatayCubuklar(satirlar, { sinif = "seri-1", enBuyuk, baslik = "" } = {}) {
  const ust = enBuyuk || Math.max(0, ...satirlar.map((s) => s.deger)) || 1;
  return '<ul class="ycubuk" aria-label="' + htmlKacis(baslik) + '">' + satirlar.map((s) => {
    const oran = Math.max(0, Math.min(100, (s.deger / ust) * 100));
    return '<li class="ycubuk-satir" title="' + htmlKacis(s.etiket + ": " + s.metin) + '">' +
      '<span class="ycubuk-etiket">' + htmlKacis(s.etiket) + "</span>" +
      '<span class="ycubuk-iz" aria-hidden="true">' + (oran > 0 ? '<span class="ycubuk-dolgu ' + sinif + '" style="width:' + oran.toFixed(1) + '%"></span>' : "") + "</span>" +
      '<span class="ycubuk-deger">' + htmlKacis(s.metin) + "</span></li>";
  }).join("") + "</ul>";
}

// Büyük sayı kutucukları: [{ deger, etiket, durum: "" | "uyari" }]
function sayiKutulari(kutular) {
  return '<div class="rapor-sayilar">' + kutular.map((k) =>
    '<div class="rapor-sayi' + (k.durum ? " " + k.durum : "") + '"><b>' + htmlKacis(String(k.deger)) + "</b><span>" + htmlKacis(k.etiket) + "</span></div>").join("") + "</div>";
}

// Grafiğin verisi tablo olarak (erişilebilirlik; renge ve üstüne gelmeye bağlı kalmasın)
function tabloGorunumu(basliklar, satirlar) {
  return '<details class="grafik-tablo yazdirma"><summary>Tablo olarak göster</summary><div class="tablo-sarici"><table class="tablo"><thead><tr>' +
    basliklar.map((b) => '<th scope="col">' + htmlKacis(b) + "</th>").join("") + "</tr></thead><tbody>" +
    satirlar.map((s) => "<tr>" + s.map((h, i) => (i === 0 ? '<th scope="row">' : "<td>") + htmlKacis(String(h)) + (i === 0 ? "</th>" : "</td>")).join("") + "</tr>").join("") +
    "</tbody></table></div></details>";
}

if (typeof module !== "undefined") {
  module.exports = { GRAFIK, sutunYolu, sutunGrafigi, yatayCubuklar, sayiKutulari, tabloGorunumu, aciklamaHtml };
}
