// Görev tablosu (js/gorev-tablo.js).  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, require("../js/mantik.js"), require("../js/basvuru.js"), require("../js/gorev.js"));
const t = require("../js/gorev-tablo.js");
const { yerelDepoOlustur } = require("../js/veri.js");

const BUGUN = "2026-12-28";
const g = (id, durum, bitis_tarihi = "", ek = {}) => ({ id, baslik: "İş " + id, durum, bitis_tarihi, sorumlu_id: "", proje_id: "", ...ek });
const adlar = { sorumlu: (x) => ({ u1: "Şule", u2: "Cem", u3: "Çağla" })[x.sorumlu_id] || "", proje: () => "" };
const idler = (liste) => liste.map((x) => x.id).join("");

test("gorevTabloSuz: açık, geciken ve tek durum", () => {
  const l = [g("a", "yapilacak", "2026-12-01"), g("b", "bitti", "2026-12-01"), g("c", "yapiliyor", BUGUN)];
  assert.equal(idler(t.gorevTabloSuz(l, "", BUGUN)), "abc");
  assert.equal(idler(t.gorevTabloSuz(l, "acik", BUGUN)), "ac");
  assert.equal(idler(t.gorevTabloSuz(l, "geciken", BUGUN)), "a", "biten ve bugün teslim olan gecikmiş değil");
  assert.equal(idler(t.gorevTabloSuz(l, "bitti", BUGUN)), "b");
});

test("gorevTabloSirala: Türkçe harf sırası, durum pano sırasıyla, boşlar iki yönde de sonda; gelen liste değişmez", () => {
  const l = [g("a", "bitti", "", { sorumlu_id: "u1" }), g("b", "yapilacak", "2027-01-02"), g("c", "yapiliyor", "2026-12-30", { sorumlu_id: "u2" }), g("d", "yapilacak", "", { sorumlu_id: "u3" })];
  assert.equal(idler(t.gorevTabloSirala(l, "sorumlu", true, adlar)), "cdab");
  assert.equal(idler(t.gorevTabloSirala(l, "sorumlu", false, adlar)), "adcb");
  assert.equal(idler(t.gorevTabloSirala(l, "bitis", true, adlar)), "cbad");
  assert.equal(idler(t.gorevTabloSirala(l, "bitis", false, adlar)), "bcad");
  assert.equal(idler(t.gorevTabloSirala(l, "durum", true, adlar)), "bdca");
  assert.equal(idler(l), "abcd");
});

test("topluDegisiklik: yalnızca seçilen alanlar; boşaltmak ile dokunmamak ayrı; boş tarih dokunmaz", () => {
  const _ = t.DEGISTIRME;
  assert.deepEqual(t.topluDegisiklik({ durum: _, sorumlu_id: _, proje_id: _, bitis_tarihi: "" }), {});
  assert.deepEqual(t.topluDegisiklik({ durum: "bitti", sorumlu_id: "", bitis_tarihi: "2027-01-01" }), { durum: "bitti", sorumlu_id: "", bitis_tarihi: "2027-01-01" });
});

test("topluGuncelle: başkasının değiştirdiği ve silinen görev atlanır, öbürleri kaydedilir", async () => {
  const kutu = {};
  const depolama = { getItem: (a) => kutu[a] ?? null, setItem: (a, d) => { kutu[a] = d; } };
  const ben = yerelDepoOlustur(depolama);
  const baskasi = yerelDepoOlustur(depolama);
  const id = [];
  const eski = [];
  for (let i = 0; i < 7; i++) eski.push(await ben.ekle("gorevler", { takim_id: "T", baslik: "G" + i, durum: "yapilacak", ...(i < 2 ? { tekrar: "haftalik", bitis_tarihi: BUGUN } : {}) }));
  id.push(...eski.map((x) => x.id));
  await ben.listele("gorevler");
  await baskasi.listele("gorevler");
  await baskasi.guncelle("gorevler", id[1], { baslik: "Yeni ad" });
  await baskasi.sil("gorevler", id[6]);
  assert.deepEqual(await t.topluGuncelle(ben, eski, { durum: "bitti" }, BUGUN), { degisen: 5, atlanan: [id[1], id[6]] });
  const son = await baskasi.listele("gorevler");
  assert.equal(son.filter((x) => x.durum === "bitti").length, 5);
  assert.equal(son.find((x) => x.id === id[1]).durum, "yapilacak");
  // tekrar eden iki görevden yalnızca gerçekten bitenin sıradaki tekrarı açıldı
  assert.deepEqual(son.filter((x) => /-t\d{8}$/.test(x.id)).map((x) => x.id), [id[0] + "-t20270104"]);
});

test("topluGuncelle: ağ / yetki hatası işi durdurur ve gizlenmez", async () => {
  let istek = 0;
  const depo = { guncelle: async () => { istek += 1; throw new Error("bağlantı yok"); } };
  await assert.rejects(t.topluGuncelle(depo, Array.from({ length: 20 }, (_, i) => ({ id: String(i) })), {}, BUGUN), /bağlantı yok/);
  assert.equal(istek, 5);
});

test("gorevlerCsv: başlıklar, etiketler, formül koruması; proje sütunu isteğe bağlı", () => {
  const csv = t.gorevlerCsv([g("a", "yapiliyor", "2027-01-01", { baslik: "=1+1", aciklama: 'a;"b"', sorumlu_id: "u2", oncelik: "yuksek", tekrar: "aylik", kontrol_listesi: [{ metin: "bir", bitti: true }, { metin: "iki", bitti: false }] })], adlar, false);
  assert.equal(csv, "\uFEFFGörev;Açıklama;Durum;Öncelik;Sorumlu;Bitiş tarihi;Tekrar;Kontrol listesi\r\n'=1+1;\"a;\"\"b\"\"\";Yapılıyor;Yüksek;Cem;2027-01-01;Her ay;\"[x] bir\n[ ] iki\"");
  assert.match(t.gorevlerCsv([], adlar, true), /Sorumlu;Proje;Bitiş/);
});
