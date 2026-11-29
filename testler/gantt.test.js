// Zaman çizelgesi (Gantt): saf mantık testleri.  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
Object.assign(global, require("../js/mantik.js"), require("../js/proje.js"));
const g = require("../js/gantt.js");

const BUGUN = "2026-11-30";

test("gorevAraligi: oluşturma -> bitiş; ters ise tek gün; bitişsiz görev çizelgeye girmez", () => {
  assert.deepEqual(g.gorevAraligi({ olusturma: "2026-11-02T08:00:00Z", bitis_tarihi: "2026-11-20" }), { bas: "2026-11-02", son: "2026-11-20" });
  assert.deepEqual(g.gorevAraligi({ olusturma: "2026-11-25T08:00:00Z", bitis_tarihi: "2026-11-20" }), { bas: "2026-11-20", son: "2026-11-20" });
  assert.deepEqual(g.gorevAraligi({ olusturma: "", bitis_tarihi: "2026-11-20" }), { bas: "2026-11-20", son: "2026-11-20" });
  assert.equal(g.gorevAraligi({ olusturma: "2026-11-02T08:00:00Z", bitis_tarihi: "" }), null);
});

test("ganttSatirlari: proje tarihleri, eksikse görevlerden; iptal yok, tamamlanan isteğe bağlı; projesizler sonda", () => {
  const projeler = [
    { id: "p1", ad: "Araç v2", durum: "devam", baslangic: "2026-11-01", bitis: "2026-12-15", olusturma: "2026-10-20T00:00:00Z" },
    { id: "p2", ad: "Tanıtım", durum: "planlama", baslangic: "", bitis: "", olusturma: "2026-11-10T00:00:00Z" },
    { id: "p3", ad: "Eski", durum: "tamamlandi", baslangic: "2026-09-01", bitis: "2026-10-01" },
    { id: "p4", ad: "Vazgeçilen", durum: "iptal", baslangic: "2026-09-01", bitis: "2026-10-01" },
    { id: "p5", ad: "Gecikmiş", durum: "devam", baslangic: "2026-10-01", bitis: "2026-11-20" },
  ];
  const gorevler = [
    { id: "g1", baslik: "Motor", proje_id: "p1", durum: "bitti", olusturma: "2026-11-03T00:00:00Z", bitis_tarihi: "2026-11-10" },
    { id: "g2", baslik: "Afiş", proje_id: "p2", durum: "yapilacak", olusturma: "2026-11-12T00:00:00Z", bitis_tarihi: "2026-12-05" },
    { id: "g3", baslik: "Tarihsiz", proje_id: "p2", durum: "yapilacak", olusturma: "2026-11-12T00:00:00Z", bitis_tarihi: "" },
    { id: "g4", baslik: "Rapor", proje_id: "", durum: "yapiliyor", olusturma: "2026-11-15T00:00:00Z", bitis_tarihi: "2026-11-25" },
    { id: "g5", baslik: "Biten projesiz", proje_id: "", durum: "bitti", olusturma: "2026-11-15T00:00:00Z", bitis_tarihi: "2026-11-18" },
  ];
  const s = g.ganttSatirlari(projeler, gorevler, BUGUN);
  assert.deepEqual(s.map((x) => x.ad), ["Gecikmiş", "Araç v2", "Tanıtım", "Projesiz görevler"]);
  const p2 = s.find((x) => x.id === "p2");
  assert.deepEqual([p2.bas, p2.son, p2.teslimYok], ["2026-11-12", "2026-12-05", true], "tarihler görevlerden");
  assert.deepEqual(p2.gorevler.map((x) => x.id), ["g2"], "bitişsiz görev yok");
  const p1 = s.find((x) => x.id === "p1");
  assert.deepEqual([p1.yuzde, p1.biten, p1.toplam, p1.gecikti], [100, 1, 1, false]);
  assert.equal(s.find((x) => x.id === "p5").gecikti, true);
  const projesiz = s.at(-1);
  assert.equal(projesiz.tur, "projesiz");
  assert.deepEqual(projesiz.gorevler.map((x) => [x.id, x.gecikti]), [["g4", true]], "biten projesiz görev gizli; geciken işaretli");
  const hepsi = g.ganttSatirlari(projeler, gorevler, BUGUN, { tamamlananlar: true });
  assert.ok(hepsi.some((x) => x.id === "p3"));
  assert.ok(!hepsi.some((x) => x.id === "p4"));
  assert.equal(hepsi.at(-1).gorevler.length, 2);
  // Ne başlangıç ne görev: oluşturulduğu gün; teslim yok
  const yalniz = g.ganttSatirlari([{ id: "x", ad: "Yeni", durum: "planlama", olusturma: "2026-11-28T09:00:00Z" }], [], BUGUN)[0];
  assert.deepEqual([yalniz.bas, yalniz.son, yalniz.teslimYok], ["2026-11-28", "", true]);
});

test("ganttAraligi: bütün çubukları ve bugünü kapsar, en az 4 hafta; çok uzunsa bugünün çevresine daralır", () => {
  const a = g.ganttAraligi([{ bas: "2026-11-01", son: "2026-12-15", gorevler: [{ bas: "2026-11-03", son: "2026-11-10" }] }], BUGUN);
  assert.deepEqual(a, { bas: "2026-10-29", son: "2026-12-22", gun: 54 });
  assert.equal(g.ganttAraligi([], BUGUN).gun, 28);
  const uzun = g.ganttAraligi([{ bas: "2023-01-01", son: "2027-06-01", gorevler: [] }], BUGUN);
  assert.ok(uzun.gun <= g.GANTT_EN_UZUN_GUN);
  assert.ok(uzun.bas <= gunEkle(BUGUN, -120) && uzun.son > BUGUN, "bugün görünür");
});

test("ganttYuzde ve ganttCubuk: günün başı ve sonu; teslimsiz sona uzar; aralık dışı null; kenarda kesilir", () => {
  const a = { bas: "2026-11-01", son: "2026-12-01", gun: 30 };
  assert.equal(g.ganttYuzde("2026-11-01", a), 0);
  assert.equal(g.ganttYuzde("2026-11-16", a), 50);
  assert.equal(g.ganttYuzde("2027-01-01", a), 100);
  assert.deepEqual(g.ganttCubuk("2026-11-01", "2026-11-15", a), { sol: 0, en: 50 });
  assert.deepEqual(g.ganttCubuk("2026-11-16", "", a), { sol: 50, en: 50 });
  assert.deepEqual(g.ganttCubuk("2026-10-01", "2026-11-03", a), { sol: 0, en: 10 });
  assert.equal(g.ganttCubuk("2026-09-01", "2026-09-10", a), null);
  assert.deepEqual(g.ganttCubuk("2026-11-10", "2026-11-10", a), { sol: 30, en: 3.33 }, "tek gün de görünür");
});

test("ganttOlcegi: kısa aralıkta haftalık pazartesiler, uzunda aylar; yıl başında yıl yazar", () => {
  const haftalik = g.ganttOlcegi({ bas: "2026-11-01", son: "2026-12-01", gun: 30 });
  assert.deepEqual(haftalik.map((c) => c.etiket), ["2 Kas", "9 Kas", "16 Kas", "23 Kas", "30 Kas"]);
  assert.ok(haftalik.every((c) => new Date(c.tarih + "T00:00:00Z").getUTCDay() === 1));
  const aylik = g.ganttOlcegi({ bas: "2026-10-15", son: "2027-03-01", gun: 137 });
  assert.deepEqual(aylik.map((c) => c.etiket), ["Kas", "Ara", "Oca 2027", "Şub"]);
});
