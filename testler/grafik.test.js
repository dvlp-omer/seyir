// Grafikler: üretilen HTML / SVG'nin kuralları.  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, require("../js/mantik.js"), require("../js/rapor.js"));
const g = require("../js/grafik.js");

test("sutunYolu: üstte 4px yuvarlak köşe, tabanda düz; sıfır yükseklikte çizim yok", () => {
  const yol = g.sutunYolu(10, 50, 20, 100);
  assert.match(yol, /^M10 150V54Q10 50 14 50H26Q30 50 30 54V150Z$/);
  assert.equal(g.sutunYolu(10, 50, 20, 0), "");
  assert.match(g.sutunYolu(0, 0, 20, 2), /V2Q0 0 2 0/, "kısa çubukta köşe yüksekliği aşmaz");
});

test("sutunGrafigi: iki seride açıklama var, çubuklar en çok 24px, her grupta ipucu, tek eksen", () => {
  const html = g.sutunGrafigi({
    etiketler: ["Eki", "Kas"], baslik: "Gelir ve gider",
    seriler: [{ ad: "Gelir", sinif: "seri-1", degerler: [0, 10000] }, { ad: "Gider", sinif: "seri-2", degerler: [700, 2500] }],
    bicim: (d) => "₺" + d,
  });
  assert.match(html, /grafik-aciklama/);
  assert.equal((html.match(/<title>/g) || []).length, 2);
  assert.match(html, /<title>Kas · Gelir: ₺10000 · Gider: ₺2500<\/title>/);
  assert.match(html, /aria-label="Gelir ve gider"/);
  assert.match(html, />10 bin</, "eksen 10.000'e ulaşınca kısa biçim");
  for (const d of html.matchAll(/d="M([\d.]+) [\d.]+V[\d.]+Q[\d.]+ [\d.]+ [\d.]+ [\d.]+H[\d.]+Q([\d.]+)/g)) {
    assert.ok(Number(d[2]) - Number(d[1]) <= 24.01, "çubuk 24px'ten kalın");
  }
  // Yazı rengi seri sınıfı taşımaz: seri sınıfı yalnızca çubuklarda ve açıklama işaretinde
  assert.doesNotMatch(html, /<text class="[^"]*seri-/);
});

test("sutunGrafigi: tek seride açıklama kutusu yok (başlık söyler)", () => {
  const html = g.sutunGrafigi({ etiketler: ["A"], seriler: [{ ad: "X", sinif: "seri-1", degerler: [3] }] });
  assert.doesNotMatch(html, /grafik-aciklama/);
});

test("yatayCubuklar: oranlar en büyüğe göre; sıfır değerde dolgu yok; değer metni ve ipucu kaçışlı", () => {
  const html = g.yatayCubuklar([{ etiket: "A<b>", deger: 5, metin: "5" }, { etiket: "B", deger: 0, metin: "0" }, { etiket: "C", deger: 10, metin: "10" }]);
  assert.match(html, /width:50\.0%/);
  assert.match(html, /width:100\.0%/);
  assert.equal((html.match(/ycubuk-dolgu/g) || []).length, 2);
  assert.match(html, /A&lt;b&gt;/);
  assert.doesNotMatch(html, /<b>/);
  assert.match(g.yatayCubuklar([{ etiket: "X", deger: 40, metin: "%40" }], { enBuyuk: 100 }), /width:40\.0%/);
});

test("tabloGorunumu ve sayiKutulari: başlıklar, ilk sütun satır başlığı, kaçış", () => {
  const t = g.tabloGorunumu(["Ay", "Gelir"], [["Kasım", "₺10.000"]]);
  assert.match(t, /<summary>Tablo olarak göster<\/summary>/);
  assert.match(t, /<th scope="row">Kasım<\/th><td>₺10.000<\/td>/);
  assert.match(g.sayiKutulari([{ deger: 3, etiket: "Geciken", durum: "uyari" }]), /rapor-sayi uyari"><b>3<\/b><span>Geciken/);
});

test("sutunGrafigi: genişlik kaba göre (300–640 arası); dar ekranda viewBox daralır", () => {
  const ciz = (en) => g.sutunGrafigi({ etiketler: ["A", "B"], seriler: [{ ad: "X", sinif: "seri-1", degerler: [1, 2] }], en });
  assert.match(ciz(330), /viewBox="0 0 330 240"/);
  assert.match(ciz(100), /viewBox="0 0 300 240"/);
  assert.match(ciz(2000), /viewBox="0 0 640 240"/);
  assert.match(ciz(), /viewBox="0 0 640 240"/);
});
