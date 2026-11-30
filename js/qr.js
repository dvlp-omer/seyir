/* ==========================================================================
   QR KOD — kütüphanesiz QR üretici (saf, testli: testler/qr.test.js)
   Başvuru formunun bağlantısını afişe basmak için (js/ekranlar/basvurular.js).

   Standart: ISO/IEC 18004. Yalnızca "bayt" kipi (UTF-8) ve hata düzeltme düzeyi
   M (%15 kayıp tolere edilir), sürüm 1–15 (en çok 412 bayt): bir bağlantı için fazlasıyla yeter.
   Adımlar:
     1) metin -> bitler (kip 0100, uzunluk, baytlar, sonlandırıcı, dolgu 0xEC 0x11)
     2) bloklara böl, her bloğa Reed–Solomon hata düzeltme baytları (GF(256), 0x11D), iç içe diz
     3) sabit desenler: üç köşe bulucu, zamanlama, hizalama, biçim ve sürüm bilgisi
     4) veriyi zikzakla yerleştir, 8 maskeden ceza puanı en düşük olanı seç
   Algoritmanın düzeni Project Nayuki'nin açık anlatımını izler; kod bu proje için yazıldı.
   ========================================================================== */

const QR_EN_BUYUK_SURUM = 15;
// Düzey M: blok başına hata düzeltme baytı ve blok sayısı (sürüm 1..15; dizin 0 kullanılmaz)
const QR_HD_BAYT = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
const QR_BLOK_SAYISI = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];

// ---- GF(256) çarpma ve Reed–Solomon ----
function gfCarp(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function rsBolen(derece) {
  const sonuc = new Array(derece).fill(0);
  sonuc[derece - 1] = 1;
  let kok = 1;
  for (let i = 0; i < derece; i++) {
    for (let j = 0; j < derece; j++) {
      sonuc[j] = gfCarp(sonuc[j], kok);
      if (j + 1 < derece) sonuc[j] ^= sonuc[j + 1];
    }
    kok = gfCarp(kok, 0x02);
  }
  return sonuc;
}

// Verinin hata düzeltme baytları (bölümden kalan)
function rsKalan(veri, bolen) {
  const sonuc = new Array(bolen.length).fill(0);
  for (const b of veri) {
    const carpan = b ^ sonuc.shift();
    sonuc.push(0);
    bolen.forEach((katsayi, i) => { sonuc[i] ^= gfCarp(katsayi, carpan); });
  }
  return sonuc;
}

// ---- Boyutlar ----
function qrHamModul(surum) {
  let sonuc = (16 * surum + 128) * surum + 64;
  if (surum >= 2) {
    const hiza = Math.floor(surum / 7) + 2;
    sonuc -= (25 * hiza - 10) * hiza - 55;
    if (surum >= 7) sonuc -= 36;
  }
  return sonuc;
}
const qrVeriBayti = (surum) => Math.floor(qrHamModul(surum) / 8) - QR_HD_BAYT[surum] * QR_BLOK_SAYISI[surum];

function qrHizalamaKonumlari(surum) {
  if (surum === 1) return [];
  const boyut = surum * 4 + 17;
  const sayi = Math.floor(surum / 7) + 2;
  const adim = Math.ceil((surum * 4 + 4) / (sayi * 2 - 2)) * 2;
  const sonuc = [6];
  for (let konum = boyut - 7; sonuc.length < sayi; konum -= adim) sonuc.splice(1, 0, konum);
  return sonuc;
}

// ---- 1) Bitler ----
function utf8Baytlar(metin) {
  if (typeof TextEncoder !== "undefined") return [...new TextEncoder().encode(metin)];
  return [...unescape(encodeURIComponent(metin))].map((c) => c.charCodeAt(0));
}

// Sığan en küçük sürüm; sığmazsa hata
function qrSurumSec(baytSayisi) {
  for (let s = 1; s <= QR_EN_BUYUK_SURUM; s++) {
    const bitler = 4 + (s < 10 ? 8 : 16) + baytSayisi * 8;
    if (bitler <= qrVeriBayti(s) * 8) return s;
  }
  throw new Error("QR_COK_UZUN");
}

function qrVeriKodlari(baytlar, surum) {
  const bitler = [];
  const ekle = (deger, uzunluk) => { for (let i = uzunluk - 1; i >= 0; i--) bitler.push((deger >>> i) & 1); };
  ekle(0b0100, 4);
  ekle(baytlar.length, surum < 10 ? 8 : 16);
  for (const b of baytlar) ekle(b, 8);
  const kapasite = qrVeriBayti(surum) * 8;
  ekle(0, Math.min(4, kapasite - bitler.length));
  ekle(0, (8 - (bitler.length % 8)) % 8);
  for (let dolgu = 0xec; bitler.length < kapasite; dolgu ^= 0xec ^ 0x11) ekle(dolgu, 8);
  const kodlar = [];
  for (let i = 0; i < bitler.length; i += 8) kodlar.push(bitler.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  return kodlar;
}

// ---- 2) Bloklar ve hata düzeltme ----
function qrHataDuzeltmeEkle(veri, surum) {
  const blokSayisi = QR_BLOK_SAYISI[surum];
  const hdUzunluk = QR_HD_BAYT[surum];
  const hamKod = Math.floor(qrHamModul(surum) / 8);
  const kisaBlokSayisi = blokSayisi - (hamKod % blokSayisi);
  const kisaBlokUzunlugu = Math.floor(hamKod / blokSayisi);
  const bolen = rsBolen(hdUzunluk);
  const bloklar = [];
  for (let i = 0, k = 0; i < blokSayisi; i++) {
    const veriUzunlugu = kisaBlokUzunlugu - hdUzunluk + (i < kisaBlokSayisi ? 0 : 1);
    const parca = veri.slice(k, k + veriUzunlugu);
    k += veriUzunlugu;
    const blok = parca.concat(rsKalan(parca, bolen));
    if (i < kisaBlokSayisi) blok.splice(veriUzunlugu, 0, null); // kısa bloğa yer tutucu (iç içe dizerken atlanır)
    bloklar.push(blok);
  }
  const sonuc = [];
  for (let i = 0; i < bloklar[0].length; i++) {
    for (const blok of bloklar) if (blok[i] !== null) sonuc.push(blok[i]);
  }
  return sonuc;
}

// ---- 3) ve 4) Matris ----
function qrMatris(veriKodlari, surum, maske) {
  const boyut = surum * 4 + 17;
  const m = Array.from({ length: boyut }, () => new Array(boyut).fill(false));
  const sabit = Array.from({ length: boyut }, () => new Array(boyut).fill(false));
  const koy = (x, y, koyu) => { m[y][x] = koyu; sabit[y][x] = true; };

  // Zamanlama çizgileri
  for (let i = 0; i < boyut; i++) { koy(6, i, i % 2 === 0); koy(i, 6, i % 2 === 0); }
  // Bulucular (ayırıcılarıyla)
  const bulucu = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= boyut || y >= boyut) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        koy(x, y, d !== 2 && d !== 4);
      }
    }
  };
  bulucu(3, 3); bulucu(boyut - 4, 3); bulucu(3, boyut - 4);
  // Hizalama desenleri (bulucuların üstüne gelenler hariç)
  const hiza = qrHizalamaKonumlari(surum);
  for (let i = 0; i < hiza.length; i++) {
    for (let j = 0; j < hiza.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === hiza.length - 1) || (i === hiza.length - 1 && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) koy(hiza[i] + dx, hiza[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  // Biçim bilgisi için yer ayır (sonra yazılır), sürüm bilgisi
  qrBicimYaz(koy, boyut, 0);
  if (surum >= 7) {
    let kalan = surum;
    for (let i = 0; i < 12; i++) kalan = (kalan << 1) ^ ((kalan >>> 11) * 0x1f25);
    const bitler = (surum << 12) | kalan;
    for (let i = 0; i < 18; i++) {
      const koyu = ((bitler >>> i) & 1) === 1;
      const a = boyut - 11 + (i % 3);
      const b = Math.floor(i / 3);
      koy(a, b, koyu); koy(b, a, koyu);
    }
  }
  // Veri: sağdan sola iki sütunluk şeritler, yukarı-aşağı zikzak
  let i = 0;
  for (let sag = boyut - 1; sag >= 1; sag -= 2) {
    if (sag === 6) sag = 5;
    for (let dikey = 0; dikey < boyut; dikey++) {
      for (let j = 0; j < 2; j++) {
        const x = sag - j;
        const yukari = ((sag + 1) & 2) === 0;
        const y = yukari ? boyut - 1 - dikey : dikey;
        if (sabit[y][x]) continue;
        if (i < veriKodlari.length * 8) m[y][x] = ((veriKodlari[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }
  // Maske (yalnızca veri modüllerine) ve gerçek biçim bilgisi
  for (let y = 0; y < boyut; y++) {
    for (let x = 0; x < boyut; x++) if (!sabit[y][x] && qrMaskeKosulu(maske, x, y)) m[y][x] = !m[y][x];
  }
  qrBicimYaz(koy, boyut, maske);
  return m;
}

function qrMaskeKosulu(maske, x, y) {
  switch (maske) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

// Biçim bilgisi: düzey M (00) + maske, BCH(15,5), 0x5412 ile XOR
function qrBicimBitleri(maske) {
  const veri = (0 << 3) | maske;
  let kalan = veri;
  for (let i = 0; i < 10; i++) kalan = (kalan << 1) ^ ((kalan >>> 9) * 0x537);
  return ((veri << 10) | kalan) ^ 0x5412;
}

function qrBicimYaz(koy, boyut, maske) {
  const bitler = qrBicimBitleri(maske);
  const bit = (i) => ((bitler >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) koy(8, i, bit(i));
  koy(8, 7, bit(6)); koy(8, 8, bit(7)); koy(7, 8, bit(8));
  for (let i = 9; i < 15; i++) koy(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) koy(boyut - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) koy(8, boyut - 15 + i, bit(i));
  koy(8, boyut - 8, true); // her zaman koyu modül
}

// Ceza puanı (standardın dört kuralı): düşük olan maske okunması kolay olandır
function qrCeza(m) {
  const n = m.length;
  let ceza = 0;
  const satirCeza = (dizi) => {
    let puan = 0;
    let uzunluk = 1;
    for (let i = 1; i <= dizi.length; i++) {
      if (i < dizi.length && dizi[i] === dizi[i - 1]) uzunluk++;
      else { if (uzunluk >= 5) puan += 3 + (uzunluk - 5); uzunluk = 1; }
    }
    const s = dizi.map((k) => (k ? "1" : "0")).join("");
    for (const desen of ["10111010000", "00001011101"]) {
      for (let k = s.indexOf(desen); k >= 0; k = s.indexOf(desen, k + 1)) puan += 40;
    }
    return puan;
  };
  for (let y = 0; y < n; y++) ceza += satirCeza(m[y]);
  for (let x = 0; x < n; x++) ceza += satirCeza(m.map((satir) => satir[x]));
  let koyu = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (m[y][x]) koyu++;
      if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) ceza += 3;
    }
  }
  ceza += Math.floor(Math.abs(koyu * 20 - n * n * 10) / (n * n)) * 10;
  return ceza;
}

/* Metin -> modül matrisi (true = koyu). Sessiz bölge (kenar boşluğu) dahil değildir.
   secenek.maske verilirse o maske kullanılır (test için). */
function qrOlustur(metin, secenek = {}) {
  const baytlar = utf8Baytlar(String(metin));
  const surum = qrSurumSec(baytlar.length);
  const kodlar = qrHataDuzeltmeEkle(qrVeriKodlari(baytlar, surum), surum);
  if (Number.isInteger(secenek.maske)) return qrMatris(kodlar, surum, secenek.maske);
  let enIyi = null;
  let enIyiCeza = Infinity;
  for (let maske = 0; maske < 8; maske++) {
    const m = qrMatris(kodlar, surum, maske);
    const ceza = qrCeza(m);
    if (ceza < enIyiCeza) { enIyi = m; enIyiCeza = ceza; }
  }
  return enIyi;
}

/* Matris -> SVG. Her zaman beyaz zemin üstüne siyah (koyu temada da okutulabilsin).
   kenar: sessiz bölge (modül), standart en az 4. */
function qrSvg(matris, { kenar = 4, baslik = "QR kod" } = {}) {
  const boyut = matris.length + kenar * 2;
  let yol = "";
  matris.forEach((satir, y) => satir.forEach((koyu, x) => { if (koyu) yol += "M" + (x + kenar) + " " + (y + kenar) + "h1v1h-1z"; }));
  const kacis = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + boyut + " " + boyut + '" shape-rendering="crispEdges" role="img" aria-label="' + kacis(baslik) + '">' +
    "<title>" + kacis(baslik) + "</title>" +
    '<rect width="100%" height="100%" fill="#ffffff"/><path fill="#000000" d="' + yol + '"/></svg>';
}

if (typeof module !== "undefined") {
  module.exports = {
    QR_EN_BUYUK_SURUM, gfCarp, rsBolen, rsKalan, qrHamModul, qrVeriBayti, qrHizalamaKonumlari, qrSurumSec,
    qrVeriKodlari, qrHataDuzeltmeEkle, qrBicimBitleri, qrMatris, qrCeza, qrOlustur, qrSvg, utf8Baytlar,
  };
}
