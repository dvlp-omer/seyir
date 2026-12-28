// Yönetici özeti hesapları (js/yonetici.js) ve örnek şirket verisi (js/ornek-sirket.js).  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, require("../js/mantik.js"), require("../js/veri.js"), require("../js/kisiler.js"), require("../js/kurum.js"),
  require("../js/butce.js"), require("../js/paydas.js"), require("../js/proje.js"));
const y = require("../js/yonetici.js");
const { ornekSirketYukle } = require("../js/ornek-sirket.js");
const { ornekTuru, ornekOneki } = require("../js/kolaylik.js");

const BUGUN = "2026-12-28";
const proje = (ek) => ({ id: "p", ad: "Proje", durum: "devam", baslangic: "2026-12-08", bitis: "2027-01-17", ...ek }); // 40 günün 20'si geçti
const gorev = (durum, bitis = "") => ({ proje_id: "p", durum, bitis_tarihi: bitis });
const seviye = (p, g) => y.projeSagligi(p, g, BUGUN).seviye;

test("gecenSureYuzdesi: sınırlar 0-100; tarih eksikse null", () => {
  assert.equal(y.gecenSureYuzdesi(proje(), BUGUN), 50);
  assert.equal(y.gecenSureYuzdesi(proje({ baslangic: "2027-01-01" }), BUGUN), 0);
  assert.equal(y.gecenSureYuzdesi(proje({ bitis: "2026-12-20" }), BUGUN), 100);
  assert.equal(y.gecenSureYuzdesi(proje({ baslangic: "" }), BUGUN), null);
  assert.equal(y.gecenSureYuzdesi(proje({ bitis: "2026-12-08" }), BUGUN), null);
});

test("projeSagligi: her durum ve nedeni", () => {
  const gecikti = y.projeSagligi(proje({ bitis: "2026-12-24" }), [gorev("bitti")], BUGUN);
  assert.deepEqual([gecikti.seviye, gecikti.neden], ["gecikti", "Teslim tarihi 4 gün geçti"]);
  assert.equal(seviye(proje({ bitis: BUGUN }), [gorev("bitti")]), "yolunda", "teslim günü henüz gecikme değil");
  assert.equal(seviye(proje({ durum: "beklemede" }), [gorev("yapilacak", "2026-12-01")]), "beklemede");
  assert.equal(seviye(proje({ durum: "beklemede", bitis: "2026-12-01" }), []), "gecikti");
  assert.equal(seviye(proje(), []), "belirsiz");
  const gorevli = y.projeSagligi(proje(), [gorev("bitti"), gorev("yapiliyor", "2026-12-27")], BUGUN);
  assert.deepEqual([gorevli.seviye, gorevli.neden, gorevli.yuzde], ["riskli", "1 görevi gecikmiş", 50]);
  // Süre %50: iş %25 ise tam sınırda (riskli), %33 ise değil
  const dort = (biten) => Array.from({ length: 4 }, (_, i) => gorev(i < biten ? "bitti" : "yapilacak"));
  assert.equal(y.projeSagligi(proje(), dort(1), BUGUN).neden, "Süre %50, iş %25");
  assert.equal(seviye(proje(), [gorev("bitti"), gorev("yapilacak"), gorev("yapilacak")]), "yolunda");
});

test("projeSaglikListesi: yalnızca açık projeler; en acil üstte", () => {
  const projeler = [
    proje({ id: "a", ad: "Yolunda" }), proje({ id: "b", ad: "Geç", bitis: "2026-12-01" }),
    proje({ id: "c", ad: "Bitmiş", durum: "tamamlandi" }), proje({ id: "d", ad: "Riskli" }),
  ];
  const gorevler = [{ ...gorev("bitti"), proje_id: "a" }, { ...gorev("yapilacak", "2026-12-01"), proje_id: "d" }];
  assert.deepEqual(y.projeSaglikListesi(projeler, gorevler, BUGUN).map((s) => s.proje.ad), ["Geç", "Riskli", "Yolunda"]);
});

test("son30Gun: sınır günleri tek döneme düşer; gelecek ve çok eski kalem sayılmaz", () => {
  const k = (tarih, tutar, tur = "gelir") => ({ tur, tutar, tarih });
  const s = y.son30Gun([
    k("2026-12-28", 100), k("2026-11-29", 10), k("2026-11-28", 1000), k("2026-10-30", 500, "gider"), k("2026-10-29", 9999), k("2026-12-29", 9999),
    { tur: "gider", tutar: 30, tarih: "", olusturma: "2026-12-10T09:00:00Z" },
  ], BUGUN);
  assert.deepEqual(s.simdi, { gelir: 110, gider: 30, kalan: 80 });
  assert.deepEqual(s.onceki, { gelir: 1000, gider: 500, kalan: 500 });
});

test("örnek adresi: ?ornek=sirket şirketi açar, ayrı ön ek kullanır", () => {
  assert.equal(ornekTuru("?ornek=sirket&dil=en"), "sirket");
  for (const arama of ["?ornek=1", "?ornek", "", undefined]) assert.equal(ornekTuru(arama), "takim");
  assert.notEqual(ornekOneki("?ornek=sirket"), ornekOneki("?ornek=1"));
});

test("örnek şirket: hangi gün açılırsa açılsın dolu ve tutarlı", async () => {
  for (const gun of ["2026-12-28", "2027-01-01", "2028-02-29"]) {
    const kutu = {};
    const depo = yerelDepoOlustur({ getItem: (a) => kutu[a] ?? null, setItem: (a, d) => { kutu[a] = String(d); } });
    const takim = await ornekSirketYukle(depo, gun);
    const oku = (ad) => depo.listele(ad, { takim_id: takim.id });
    assert.equal(kurumAyarlari(takim).tur, "sirket");
    const [projeler, gorevler, uyeler, musteriler, butce] = await Promise.all(["projeler", "gorevler", "uyeler", "paydaslar", "butce_kalemleri"].map(oku));
    // Yönetici özetinin göstermek istediği dört durum da var
    assert.deepEqual(y.projeSaglikListesi(projeler, gorevler, gun).map((s) => s.seviye), ["gecikti", "riskli", "beklemede", "yolunda"], gun);
    const para = y.son30Gun(butce, gun);
    assert.ok(para.simdi.kalan > 0 && para.onceki.kalan > 0);
    // Bağlar gerçek kayıtlara gidiyor
    const idler = (l) => new Set(l.map((x) => x.id));
    for (const g of gorevler) {
      assert.ok(!g.sorumlu_id || idler(uyeler).has(g.sorumlu_id), g.baslik);
      assert.ok(!g.proje_id || idler(projeler).has(g.proje_id), g.baslik);
    }
    for (const p of projeler) assert.ok(!p.paydas_id || idler(musteriler).has(p.paydas_id), p.ad);
    for (const k of butce) assert.ok(kategoriler("sirket").includes(k.kategori), k.kategori);
    // Talepler: onaylananın gideri bütçede; planlardan biri aşılmış
    const talepler = await oku("talepler");
    assert.deepEqual(talepler.map((t) => t.durum).sort(), ["bekliyor", "bekliyor", "bekliyor", "onaylandi", "onaylandi", "reddedildi"]);
    assert.deepEqual((await oku("izin_gunleri")).map((i) => i.id), talepler.filter((t) => t.tur === "izin" && t.durum === "onaylandi").map((t) => t.id));
    const onayli = talepler.find((t) => t.durum === "onaylandi" && t.tur !== "izin");
    assert.equal(butce.find((k) => k.id === onayli.butce_kalem_id).tutar, onayli.tutar);
    const planlar = projeButceleri(projeler, await oku("proje_butceleri"), butce);
    assert.deepEqual(planlar.map((b) => b.asildi), [true, false, false]);
    for (const k of await oku("kisiler")) assert.match(k.telefon, /^9050000000\d\d$/);
  }
});
