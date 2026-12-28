// Talepler ve onay (js/talep.js), proje bütçesi (js/butce.js).  npm test
// Yetki kuralları veritabanındadır; şema metni testler/guvenlik.test.js'te denetlenir.
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, require("../js/mantik.js"));
const t = require("../js/talep.js");
const { projeButceleri } = require("../js/butce.js");
const { yerelDepoOlustur, KOLEKSIYONLAR } = require("../js/veri.js");
Object.assign(global, { KOLEKSIYONLAR });
const { yedekYukle } = require("../js/yedek.js");

const talep = (id, durum, ek = {}) => ({ id, durum, tutar: 100, talep_eden_id: "ben", olusturma: "2026-12-0" + id + "T09:00:00Z", ...ek });

test("talepleriSirala: bekleyenler üstte (gereken tarihi yakın olan önce), sonra en yeni karar", () => {
  const liste = [
    talep("1", "onaylandi", { karar_zamani: "2026-12-10T09:00:00Z" }), talep("2", "bekliyor"),
    talep("3", "reddedildi", { karar_zamani: "2026-12-12T09:00:00Z" }), talep("4", "bekliyor", { gerekli_tarih: "2027-01-05" }),
    talep("5", "bekliyor", { gerekli_tarih: "2026-12-30" }),
  ];
  assert.deepEqual(t.talepleriSirala(liste).map((x) => x.id), ["5", "4", "2", "3", "1"]);
  assert.equal(liste[0].id, "1", "gelen liste değişmez");
});

test("talepOzeti: yalnızca bekleyen ve onaylanan sayılır", () => {
  assert.deepEqual(t.talepOzeti([talep("1", "bekliyor"), talep("2", "bekliyor", { tutar: "50" }), talep("3", "onaylandi"), talep("4", "reddedildi"), talep("5", "geri_cekildi")]),
    { bekleyen: { sayi: 2, tutar: 150 }, onaylanan: { sayi: 1, tutar: 100 } });
});

test("talepIzinleri: kimse kendi talebine karar veremez; sonuçlanan talep kapanır; yerelde tek kişi hepsini yapar", () => {
  const bekleyen = talep("1", "bekliyor");
  assert.deepEqual(t.talepIzinleri(bekleyen, "ben", true), { benim: true, duzenle: true, karar: false, iptal: false });
  assert.deepEqual(t.talepIzinleri(bekleyen, "baskasi", true), { benim: false, duzenle: false, karar: true, iptal: false });
  assert.deepEqual(t.talepIzinleri(bekleyen, "baskasi", false), { benim: false, duzenle: false, karar: false, iptal: false });
  assert.deepEqual(t.talepIzinleri(bekleyen, null, true), { benim: true, duzenle: true, karar: true, iptal: false });
  assert.deepEqual(t.talepIzinleri({ ...bekleyen, talep_eden_ad: "Onur Tekin" }, null, true), { benim: false, duzenle: false, karar: true, iptal: false });
  for (const durum of ["onaylandi", "reddedildi", "geri_cekildi"]) {
    for (const kim of ["ben", "baskasi", null]) {
      const i = t.talepIzinleri(talep("1", durum), kim, true);
      assert.ok(!i.duzenle && !i.karar, durum);
    }
  }
});

test("taleptenGider: tutar, kategori, proje ve talep eden bütçeye taşınır", () => {
  const g = t.taleptenGider({ baslik: "Telefon", tutar: 18000, kategori: "Donanım", proje_id: "p1", talep_eden_ad: "Onur Tekin" }, "2026-12-28");
  assert.deepEqual([g.tur, g.baslik, g.tutar, g.kategori, g.proje_id, g.odeyen, g.tarih], ["gider", "Telefon", 18000, "Donanım", "p1", "Onur Tekin", "2026-12-28"]);
});

test("projeButceleri: gelir sayılmaz; aşan üstte; tam plan kadar harcamak aşım değil; planı ve gideri olmayan çıkmaz", () => {
  const projeler = ["a", "b", "c", "d", "e"].map((id) => ({ id, ad: id }));
  const planlar = [["a", 1000], ["b", 1000], ["c", 1000], ["d", 0]].map(([proje_id, tutar]) => ({ proje_id, tutar }));
  const k = (proje_id, tutar, tur = "gider") => ({ proje_id, tutar, tur });
  const s = projeButceleri(projeler, planlar, [k("a", 400), k("a", 9999, "gelir"), k("b", 1500), k("c", 1000), k("d", 70), k("", 50), { tur: "gider", tutar: 5 }]);
  assert.deepEqual(s.map((b) => [b.proje.id, b.harcanan, b.fark, b.yuzde, b.asildi]),
    [["b", 1500, -500, 150, true], ["c", 1000, 0, 100, false], ["a", 400, 600, 40, false], ["d", 70, -70, null, false]]);
});

test("yedek: talepler buluta yüklenmez (onaylanmış talep yeniden onaya düşmesin), yerelde geri gelir", async () => {
  const veriler = Object.fromEntries(KOLEKSIYONLAR.map((k) => [k, []]));
  veriler.takimlar = [{ id: "T", ad: "Ekip" }];
  veriler.talepler = [{ ...talep("1", "onaylandi"), takim_id: "T" }];
  const yap = () => { const kutu = {}; return yerelDepoOlustur({ getItem: (a) => kutu[a] ?? null, setItem: (a, d) => { kutu[a] = d; } }); };
  const yerel = yap();
  assert.deepEqual(await yedekYukle(yerel, veriler), { eklenen: 2, atlanan: 0, alinmayan: 0 });
  assert.equal((await yerel.oku("talepler", "1")).durum, "onaylandi");
  const bulut = { ...yap(), tur: "supabase" };
  assert.deepEqual(await yedekYukle(bulut, veriler), { eklenen: 1, atlanan: 0, alinmayan: 1 });
  assert.deepEqual(await bulut.listele("talepler"), []);
});

const izin = (bas, bit, ek = {}) => ({ id: "i", tur: "izin", izin_turu: "yillik", izin_baslangic: bas, izin_bitis: bit, durum: "bekliyor", talep_eden_id: "ben", ...ek });

test("izinSuresi: iki uç dahil, hafta sonu ayrı sayılır; izinHatasi ters ve bir yılı aşan aralığı reddeder", () => {
  assert.deepEqual(t.izinSuresi("2027-01-01", "2027-01-05"), { gun: 5, haftaIci: 3 }); // cuma - salı
  assert.deepEqual(t.izinSuresi("2027-01-02", "2027-01-02"), { gun: 1, haftaIci: 0 });
  assert.equal(t.izinHatasi("2027-01-05", "2027-01-05"), "");
  assert.match(t.izinHatasi("2027-01-05", "2027-01-04"), /önce olamaz/);
  assert.equal(t.izinHatasi("2027-01-01", "2028-01-01"), "");
  assert.match(t.izinHatasi("2027-01-01", "2028-01-02"), /bir yıl/);
});

test("izinCakisanlar: uç gün çakışır, bitişik gün çakışmaz; kişinin kendisi sayılmaz", () => {
  const g = (id, uye_ad, baslangic, bitis) => ({ id, uye_ad, baslangic, bitis });
  const liste = [g("1", "Cem", "2027-01-01", "2027-01-05"), g("2", "Ada", "2027-01-08", "2027-01-09"), g("3", "Ece", "2027-01-05", "2027-01-05")];
  assert.deepEqual(t.izinCakisanlar(liste, izin("2027-01-05", "2027-01-07", { talep_eden_ad: "Ece" })), ["Cem"]);
});

test("onaylı izin: alan yalnızca başlamadan, onaylayan her zaman iptal eder; harcama iptal edilmez; durum adı ayrılır", () => {
  const o = izin("2027-01-05", "2027-01-07", { durum: "onaylandi" });
  const iptal = (kim, yetki, bugun, x = o) => t.talepIzinleri(x, kim, yetki, bugun).iptal;
  assert.deepEqual([iptal("ben", false, "2027-01-04"), iptal("ben", true, "2027-01-05"), iptal("baskasi", true, "2027-02-01"), iptal("baskasi", false, "2027-01-01")], [true, false, true, false]);
  assert.equal(iptal("baskasi", true, "2027-01-01", { ...o, tur: "harcama" }), false);
  assert.equal(t.talepDurumu({ ...o, durum: "geri_cekildi", karar_veren_ad: "Cem" }).etiket, "İptal edildi");
  assert.equal(t.talepDurumu({ ...o, durum: "geri_cekildi", karar_veren_ad: "" }).etiket, "Geri çekildi");
});

test("takvim satırına izin türü ve açıklama taşınmaz; takvim iki uç dahil her günü gösterir", () => {
  const satir = t.taleptenIzinGunleri(izin("2027-01-30", "2027-02-01", { izin_turu: "rapor", aciklama: "özel", talep_eden_ad: "Ada" }));
  assert.deepEqual(satir, { id: "i", uye_ad: "Ada", baslangic: "2027-01-30", bitis: "2027-02-01" });
  const gunler = global.takvimOgeleri([], [], [], [satir]);
  assert.deepEqual(Object.keys(gunler), ["2027-01-30", "2027-01-31", "2027-02-01"]);
  assert.equal(gunler["2027-01-31"][0].baslik, "Ada izinli");
});
