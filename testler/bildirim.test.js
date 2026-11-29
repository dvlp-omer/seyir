// Bildirim merkezi: saf mantık testleri.  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const b = require("../js/bildirim.js");

const BUGUN = "2026-11-30";

test("hatirlatmalar: bana ait görevler (geciken, bugün, yarın); başkasınınki ve bitenler yok; en acil önce", () => {
  const h = b.hatirlatmalar({
    bugun: BUGUN, uyeId: "u1",
    gorevler: [
      { id: "1", baslik: "Rapor", durum: "yapilacak", sorumlu_id: "u1", bitis_tarihi: "2026-12-01" },
      { id: "2", baslik: "Motor", durum: "yapiliyor", sorumlu_id: "u1", bitis_tarihi: "2026-11-28" },
      { id: "3", baslik: "Afiş", durum: "yapilacak", sorumlu_id: "u1", bitis_tarihi: BUGUN },
      { id: "4", baslik: "Başkasının", durum: "yapilacak", sorumlu_id: "u2", bitis_tarihi: BUGUN },
      { id: "5", baslik: "Biten", durum: "bitti", sorumlu_id: "u1", bitis_tarihi: "2026-11-20" },
      { id: "6", baslik: "Uzak", durum: "yapilacak", sorumlu_id: "u1", bitis_tarihi: "2026-12-10" },
    ],
  });
  assert.deepEqual(h.map((x) => [x.tur, x.baslik]), [
    ["gecikti", "Gecikmiş görevin: Motor"], ["bugun", "Bugün teslim: Afiş"], ["yarin", "Yarın teslim: Rapor"],
  ]);
  assert.deepEqual(h[0], { tur: "gecikti", baslik: "Gecikmiş görevin: Motor", ekran: "gorevler", kayit_id: "2" });
});

test("hatirlatmalar: toplantı herkesinse ya da katılımcısıysam; son tarihler; bağlı değilsem görev yok", () => {
  const veri = {
    bugun: BUGUN,
    gorevler: [{ id: "1", baslik: "Rapor", durum: "yapilacak", sorumlu_id: "u1", bitis_tarihi: BUGUN }],
    toplantilar: [
      { id: "t1", baslik: "Haftalık", tarih: BUGUN, saat: "18:00", katilimci_idler: [] },
      { id: "t2", baslik: "Yazılım", tarih: "2026-12-01", katilimci_idler: ["u1"] },
      { id: "t3", baslik: "Mekanik", tarih: BUGUN, katilimci_idler: ["u2"] },
    ],
    sonTarihler: [{ id: "s1", baslik: "Ön rapor", tarih: "2026-12-01", tamamlandi: false }, { id: "s2", baslik: "Bitti", tarih: BUGUN, tamamlandi: true }],
  };
  assert.deepEqual(b.hatirlatmalar({ ...veri, uyeId: "u1" }).map((x) => x.baslik),
    ["Bugün teslim: Rapor", "Bugün toplantı: Haftalık (18:00)", "Yarın son tarih: Ön rapor", "Yarın toplantı: Yazılım"]);
  assert.deepEqual(b.hatirlatmalar({ ...veri, uyeId: "" }).map((x) => x.baslik),
    ["Bugün toplantı: Haftalık (18:00)", "Yarın son tarih: Ön rapor"]);
});

test("hatirlatmalar: ay ve yıl dönümünde yarın doğru; en çok 12", () => {
  assert.equal(b.yarinOf("2026-12-31"), "2027-01-01");
  const cok = Array.from({ length: 20 }, (_, i) => ({ id: String(i), baslik: "S" + i, tarih: BUGUN, tamamlandi: false }));
  assert.equal(b.hatirlatmalar({ bugun: BUGUN, sonTarihler: cok }).length, 12);
});

test("gecenSure, okunmamisSayisi, rozetMetni", () => {
  const simdi = new Date("2026-11-30T12:00:00Z").getTime();
  assert.equal(b.gecenSure("2026-11-30T11:59:40Z", simdi), "az önce");
  assert.equal(b.gecenSure("2026-11-30T11:55:00Z", simdi), "5 dk önce");
  assert.equal(b.gecenSure("2026-11-30T09:00:00Z", simdi), "3 sa önce");
  assert.equal(b.gecenSure("2026-11-29T10:00:00Z", simdi), "dün");
  assert.equal(b.gecenSure("2026-11-26T10:00:00Z", simdi), "4 gün önce");
  assert.equal(b.okunmamisSayisi([{ okundu: false }, { okundu: true }, { okundu: false }]), 2);
  assert.equal(b.rozetMetni(0), "");
  assert.equal(b.rozetMetni(4), "4");
  assert.equal(b.rozetMetni(12), "9+");
});
