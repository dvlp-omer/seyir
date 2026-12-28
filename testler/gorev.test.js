// Öncelik, kontrol listesi, tekrar (js/gorev.js).  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, require("../js/mantik.js"));
const t = require("../js/gorev.js");
const { yerelDepoOlustur, CakismaHatasi } = require("../js/veri.js");

const BUGUN = "2026-12-28";
const depoKur = () => {
  const kutu = {};
  return yerelDepoOlustur({ getItem: (a) => kutu[a] ?? null, setItem: (a, d) => { kutu[a] = d; } });
};
const GOREV = { id: "g1", takim_id: "T", baslik: "Batarya bakımı", durum: "yapiliyor", bitis_tarihi: BUGUN, tekrar: "haftalik", oncelik: "yuksek",
  sorumlu_id: "u1", proje_id: "p1", toplanti_id: "t1", kontrol_listesi: [{ metin: "Voltaj", bitti: true }] };

test("tariheAyEkle: kısa ay, ayın son günü ve yıl geçişi", () => {
  assert.equal(t.tariheAyEkle("2027-01-31", 1), "2027-02-28");
  assert.equal(t.tariheAyEkle("2027-02-28", 1), "2027-03-31"); // ayın son günü kalır
  assert.equal(t.tariheAyEkle("2028-01-30", 1), "2028-02-29");
  assert.equal(t.tariheAyEkle("2026-12-15", 1), "2027-01-15");
});

test("sonrakiTekrar: erken, zamanında ve geç bitirme", () => {
  assert.equal(t.sonrakiTekrar("2027-01-04", "haftalik", BUGUN), "2027-01-11"); // erken bitti: sıra bozulmaz
  assert.equal(t.sonrakiTekrar(BUGUN, "iki_haftalik", BUGUN), "2027-01-11");
  assert.equal(t.sonrakiTekrar("2026-12-02", "haftalik", BUGUN), "2026-12-30"); // geçmişte kalanlar atlanır, gün (çarşamba) korunur
  assert.equal(t.sonrakiTekrar("2026-08-31", "aylik", BUGUN), "2026-12-31");
});

test("tekrar eden görev bitince sıradaki açılır; listedeki işaretler sıfırlanır, toplantı bağı taşınmaz", async () => {
  const depo = depoKur();
  const g = await depo.ekle("gorevler", GOREV);
  const { kayit, siradaki } = await t.gorevGuncelle(depo, g, { durum: "bitti" }, BUGUN);
  assert.equal(kayit.durum, "bitti");
  assert.equal(siradaki.id, "g1-t20270104");
  assert.deepEqual([siradaki.durum, siradaki.bitis_tarihi, siradaki.sorumlu_id, siradaki.proje_id, siradaki.oncelik, siradaki.tekrar, siradaki.toplanti_id],
    ["yapilacak", "2027-01-04", "u1", "p1", "yuksek", "haftalik", ""]);
  assert.deepEqual(siradaki.kontrol_listesi, [{ metin: "Voltaj", bitti: false }]);
  // Zincir: kimlik uzayıp gitmez
  assert.equal((await t.gorevGuncelle(depo, siradaki, { durum: "bitti" }, "2027-01-04")).siradaki.id, "g1-t20270111");
});

test("geri alınıp yeniden bitirilince ikinci kez açılmaz; bitmeyen, zaten bitmiş ve tekrarsız görev sıradakini açmaz", async () => {
  const depo = depoKur();
  let g = await depo.ekle("gorevler", GOREV);
  g = (await t.gorevGuncelle(depo, g, { durum: "bitti" }, BUGUN)).kayit;
  assert.equal((await t.gorevGuncelle(depo, g, { baslik: "Yeni ad" }, BUGUN)).siradaki, null);
  g = (await t.gorevGuncelle(depo, g, { durum: "yapiliyor" }, BUGUN)).kayit;
  assert.equal((await t.gorevGuncelle(depo, g, { durum: "bitti" }, BUGUN)).siradaki, null);
  assert.equal((await depo.listele("gorevler")).length, 2);
  // aynı kayıtta tekrar kapatılıp bitirilirse açılmaz
  const b = await depo.ekle("gorevler", { ...GOREV, id: "g2" });
  assert.equal((await t.gorevGuncelle(depo, b, { durum: "bitti", tekrar: "" }, BUGUN)).siradaki, null);
});

test("çakışmada açılan sıradaki geri alınır; ağ hatasında kalır (yeniden deneme onu ikilemez)", async () => {
  const dene = async (hata) => {
    const silinen = [];
    const depo = { ekle: async (_t, k) => k, guncelle: async () => { throw hata; }, sil: async (_t, id) => { silinen.push(id); } };
    await assert.rejects(t.gorevGuncelle(depo, GOREV, { durum: "bitti" }, BUGUN), hata);
    return silinen;
  };
  assert.deepEqual(await dene(new CakismaHatasi()), ["g1-t20270104"]);
  assert.deepEqual(await dene(new Error("Failed to fetch")), []);
  // Sıradaki açılamazsa (yetki, ağ) görev de bitmez
  let bitti = false;
  await assert.rejects(t.gorevGuncelle({ ekle: async () => { throw new Error("row-level security"); }, guncelle: async () => { bitti = true; } }, GOREV, { durum: "bitti" }, BUGUN));
  assert.equal(bitti, false);
});

test("eski kayıt (alanlar yok): normal öncelik, liste ve tekrar yok", () => {
  assert.equal(t.oncelikEtiketi({}), "Normal");
  assert.equal(t.kontrolSayisi({}), null);
  assert.equal(t.tekrarEtiketi({}), "");
  assert.deepEqual(t.kontrolSayisi({ kontrol_listesi: [{ metin: "a", bitti: true }, { metin: "b", bitti: false }] }), { biten: 1, toplam: 2 });
});
