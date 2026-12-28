// Raporlar: saf mantık testleri.  npm test
// rapor.js diğer modüllerin fonksiyonlarını kullanır; tarayıcıdaki gibi global verilir.
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, require("../js/mantik.js"), require("../js/butce.js"), require("../js/paydas.js"),
  require("../js/malzeme.js"), require("../js/proje.js"));
const r = require("../js/rapor.js");

const BUGUN = "2026-11-30";
const uyeler = [{ id: "u1", ad: "Deniz Kaya" }, { id: "u2", ad: "Elif Aydın" }, { id: "u3", ad: "Mert Şahin" }];

test("ay yardımcıları: ekle, yaz, son aylar, ayın son günü", () => {
  assert.equal(r.ayEkle("2026-11", 2), "2027-01");
  assert.equal(r.ayEkle("2026-01", -1), "2025-12");
  assert.equal(r.ayEkle("2026-03", -14), "2025-01");
  assert.equal(r.ayMetni("2026-11"), "Kasım 2026");
  assert.deepEqual(r.sonAylar(BUGUN, 3), ["2026-11", "2026-10", "2026-09"]);
  assert.equal(r.ayinSonGunu("2026-02"), "2026-02-28");
  assert.equal(r.ayinSonGunu("2028-02"), "2028-02-29");
  assert.equal(r.ayinSonGunu("2026-12"), "2026-12-31");
});

test("aylikButce: son 6 ay eskiden yeniye; tarihi olmayan kalem oluşturulduğu aya sayılır", () => {
  const kalemler = [
    { tur: "gelir", tutar: 10000, tarih: "2026-11-02" },
    { tur: "gider", tutar: 2500, tarih: "2026-11-15" },
    { tur: "gider", tutar: 700, tarih: "", olusturma: "2026-10-05T10:00:00Z" },
    { tur: "gider", tutar: 999, tarih: "2026-04-01" }, // pencerenin dışında
  ];
  const aylar = r.aylikButce(kalemler, "2026-11");
  assert.deepEqual(aylar.map((a) => a.ay), ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
  assert.deepEqual(aylar.at(-1), { ay: "2026-11", gelir: 10000, gider: 2500 });
  assert.deepEqual(aylar.at(-2), { ay: "2026-10", gelir: 0, gider: 700 });
  assert.equal(r.ayinKalemleri(kalemler, "2026-11").length, 2);
});

test("gorevRaporu: durum sayıları, geciken, bu ay eklenen / teslimi olan, kişi başına sıralı", () => {
  const gorevler = [
    { durum: "bitti", sorumlu_id: "u1", bitis_tarihi: "2026-11-10", olusturma: "2026-11-01T09:00:00Z" },
    { durum: "bitti", sorumlu_id: "u1", bitis_tarihi: "2026-10-10", olusturma: "2026-10-01T09:00:00Z" },
    { durum: "yapiliyor", sorumlu_id: "u2", bitis_tarihi: "2026-11-20", olusturma: "2026-11-03T09:00:00Z" },
    { durum: "yapilacak", sorumlu_id: "", bitis_tarihi: "2026-12-05", olusturma: "2026-11-04T09:00:00Z" },
    { durum: "yapilacak", sorumlu_id: "silinmis", bitis_tarihi: "", olusturma: "2026-09-04T09:00:00Z" },
  ];
  const g = r.gorevRaporu(gorevler, uyeler, "2026-11", BUGUN);
  assert.deepEqual(g.sayilar, { yapilacak: 2, yapiliyor: 1, bitti: 2 });
  assert.equal(g.toplam, 5);
  assert.equal(g.geciken, 1, "yalnızca u2'nin 20 Kasım görevi");
  assert.equal(g.buAyEklenen, 3);
  assert.equal(g.buAyTeslimi, 2);
  assert.equal(g.buAyTeslimiBiten, 1);
  assert.equal(g.sorumsuzAcik, 2, "sorumlusu yok ya da silinmiş");
  assert.deepEqual(g.kisiler.map((k) => [k.ad, k.acik, k.biten]), [["Deniz Kaya", 0, 2], ["Elif Aydın", 1, 0]]);
});

test("bulusmaRaporu: ayın toplantı / etkinlikleri; yalnızca yoklamalı geçmiş buluşmalardan katılım", () => {
  const toplantilar = [
    { tarih: "2026-11-05", katilimci_idler: ["u1", "u2"] },
    { tarih: "2026-11-19", katilimci_idler: ["u1"] },
    { tarih: "2026-10-19", katilimci_idler: ["u3"] },
  ];
  const etkinlikler = [{ tarih: "2026-11-25", katilimci_idler: [] }];
  const b = r.bulusmaRaporu(toplantilar, etkinlikler, uyeler, "2026-11", BUGUN);
  assert.equal(b.toplanti, 2);
  assert.equal(b.etkinlik, 1);
  assert.equal(b.yoklamali, 2);
  assert.deepEqual(b.oranlar.map((o) => [o.ad, o.yuzde]), [["Deniz Kaya", 100], ["Elif Aydın", 50], ["Mert Şahin", 0]]);
  assert.equal(b.ortalamaKatilim, 50);
  assert.equal(r.bulusmaRaporu([], [], uyeler, "2026-11", BUGUN).ortalamaKatilim, null);
});

test("sonTarihRaporu: bu ay, tamamlanan, kaçırılan; önümüzdeki 30 gün en çok 5", () => {
  const s = r.sonTarihRaporu([
    { tarih: "2026-11-10", tamamlandi: true },
    { tarih: "2026-11-12", tamamlandi: false },
    { tarih: "2026-11-30", tamamlandi: false },
    { tarih: "2026-12-15", tamamlandi: false, baslik: "Rapor" },
    { tarih: "2027-02-01", tamamlandi: false },
  ], "2026-11", BUGUN);
  assert.deepEqual([s.buAy, s.tamamlanan, s.kacirilan], [3, 1, 1]);
  assert.deepEqual(s.yaklasan.map((x) => x.tarih), ["2026-11-30", "2026-12-15"]);
});

test("paydasHunisi: aşama sırasıyla sayı ve tutar; bilinmeyen aşama aday sayılır", () => {
  const h = r.paydasHunisi([
    { asama: "gorusme", tutar: 20000 }, { asama: "gorusme", tutar: 5000 }, { asama: "anlasildi", tutar: 40000 }, { asama: "x", tutar: 0 },
  ]);
  assert.deepEqual(h.map((x) => x.asama), ["aday", "iletisimde", "gorusme", "anlasildi", "olmadi"]);
  assert.deepEqual(h.find((x) => x.asama === "gorusme"), { asama: "gorusme", etiket: h.find((x) => x.asama === "gorusme").etiket, sayi: 2, tutar: 25000 });
  assert.equal(h[0].sayi, 1);
});

test("malzemeRaporu ve projeRaporu", () => {
  const m = r.malzemeRaporu([
    { durum: "yolda", adet: 2, birim_fiyat: 1000, beklenen_tarih: "2026-11-20" },
    { durum: "geldi", adet: 1, birim_fiyat: 500 },
  ], BUGUN);
  assert.equal(m.toplam, 2);
  assert.equal(m.deger, 2500);
  assert.equal(m.bekleyenTutar, 2000);
  assert.equal(m.geciken, 1);
  assert.equal(m.sayilar.find((x) => x.durum === "yolda").sayi, 1);

  const p = r.projeRaporu(
    [{ id: "p1", ad: "Araç", durum: "devam", bitis: "2026-11-20" }, { id: "p2", ad: "Bitti", durum: "tamamlandi" }],
    [{ proje_id: "p1", durum: "bitti" }, { proje_id: "p1", durum: "yapilacak" }], BUGUN);
  assert.equal(p.acik, 1);
  assert.equal(p.tamamlanan, 1);
  assert.deepEqual(p.acikProjeler.map((x) => [x.ad, x.yuzde, x.gecikti]), [["Araç", 50, true]]);
});

test("guzelOlcek: temiz adımlar, 0'dan başlar, en büyüğü kapsar; eksenSayisi tek biçim", () => {
  assert.deepEqual(r.guzelOlcek(10000).cizgiler, [0, 2500, 5000, 7500, 10000]);
  assert.deepEqual(r.guzelOlcek(37).cizgiler, [0, 10, 20, 30, 40]);
  assert.equal(r.guzelOlcek(0).ust, 4);
  for (const n of [3, 99, 1234, 98765, 2500000]) assert.ok(r.guzelOlcek(n).ust >= n);
  assert.equal(r.eksenSayisi(2500, false), "2.500");
  assert.equal(r.eksenSayisi(25000, true), "25 bin");
  assert.equal(r.eksenSayisi(1250000, true), "1,3 mn");
  assert.equal(r.eksenSayisi(0, true), "0");
});

test("musteriRaporu: işler duruma göre ayrılır; sorumlu, tarih ve açıklama DIŞARI çıkmaz; çıkarılan iş yüzdeye de girmez", () => {
  const g = (id, durum, bitis_tarihi = "", proje_id = "p") => ({ id, baslik: "İş " + id, durum, bitis_tarihi, proje_id, sorumlu_id: "u1", aciklama: "iç not" });
  const proje = { id: "p", durum: "devam" };
  const gorevler = [g("1", "bitti", "2026-12-05"), g("2", "bitti", "2026-12-01"), g("3", "yapiliyor"), g("4", "yapilacak"), g("5", "bozuk"), g("6", "bitti", "", "baska")];
  const s = r.musteriRaporu(proje, gorevler);
  assert.deepEqual([s.bitenler, s.surenler, s.siradakiler].map((l) => l.map((x) => x.id)), [["2", "1"], ["3"], ["4", "5"]]);
  assert.deepEqual([s.biten, s.toplam, s.yuzde], [2, 5, 40]);
  for (const is of [...s.bitenler, ...s.surenler, ...s.siradakiler]) assert.deepEqual(Object.keys(is), ["id", "baslik"]);
  const kalan = r.musteriRaporu(proje, gorevler, ["4", "5", "3"]);
  assert.deepEqual([kalan.biten, kalan.toplam, kalan.yuzde], [2, 2, 100]);
  assert.equal(r.musteriRaporu(proje, []).toplam, 0);
});
