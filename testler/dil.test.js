// İngilizce arayüz: dil seçimi, çeviri motoru (js/dil.js) ve sözlük (js/dil-en.js).  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, { GOREV_DURUMLARI: require("../js/mantik.js").GOREV_DURUMLARI });
const fs = require("node:fs");
const path = require("node:path");
const { dilSec, tarihMetniCevir, metniCevir, DILLER } = require("../js/dil.js");
const { EN_SOZLUK, EN_KALIPLAR } = require("../js/dil-en.js");

const KOK = path.join(__dirname, "..");
const sozluk = new Map(Object.entries(EN_SOZLUK));
const cevir = (metin) => metniCevir(metin, sozluk, EN_KALIPLAR);

test("dilSec: adresteki ?dil= > kayıtlı tercih > Türkçe", () => {
  assert.equal(dilSec("?dil=en", "tr"), "en");
  assert.equal(dilSec("?ornek&dil=tr", "en"), "tr");
  assert.equal(dilSec("", "en"), "en");
  assert.equal(dilSec("?dil=fr", null), "tr");
  assert.equal(dilSec("", "xx"), "tr");
  assert.deepEqual(DILLER.map((d) => d.deger), ["tr", "en"]);
});

test("tarihMetniCevir: yalnızca tarih parçalarından oluşan metin; gün adı başa", () => {
  assert.equal(tarihMetniCevir("25 Kasım 2026 Çarşamba"), "Wednesday, 25 November 2026");
  assert.equal(tarihMetniCevir("25 Kasım 2026"), "25 November 2026");
  assert.equal(tarihMetniCevir("Kasım 2026"), "November 2026");
  assert.equal(tarihMetniCevir("25 Kas"), "25 Nov");
  assert.equal(tarihMetniCevir("Pzt"), "Mon");
  assert.equal(tarihMetniCevir("Cuma"), "Friday");
  for (const degil of ["2026", "Kasım ayında", "Görev", "", "1 2 3"]) assert.equal(tarihMetniCevir(degil), null, degil);
});

test("metniCevir: birebir, boşluk korunur, bilinmeyen (kullanıcı verisi) olduğu gibi kalır", () => {
  assert.equal(cevir("Kaydet"), "Save");
  assert.equal(cevir("  Kaydet \n"), "  Save \n");
  assert.equal(cevir("Motor testi yapılacak"), "Motor testi yapılacak");
  assert.equal(cevir("12:30"), "12:30");
  assert.equal(cevir(""), "");
  assert.equal(cevir(null), null);
});

test("metniCevir: kalıplar ve boşluklarının çevirisi (tarih, sözlük sözcüğü)", () => {
  assert.equal(cevir("3 gün kaldı"), "3 days left");
  assert.equal(cevir("1 gün kaldı"), "1 day left");
  assert.equal(cevir("Bekleyen (3)"), "Pending (3)");
  assert.equal(cevir("Son tarih · İzin / başvuru"), "Deadline · Permit / application");
  assert.equal(cevir("Düzenle: Motor siparişi"), "Edit: Motor siparişi", "kayıt adı çevrilmez");
  assert.equal(cevir('"Motor siparişi" silinsin mi?'), 'Delete "Motor siparişi"?');
  assert.equal(cevir("1 / 6 görev bitti · %17"), "1 / 6 tasks done · 17%");
  assert.equal(cevir("%100"), "100%");
  assert.equal(cevir("Gönderim — 30 Kasım 2026"), "Send — 30 November 2026");
  assert.equal(cevir("Kasım 2026 takvimi"), "November 2026 calendar");
  assert.equal(cevir("· Görev değiştirildi (başlık, durum ve 2 alan daha): “Motor”"), "· Task changed (title, status and 2 more): “Motor”");
});

test("metniCevir: sondaki noktalama, ayraçlı parçalar, çok satırlı onay soruları", () => {
  assert.equal(cevir("Kaydet…"), "Save…");
  assert.equal(cevir("Görev · Deniz Kaya"), "Task · Deniz Kaya");
  assert.equal(cevir("Davet kodu yenilensin mi?\nEski kod hemen geçersiz olur; zaten katılmış olanlar etkilenmez."),
    "Generate a new invite code?\nThe old code stops working right away; people who already joined aren't affected.");
  // İngilizcesi noktalamayla başlayan parça önceki boşluğu düşürür ("Undo . Activity" olmasın)
  assert.equal(cevir(" ile geri getirebilirsin. 180 günden eski işlemler silinir."), ". Activity older than 180 days is deleted.");
});

test("sözlük: İngilizce karşılıklarda Türkçe harf yok (bilerek bırakılanlar dışında)", () => {
  // Özel adlar, Türkçe örnekler ve belgenin Türkçe başlıkları bilerek kalır
  const izinli = new Set([
    "↑ ↓ ile seç, Enter ile aç, Esc ile kapat. Türkçe harf farkı önemsenmez (“gorev” = “görev”).",
    "Toplantı Tarihi, Tutanak Tarihi, Sonraki Toplantı, Katılımcılar, Devreden Kararlar, Kararlar, Görev Durumu",
    ". Numaralı satırlar (1. 2. ya da -) ayrı madde olur. Başlık yazmadıysan cümlelere bakarım: “toplantı katılımcıları …”, “bir sonraki toplantı …”, “(1. toplantı, Karar 3) …” ya da sonu “devreden” olan satırlar kendi yerine, geri kalanı kararlara gider. Sonucu aşağıda elle düzeltebilirsin.",
    "Türkçe",
  ]);
  const turkce = Object.entries(EN_SOZLUK).filter(([tr, en]) => /[çğıöşüÇĞİÖŞÜ]/.test(en) && !izinli.has(tr));
  assert.deepEqual(turkce, []);
  for (const [tr, en] of Object.entries(EN_SOZLUK)) {
    assert.equal(typeof en, "string", tr);
    assert.ok(en.length > 0, "boş karşılık: " + tr);
    assert.equal(tr, tr.trim(), "anahtarın başında / sonunda boşluk: " + JSON.stringify(tr));
  }
});

test("sözlük: aynı anahtar iki kez yazılmamış (sonraki öncekini sessizce ezerdi)", () => {
  const kaynak = fs.readFileSync(path.join(KOK, "js/dil-en.js"), "utf8");
  const govde = kaynak.slice(kaynak.indexOf("const EN_SOZLUK"), kaynak.indexOf("const EN_KALIPLAR"));
  const anahtarlar = [...govde.matchAll(/^\s+("(?:[^"\\]|\\.)*"):/gm)].map((e) => JSON.parse(e[1]));
  const tekrar = anahtarlar.filter((a, i) => anahtarlar.indexOf(a) !== i);
  assert.deepEqual(tekrar, []);
  assert.equal(anahtarlar.length, Object.keys(EN_SOZLUK).length);
});

test("kalıplar: hepsi baştan sona bağlı (^…$); genel kalıplar en sonda", () => {
  for (const [desen, hedef] of EN_KALIPLAR) {
    assert.ok(desen instanceof RegExp, String(desen));
    assert.ok(desen.source.startsWith("^") && desen.source.endsWith("$"), "bağlı değil: " + desen);
    assert.ok(typeof hedef === "string" || typeof hedef === "function", String(desen));
  }
  const kaynak = fs.readFileSync(path.join(KOK, "js/dil-en.js"), "utf8");
  const genel = kaynak.indexOf("Genel kalıplar: EN SONDA");
  assert.ok(genel > 0);
  assert.equal((kaynak.slice(genel).match(/^\s+\[\//gm) || []).length, 3, "genel bölümden sonra yalnızca 3 genel kalıp");
});

test("kapsam: menü, ekran başlıkları, durum ve tür adları, kurum sözcükleri, hata mesajları çevrili", () => {
  const kaynaklar = fs.readdirSync(path.join(KOK, "js/ekranlar")).map((f) => fs.readFileSync(path.join(KOK, "js/ekranlar", f), "utf8")).join("\n");
  // Ekran başlıkları ve menü adları (sabit olanlar); menü adının bağlamlı karşılığı varsa o kullanılır
  for (const e of kaynaklar.matchAll(/^\s+(baslik|kisaAd): "([^"]+)",$/gm)) {
    const tr = e[2];
    assert.ok(sozluk.has(tr) || sozluk.has("menu|" + tr), e[1] + ": " + tr);
  }
  const uygulama = fs.readFileSync(path.join(KOK, "js/uygulama.js"), "utf8");
  for (const e of uygulama.slice(uygulama.indexOf("const MENU_GRUPLARI"), uygulama.indexOf("let altCubuktakiler")).matchAll(/baslik: "([^"]+)"/g)) {
    assert.ok(sozluk.has(e[1]), "menü grubu: " + e[1]);
  }
  // Ayarlar > Menüdeki bölümler: kapatılabilen her bölümün açıklaması var ve çevrili
  const { BILINEN_SEKMELER, KAPATILAMAZ } = require("../js/kurum.js");
  const blok = kaynaklar.slice(kaynaklar.indexOf("const BOLUM_ACIKLAMALARI"), kaynaklar.indexOf("function bolumlerKartiHtml"));
  const aciklamalar = new Map([...blok.matchAll(/^  (\w+): "([^"]+)",$/gm)].map((e) => [e[1], e[2]]));
  assert.deepEqual([...aciklamalar.keys()].sort(), BILINEN_SEKMELER.filter((ad) => !KAPATILAMAZ.includes(ad)).sort());
  for (const [ad, yazi] of aciklamalar) assert.ok(sozluk.has(yazi), "bölüm açıklaması: " + ad);
  // Seçenek listeleri (durumlar, türler, kategoriler, aşamalar, yetki düzeyleri)
  const kur = require("../js/kurum.js");
  for (const tur of Object.values(kur.SOZLUKLER)) {
    for (const [anahtar, deger] of Object.entries(tur)) {
      if (/^[A-ZÇĞİÖŞÜ]/.test(deger) && !["kurum"].includes(anahtar)) assert.ok(sozluk.has(deger), "kurum sözcüğü: " + deger);
    }
  }
  const secenekler = [
    ...require("../js/butce.js").BUTCE_TURLERI || [],
    ...Object.values(require("../js/yonetici.js").PROJE_SAGLIGI),
    ...require("../js/gorev-tablo.js").GOREV_TABLO_SUZGECLERI, ...require("../js/gorev-tablo.js").GOREV_TABLO_SUTUNLARI,
    ...require("../js/talep.js").IZIN_TURLERI, ...require("../js/talep.js").TALEP_TURLERI, ...Object.values(require("../js/talep.js").TALEP_DURUMLARI),
    ...require("../js/yetki.js").YETKI_ETIKETLERI ? Object.values(require("../js/yetki.js").YETKI_ETIKETLERI).map((etiket) => ({ etiket })) : [],
  ];
  for (const s of secenekler) assert.ok(sozluk.has(s.etiket), "seçenek: " + s.etiket);
  // Veritabanı ve Supabase hata mesajlarının Türkçeleri
  const oturum = fs.readFileSync(path.join(KOK, "js/oturum.js"), "utf8");
  for (const e of oturum.matchAll(/OTURUM_HATALARI\["[^"]+"\] = "([^"]+)";/g)) assert.ok(sozluk.has(e[1]), "oturum hatası: " + e[1]);
  const { BASVURU_HATALARI, BASVURU_DURUMLARI } = require("../js/basvuru.js");
  for (const m of [...Object.values(BASVURU_HATALARI), ...BASVURU_DURUMLARI.map((d) => d.etiket)]) assert.ok(sozluk.has(m), "başvuru: " + m);
  const { TEMA_SECENEKLERI } = (() => { const s = fs.readFileSync(path.join(KOK, "js/tema.js"), "utf8"); return { TEMA_SECENEKLERI: [...s.matchAll(/etiket: "([^"]+)"/g)].map((e) => e[1]) }; })();
  for (const t of TEMA_SECENEKLERI) assert.ok(sozluk.has(t), "tema: " + t);
});

test("yükleme sırası: dil.js başta; sözlük ve çevirici ekranlardan önce; çevrimdışı önbellekte", () => {
  const html = fs.readFileSync(path.join(KOK, "uygulama.html"), "utf8");
  const bas = html.slice(0, html.indexOf("</head>"));
  assert.ok(bas.indexOf('src="js/dil.js"') > bas.indexOf('src="js/tema.js"'));
  const sira = (d) => html.indexOf('src="' + d + '"');
  assert.ok(sira("js/dil-en.js") < sira("js/ceviri.js") && sira("js/ceviri.js") < sira("js/veri.js") && sira("js/veri.js") < sira("js/uygulama.js"));
  const sw = fs.readFileSync(path.join(KOK, "sw.js"), "utf8");
  for (const d of ["js/dil.js", "js/dil-en.js", "js/ceviri.js"]) assert.ok(sw.includes('"' + d + '"'), d);
  // Çevirici kullanıcı metnine ve başkasına gidecek metne dokunmaz
  const ceviri = fs.readFileSync(path.join(KOK, "js/ceviri.js"), "utf8");
  assert.match(ceviri, /"TEXTAREA"/);
  assert.match(ceviri, /data-cevirme/);
  assert.match(ceviri, /if \(globalThis\.SEYIR_DIL !== "en"/);
});

test("kullanıcı verisi çevrilmez: korunan metin, kalıp boşluğundaki parça ve çok satırlı not", () => {
  const { kullaniciMetinleri, KULLANICI_ALANLARI } = require("../js/dil.js");
  const korunanlar = new Set(kullaniciMetinleri([
    { baslik: "Kargo", aciklama: "Tarih: yarın\nYer: Atölye" },
    { ad: "Cuma", kategori: "Kargo", tur: "gider", durum: "bitti", etiket: "üye" },
    { kararlar: [{ metin: "Tamam" }], gundem: ["Bütçe"] },
  ]));
  assert.ok(["Kargo", "Cuma", "Tamam", "Bütçe", "Tarih: yarın", "Yer: Atölye"].every((m) => korunanlar.has(m)));
  assert.ok(!korunanlar.has("üye") && !korunanlar.has("gider") && !korunanlar.has("bitti"), "seçenek değerleri korunmaz");
  assert.ok(!KULLANICI_ALANLARI.includes("kategori") && !KULLANICI_ALANLARI.includes("etiket"));
  const k = (m) => korunanlar.has(m);
  const cev = (m) => metniCevir(m, sozluk, EN_KALIPLAR, k);
  assert.equal(cev("Kargo"), "Kargo", "görev adı");
  assert.equal(cev("Cuma"), "Cuma", "kişi adı tarih sanılmaz");
  assert.equal(cev("Görev · Cuma"), "Task · Cuma");
  assert.equal(cev("Kargo — sensör"), "Kargo — sensör");
  assert.equal(cev("Tarih: yarın\nYer: Atölye"), "Tarih: yarın\nYer: Atölye");
  assert.equal(cev("Bütçe"), "Bütçe", "kayıttaki gündem maddesi");
  assert.equal(cev("Ayarlar"), "Settings", "korunmayan arayüz metni yine çevrilir");
  assert.equal(cevir("Kargo"), "Shipping", "korunan listesi verilmezse sözlük");
});

test("başkasına gidecek metin çeviriden korunur; gönderim sayacı çevrilir", () => {
  const mesajlar = fs.readFileSync(path.join(KOK, "js/ekranlar/mesajlar.js"), "utf8");
  assert.match(mesajlar, /<p id="mf-onizleme" data-cevirme>/, "grup mesajı önizlemesi (kopyalanan metin buradan okunur)");
  assert.equal((mesajlar.match(/class="sablon-onizleme"[^>]*data-cevirme/g) || []).length, 2, "şablon önizlemeleri");
  assert.equal(cevir("12/72 gönderildi"), "12/72 sent");
  const veri = fs.readFileSync(path.join(KOK, "js/veri.js"), "utf8");
  assert.match(veri, /globalThis\.seyirKayitlariGordu\(kayitlar, koleksiyon\)/, "veri katmanı okuduğu kayıtları bildirir");
});
