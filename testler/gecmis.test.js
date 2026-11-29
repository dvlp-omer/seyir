// İşlem geçmişi: saf mantık testleri.  npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const g = require("../js/gecmis.js");
const { SOZLUKLER, soz } = require("../js/kurum.js");
const { TABLO_SEKMESI } = require("../js/yetki.js");

const takimS = (k) => soz({ tur: "takim" }, k);
const sirketS = (k) => soz({ tur: "sirket" }, k);
const kayit = (o) => ({ tablo: "gorevler", islem: "ekle", ozet: "Motor siparişi", degisen: [], benim: false, kim: "", geri_alindi: false, geri_alinabilir: false, zaman: "2026-11-30T10:15:00", ...o });

test("her geçmiş tablosunun adı ve ekranı var; liste veritabanındaki tetikleyici listesiyle aynı", () => {
  const tablolar = [...Object.keys(TABLO_SEKMESI), "takim_rolleri"].sort();
  assert.deepEqual(Object.keys(g.GECMIS_TABLO_ADLARI).sort(), tablolar);
  assert.deepEqual(Object.keys(g.GECMIS_EKRANI).sort(), tablolar);
  assert.ok(SOZLUKLER.takim.paydas && SOZLUKLER.sirket.malzeme_kucuk);
});

test("gecmisTabloAdi: kurum türüne göre sözcük", () => {
  assert.equal(g.gecmisTabloAdi("paydaslar", takimS), "Sponsor");
  assert.equal(g.gecmisTabloAdi("paydaslar", sirketS), "Müşteri");
  assert.equal(g.gecmisTabloAdi("uyeler", sirketS), "Çalışan");
  assert.equal(g.gecmisTabloAdi("malzemeler", sirketS), "Envanter kalemi");
  assert.equal(g.gecmisTabloAdi("gorevler", takimS), "Görev");
  assert.equal(g.gecmisTabloAdi("bilinmeyen", takimS), "Kayıt");
});

test("gecmisCumlesi: ekle / değiştir (alanlarla) / sil", () => {
  assert.equal(g.gecmisCumlesi(kayit({}), takimS), "Görev eklendi: “Motor siparişi”");
  assert.equal(g.gecmisCumlesi(kayit({ islem: "guncelle", degisen: ["baslik", "sorumlu_id"] }), takimS),
    "Görev değiştirildi (başlık, sorumlu): “Motor siparişi”");
  assert.equal(g.gecmisCumlesi(kayit({ islem: "guncelle", degisen: ["a", "b", "c", "d", "e", "f"] }), takimS),
    "Görev değiştirildi (a, b, c, d ve 2 alan daha): “Motor siparişi”");
  assert.equal(g.gecmisCumlesi(kayit({ islem: "sil", tablo: "paydaslar", ozet: "Örnek Ltd." }), sirketS), "Müşteri silindi: “Örnek Ltd.”");
  assert.equal(g.gecmisCumlesi(kayit({ ozet: "" }), takimS), "Görev eklendi");
});

test("gecmisKim: kendi işlemim 'Sen', yönetici e-postayı görür, üye 'Bir üye / çalışan'", () => {
  assert.equal(g.gecmisKim(kayit({ benim: true }), takimS), "Sen");
  assert.equal(g.gecmisKim(kayit({ kim: "ece@ornek.com" }), takimS), "ece@ornek.com");
  assert.equal(g.gecmisKim(kayit({}), takimS), "Bir üye");
  assert.equal(g.gecmisKim(kayit({}), sirketS), "Bir çalışan");
});

test("gunlereGore: sıra korunur, aynı gün tek grup; gunBasligi Bugün / Dün / tarih", () => {
  const liste = [kayit({ zaman: "2026-11-30T18:00:00" }), kayit({ zaman: "2026-11-30T09:00:00" }), kayit({ zaman: "2026-11-29T22:00:00" }), kayit({ zaman: "2026-11-20T12:00:00" })];
  const gruplar = g.gunlereGore(liste);
  assert.deepEqual(gruplar.map((x) => [x.gun, x.kayitlar.length]), [["2026-11-30", 2], ["2026-11-29", 1], ["2026-11-20", 1]]);
  assert.equal(g.gunBasligi("2026-11-30", "2026-11-30"), "Bugün");
  assert.equal(g.gunBasligi("2026-11-29", "2026-11-30"), "Dün");
  assert.equal(g.gunBasligi("2026-12-31", "2027-01-01"), "Dün", "yıl dönümü");
  assert.equal(g.gunBasligi("2026-11-20", "2026-11-30", (t) => "T:" + t), "T:2026-11-20");
  assert.equal(g.yerelSaat("2026-11-30T09:05:00"), "09:05");
});

test("gecmisSuz ve geriAlinabilirMi", () => {
  const liste = [kayit({ islem: "sil", benim: true }), kayit({ tablo: "kisiler" }), kayit({ islem: "guncelle" })];
  assert.equal(g.gecmisSuz(liste, { islem: "sil" }).length, 1);
  assert.equal(g.gecmisSuz(liste, { tablo: "kisiler" }).length, 1);
  assert.equal(g.gecmisSuz(liste, { benim: true }).length, 1);
  assert.equal(g.gecmisSuz(liste).length, 3);
  assert.equal(g.geriAlinabilirMi(kayit({ islem: "sil", geri_alinabilir: true })), true);
  assert.equal(g.geriAlinabilirMi(kayit({ islem: "sil", geri_alinabilir: true, geri_alindi: true })), false);
  assert.equal(g.geriAlinabilirMi(kayit({ islem: "sil", geri_alinabilir: false })), false);
  assert.equal(g.geriAlinabilirMi(kayit({ islem: "ekle", geri_alinabilir: true })), false);
});
