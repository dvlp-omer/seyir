// QR üretici (js/qr.js).  npm test
// Ayrıca bağımsız bir okuyucuyla (jsQR) 567 kod çözülerek denendi: ozel/qr-test/coz.cjs (depoda yok).
const test = require("node:test");
const assert = require("node:assert/strict");
const q = require("../js/qr.js");

test("Reed–Solomon: bilinen örnek (1-M, 'HELLO WORLD' veri baytları)", () => {
  const veri = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(q.rsKalan(veri, q.rsBolen(10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  assert.equal(q.gfCarp(0, 7), 0);
  assert.equal(q.gfCarp(2, 0x80), 0x1d, "taşma 0x11D ile indirgenir");
});

test("biçim bilgisi: düzey M, maske 0–7 standart tablodaki değerler", () => {
  const beklenen = ["101010000010010", "101000100100101", "101111001111100", "101101101001011",
    "100010111111001", "100000011001110", "100111110010111", "100101010100000"];
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map((m) => q.qrBicimBitleri(m).toString(2).padStart(15, "0")), beklenen);
});

test("sürüm ve kapasite: bayt kipinde düzey M sınırları; çok uzun metin reddedilir", () => {
  const kapasite = { 1: 14, 2: 26, 4: 62, 7: 122, 9: 180, 10: 213, 15: 412 };
  for (const [surum, bayt] of Object.entries(kapasite)) {
    assert.equal(q.qrSurumSec(bayt), Number(surum), bayt + " bayt");
    if (Number(surum) < 15) assert.equal(q.qrSurumSec(bayt + 1), Number(surum) + 1, bayt + 1 + " bayt");
  }
  assert.throws(() => q.qrSurumSec(413), /QR_COK_UZUN/);
  assert.deepEqual(q.qrHizalamaKonumlari(1), []);
  assert.deepEqual(q.qrHizalamaKonumlari(7), [6, 22, 38]);
  assert.deepEqual(q.qrHizalamaKonumlari(14), [6, 26, 46, 66]);
  assert.equal(q.qrHamModul(1), 208);
  assert.deepEqual(q.utf8Baytlar("ğ"), [0xc4, 0x9f]);
});

test("matris: boyut, üç bulucu, zamanlama, koyu modül; başvuru bağlantısı küçük kalır", () => {
  const baglanti = "https://seyir-takim.vercel.app/basvuru#0123456789abcdef";
  const m = q.qrOlustur(baglanti);
  const n = m.length;
  assert.ok(n <= 4 * 4 + 17, "sürüm 4 ya da altı: " + n);
  for (const [x0, y0] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    for (let d = 0; d < 7; d++) {
      assert.equal(m[y0][x0 + d], true, "bulucu üst kenar");
      assert.equal(m[y0 + 6][x0 + d], true, "bulucu alt kenar");
    }
    assert.equal(m[y0 + 1][x0 + 1], false, "bulucu iç halka açık");
    assert.equal(m[y0 + 3][x0 + 3], true, "bulucu merkezi koyu");
  }
  for (let i = 8; i < n - 8; i++) assert.equal(m[6][i], i % 2 === 0, "zamanlama " + i);
  assert.equal(m[n - 8][8], true, "her zaman koyu modül");
  // Aynı girdi aynı kodu verir; maske seçimi en düşük cezalıyı alır
  assert.deepEqual(q.qrOlustur(baglanti), m);
  const cezalar = [0, 1, 2, 3, 4, 5, 6, 7].map((maske) => q.qrCeza(q.qrOlustur(baglanti, { maske })));
  assert.equal(q.qrCeza(m), Math.min(...cezalar));
});

test("SVG: beyaz zemin, siyah modüller, 4 modül sessiz bölge, başlık kaçışlı", () => {
  const m = q.qrOlustur("a");
  const svg = q.qrSvg(m, { baslik: "<Form> & QR" });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 29 29"/);
  assert.match(svg, /fill="#ffffff"/);
  assert.match(svg, /<path fill="#000000" d="M4 4h1v1h-1z/);
  assert.match(svg, /<title>&lt;Form&gt; &amp; QR<\/title>/);
  assert.doesNotMatch(svg, /<script/i);
});
