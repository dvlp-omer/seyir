// Başvuru formu yardımcıları (js/basvuru.js) ve herkese açık sayfa (basvuru.html).  npm test
// Kişiler ve e-postalar uydurmadır; telefonlar kullanılmayan 0500 000 00 xx aralığında.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const b = require("../js/basvuru.js");

const FORM = { takim_adi: "Deniz Takımı", alanlar: ["Yazılım", "Mekanik"], telefon_iste: true };

test("anahtarOku: yalnızca 16 haneli anahtar", () => {
  assert.equal(b.anahtarOku("#0123456789abcdef"), "0123456789abcdef");
  assert.equal(b.anahtarOku("0123456789abcdef"), "0123456789abcdef");
  for (const yanlis of ["", "#", "#0123", "#0123456789ABCDEF", "#0123456789abcdefg", "#gorevler", "#access_token=x"]) {
    assert.equal(b.anahtarOku(yanlis), "", yanlis);
  }
});

test("alanlariAyikla: satır ya da virgül; boşluksuz, tekrarsız, en çok 12, en çok 60 karakter", () => {
  assert.deepEqual(b.alanlariAyikla("Yazılım\n Mekanik ,Tasarım\n\nYazılım"), ["Yazılım", "Mekanik", "Tasarım"]);
  assert.deepEqual(b.alanlariAyikla("  Gömülü   yazılım  "), ["Gömülü yazılım"]);
  assert.equal(b.alanlariAyikla(Array.from({ length: 20 }, (_, i) => "Alan " + i).join("\n")).length, 12);
  assert.equal(b.alanlariAyikla("x".repeat(100))[0].length, 60);
  assert.deepEqual(b.alanlariAyikla(""), []);
});

test("basvuruDenetle: zorunlular, temizlik; alan yalnızca seçeneklerden; telefon yalnızca istenirse", () => {
  const { hatalar, temiz } = b.basvuruDenetle({
    ad: "  Deniz   Yıldız ", eposta: " Deniz@Ornek.TEST ", telefon: "0500 000 00 41", okul: " Örnek Üniversitesi ",
    alan: "Yazılım", mesaj: " Merhaba ", onay: true,
  }, FORM);
  assert.deepEqual(hatalar, {});
  assert.deepEqual(temiz, { ad: "Deniz Yıldız", eposta: "deniz@ornek.test", telefon: "05000000041", okul: "Örnek Üniversitesi", alan: "Yazılım", mesaj: "Merhaba", onay: true });

  const bos = b.basvuruDenetle({}, FORM).hatalar;
  assert.deepEqual(Object.keys(bos).sort(), ["ad", "eposta", "onay"]);
  assert.equal(b.basvuruDenetle({ ad: "Ece", eposta: "ece@ornek", onay: true }, FORM).hatalar.eposta, b.BASVURU_HATALARI.BASVURU_EPOSTA);
  assert.equal(b.basvuruDenetle({ ad: "Ece", eposta: "ece@ornek.test", onay: "true" }, FORM).hatalar.onay, b.BASVURU_HATALARI.BASVURU_ONAY, "yalnızca gerçek true");
  assert.ok(b.basvuruDenetle({ ad: "Ece", eposta: "ece@ornek.test", onay: true, mesaj: "x".repeat(2001) }, FORM).hatalar.mesaj);
  assert.equal(b.basvuruDenetle({ ad: "Ece", eposta: "ece@ornek.test", onay: true, alan: "Uydurma" }, FORM).temiz.alan, "");
  assert.equal(b.basvuruDenetle({ ad: "Ece", eposta: "ece@ornek.test", onay: true, telefon: "05000000042" }, { ...FORM, telefon_iste: false }).temiz.telefon, "");
});

test("basvuruHataMetni: veritabanı kodları Türkçe cümleye; bağlantı ve kurulum sorunu ayrı", () => {
  assert.equal(b.basvuruHataMetni("BASVURU_COK"), b.BASVURU_HATALARI.BASVURU_COK);
  assert.equal(b.basvuruHataMetni("FORM_KAPALI"), b.BASVURU_HATALARI.FORM_KAPALI);
  assert.match(b.basvuruHataMetni("TypeError: Failed to fetch"), /Bağlantı kurulamadı/);
  assert.match(b.basvuruHataMetni("Could not find the function public.basvuru_formu(form_anahtari) in the schema cache"), /guncelleme-basvuru\.sql/);
  assert.equal(b.basvuruHataMetni("başka bir hata"), "başka bir hata");
});

test("basvuruBaglantisi ve uygulamaAdresi: yayında temiz adres, yerelde .html; anahtar # sonrasında", () => {
  assert.equal(b.basvuruBaglantisi("https://seyir-takim.vercel.app/uygulama#basvurular", "0123456789abcdef"),
    "https://seyir-takim.vercel.app/basvuru#0123456789abcdef");
  assert.equal(b.basvuruBaglantisi("http://localhost:8780/uygulama.html?ornek#basvurular", "0123456789abcdef"),
    "http://localhost:8780/basvuru.html#0123456789abcdef");
  assert.equal(b.uygulamaAdresi("https://seyir-takim.vercel.app/uygulama#basvurular"), "https://seyir-takim.vercel.app/uygulama");
  assert.equal(b.uygulamaAdresi("http://localhost:8780/uygulama.html#x"), "http://localhost:8780/uygulama.html");
});

const LISTE = [
  { id: 3, ad: "Deniz Yıldız", eposta: "deniz@ornek.test", okul: "Örnek Üniversitesi", alan: "Yazılım", mesaj: "Gömülü sistem", durum: "bekliyor", yonetici_notu: "" },
  { id: 2, ad: "Ece Kaya", eposta: "ece@ornek.test", okul: "", alan: "Mekanik", mesaj: "", durum: "kabul", yonetici_notu: "İyi görüşme" },
  { id: 1, ad: "İlker Su", eposta: "ilker@ornek.test", okul: "", alan: "", mesaj: "", durum: "red", yonetici_notu: "" },
  { id: 4, ad: "Ayşe Ak", eposta: "ayse@ornek.test", okul: "", alan: "Yazılım", mesaj: "", durum: "bekliyor", yonetici_notu: "" },
];

test("basvuruSuz ve basvuruSayilari: durum ve Türkçe harflerle arama (not dahil)", () => {
  assert.deepEqual(b.basvuruSuz(LISTE, { durum: "bekliyor" }).map((x) => x.id), [3, 4]);
  assert.equal(b.basvuruSuz(LISTE, {}).length, 4);
  assert.deepEqual(b.basvuruSuz(LISTE, { arama: "İLKER" }).map((x) => x.id), [1]);
  assert.deepEqual(b.basvuruSuz(LISTE, { arama: "görüşme" }).map((x) => x.id), [2]);
  assert.deepEqual(b.basvuruSuz(LISTE, { durum: "kabul", arama: "deniz" }), []);
  assert.deepEqual(b.basvuruSayilari(LISTE), { bekliyor: 2, kabul: 1, red: 1, hepsi: 4 });
});

test("alanDagilimi: çoktan aza; boş alan 'Belirtilmemiş' en sonda", () => {
  assert.deepEqual(b.alanDagilimi(LISTE), [{ alan: "Yazılım", sayi: 2 }, { alan: "Mekanik", sayi: 1 }, { alan: "Belirtilmemiş", sayi: 1 }]);
});

test("kabulMesaji ve mailtoAdresi: ilk ad, adres; kodlanmış mailto", () => {
  const metin = b.kabulMesaji("Deniz Takımı", "Ece Kaya", "https://seyir-takim.vercel.app/uygulama");
  assert.match(metin, /^Merhaba Ece, Deniz Takımı başvurun kabul edildi!/);
  assert.match(metin, /https:\/\/seyir-takim\.vercel\.app\/uygulama adresinde/);
  const adres = b.mailtoAdresi("ece@ornek.test", "Konu & başlık", "satır 1\nsatır 2");
  assert.equal(adres, "mailto:ece%40ornek.test?subject=Konu%20%26%20ba%C5%9Fl%C4%B1k&body=sat%C4%B1r%201%0Asat%C4%B1r%202");
});

test("basvurularCsv: başlık, noktalı virgül, BOM; formül enjeksiyonu etkisiz; tırnak ve satır sonu kaçışı", () => {
  const csv = b.basvurularCsv([
    { olusturma: "2026-11-30T09:00:00Z", ad: "=HYPERLINK(\"x\")", eposta: "deniz@ornek.test", telefon: "+905000000041", okul: "A; B", alan: "Yazılım",
      mesaj: "iki\nsatır", durum: "kabul", yonetici_notu: "@not" },
  ]);
  assert.ok(csv.startsWith("﻿Tarih;Ad soyad;E-posta;"));
  const satir = csv.split("\r\n")[1];
  assert.ok(satir.startsWith("2026-11-30;\"'=HYPERLINK(\"\"x\"\")\";deniz@ornek.test;'+905000000041;\"A; B\";Yazılım;\"iki\nsatır\";Kabul edildi;'@not"), satir);
  assert.equal(b.csvHucre("-1"), "'-1");
  assert.equal(b.csvHucre(null), "");
});

test("basvuru.html: dış kaynak ve satır içi betik yok; dizinlenmez; gerekli betikler sırayla", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "basvuru.html"), "utf8");
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.doesNotMatch(html, /<script>(?!\s*<\/script>)|<script(?![^>]*\bsrc=)[^>]*>/, "satır içi betik olmamalı (CSP)");
  assert.doesNotMatch(html, /(src|href)="(https?:)?\/\//, "dış kaynak yüklenmez");
  const betikler = [...html.matchAll(/<script src="([^"]+)"/g)].map((e) => e[1]);
  assert.deepEqual(betikler, ["js/tema.js", "js/dil.js", "js/dil-en.js", "js/ceviri.js", "js/ayarlar.js", "js/kurum.js", "js/basvuru.js", "js/basvuru-sayfa.js"]);
  // Sayfa betiği yalnızca ziyaretçiye açık iki fonksiyonu çağırır
  const sayfa = fs.readFileSync(path.join(__dirname, "..", "js/basvuru-sayfa.js"), "utf8");
  assert.deepEqual([...new Set([...sayfa.matchAll(/rpc\("(\w+)"/g)].map((e) => e[1]))].sort(), ["basvuru_formu", "basvuru_gonder"]);
});
